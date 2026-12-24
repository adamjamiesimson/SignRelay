import { beforeEach, describe, expect, it, vi } from "vitest";
import { N_POINTS } from "../engine-v3/web/preprocess.mjs";
import type { AslV31Suggestion } from "../lib/asl-v31-runtime";
import type { WorkerInput, WorkerMessage } from "../lib/vision-types";
import { installTemplateWorker } from "./helpers/template-worker";

const mock = vi.hoisted(() => ({ warm: vi.fn(), recognize: vi.fn(), personal: vi.fn(), legacy: vi.fn(), score: vi.fn(), upgrade: vi.fn(async () => true) }));
vi.mock("../lib/asl-v31-runtime", () => ({ warmAslV31Model: mock.warm, recognizeAslV31: mock.recognize,
  scoreAslV31Windows: mock.score, aslV31Weights: () => "model-int8.onnx", upgradeAslV31Model: mock.upgrade, aslV31Text: (label: string) => label.toLowerCase() }));
vi.mock("../lib/asl1000-runtime", () => ({ recognizeAsl1000: mock.legacy }));
vi.mock("../lib/personalized-recognition", () => ({
  recognizePersonalTemplate: mock.personal,
  recognizePersonalTemplateAsync: mock.personal,
  templatesForLanguage: (templates: unknown[]) => templates,
}));

let worker: { onmessage: (event: { data: WorkerInput }) => Promise<void>; postMessage: ReturnType<typeof vi.fn> };
let timestamp: number;
const suggestion = { label: "THANK-YOU", text: "Thank You", confidence: 0.92 };
const messages = (type: WorkerMessage["type"]) => worker.postMessage.mock.calls.map(([message]) => message as WorkerMessage).filter(message => message.type === type);

async function configure(session = 1, language: "asl" | "csl" = "asl", withTemplate = false, aslTuning: "baseline" | "improved" | undefined = "improved") {
  const templates = withTemplate ? [{ id: "p", gloss: "SAVED", text: "Saved", createdAt: 1, frames: [] }] : [];
  await worker.onmessage({ data: { type: "templates", language, templates, session, aslEngine: "v3.1", aslTuning } });
}

async function feed(count: number, visible: boolean, session = 1) {
  for (let index = 0; index < count; index++) {
    const aslV3Features = new Float32Array(N_POINTS * 3).fill(NaN);
    const point = { x: 0.4, y: 0.2, z: 0 };
    if (visible) aslV3Features.set([point.x, point.y, point.z]);
    await worker.onmessage({ data: { type: "frame", session, frameId: timestamp, frame: { timestamp, aslV3Features, pose: [], face: [],
      hands: visible ? [{ handedness: "Right", gesture: "None", gestureScore: 0, landmarks: Array.from({ length: 21 }, () => point) }] : [],
    } } });
    timestamp += 100;
    await Promise.resolve();
  }
}

beforeEach(async () => {
  vi.resetModules();
  vi.resetAllMocks();
  mock.warm.mockResolvedValue(undefined);
  mock.recognize.mockResolvedValue(suggestion);
  mock.personal.mockResolvedValue(null);
  worker = { onmessage: async () => {}, postMessage: vi.fn() };
  timestamp = 0;
  vi.stubGlobal("self", worker);
  installTemplateWorker();
  await import("../workers/recognition.worker");
});

describe("selected V3.1 ASL worker", () => {
  it("acknowledges every frame and offers one final candidate for manual review", async () => {
    await configure();
    await feed(9, true);
    expect(mock.recognize).not.toHaveBeenCalled();
    await feed(12, false);
    expect(mock.warm).toHaveBeenCalledOnce();
    expect(mock.recognize).toHaveBeenCalledOnce();
    expect(mock.legacy).not.toHaveBeenCalled();
    expect(messages("analysis")).toHaveLength(21);
    expect(messages("confirmed")).toHaveLength(0);
    expect(messages("suggestion")).toEqual([expect.objectContaining({ session: 1, gloss: "THANK-YOU", text: "Thank You", source: "model" })]);
  });

  it("explains rejections and returns embeddings only to pages that ask for evidence", async () => {
    mock.recognize.mockImplementation(async (_frames: unknown, options: { embedding?: boolean; onDecision?: (decision: unknown) => void }) => {
      if (options.embedding) options.onDecision?.({ status: "uncertain", reason: "not confident", top3: [{ label: "PLEASE", p: 0.4 }] });
      return options.embedding ? { ...suggestion, embedding: new Float32Array(384) } : suggestion;
    });
    await configure();
    await feed(9, true);
    await feed(12, false);
    expect(messages("rejection")).toHaveLength(0);
    expect(messages("suggestion")[0]).not.toHaveProperty("embedding");
    expect(messages("suggestion")[0]).toMatchObject({ modelVersion: "v3.1", landmarkQuality: { frames: expect.any(Number), handFrames: expect.any(Number) } });
    await worker.onmessage({ data: { type: "templates", language: "asl", templates: [], session: 2, aslEngine: "v3.1", evidence: true } });
    await feed(9, true, 2);
    await feed(12, false, 2);
    expect(messages("rejection")).toEqual([expect.objectContaining({ session: 2, status: "uncertain", reason: "not confident",
      candidates: [{ label: "PLEASE", confidence: 0.4 }] })]);
    expect(messages("suggestion").at(-1)).toHaveProperty("embedding");
  });

  it("keeps a sign that is interrupted by a short camera stall, and drops one interrupted by a long pause", async () => {
    await configure();
    await feed(5, true);
    timestamp += 500;
    await feed(5, true);
    await feed(8, false);
    expect(mock.recognize).toHaveBeenCalledOnce();
    expect(mock.recognize.mock.calls[0][0].length).toBeGreaterThan(20); // both halves, on the 15 Hz grid
    await feed(5, true);
    timestamp += 1500;
    await feed(12, false);
    expect(mock.recognize).toHaveBeenCalledOnce();
  });

  it("keeps the baseline behaviour until the improved tuning is chosen: a stall ends the movement", async () => {
    await worker.onmessage({ data: { type: "templates", language: "asl", templates: [], session: 1, aslEngine: "v3.1", aslContinuous: true } });
    await feed(5, true);
    timestamp += 500;
    await feed(2, true);
    await feed(8, false);
    expect(mock.warm).toHaveBeenCalledWith("baseline");
    expect(mock.recognize).not.toHaveBeenCalled(); // 200 ms of hands after the stall is too short to be a sign
    await feed(9, true);
    await feed(8, false);
    expect(mock.recognize).toHaveBeenCalledOnce();
    expect(mock.recognize.mock.calls[0][1]).toMatchObject({ tuning: "baseline" });
    expect(mock.score).not.toHaveBeenCalled(); // continuous decoding needs the improved tuning
  });

  it("loads the other weights when the tuning changes, and never answers from the previous one", async () => {
    await configure();
    await feed(3, false);
    await worker.onmessage({ data: { type: "templates", language: "asl", templates: [], session: 2, aslEngine: "v3.1" } });
    await feed(3, false, 2);
    expect(mock.warm.mock.calls.map(([tuning]) => tuning)).toEqual(["improved", "baseline"]);
  });

  it("does not run the ASL model in another language even when V3.1 was requested", async () => {
    await configure(2, "csl");
    await feed(9, true, 2);
    await feed(12, false, 2);
    expect(mock.warm).not.toHaveBeenCalled();
    expect(mock.recognize).not.toHaveBeenCalled();
  });

  it("drops delayed candidates from prior camera and language sessions", async () => {
    await configure();
    let finish!: (result: AslV31Suggestion) => void;
    mock.recognize.mockImplementation(() => new Promise(resolve => { finish = resolve; }));
    await feed(9, true);
    await feed(10, false);
    expect(mock.recognize).toHaveBeenCalledOnce();
    await configure(2, "csl");
    finish(suggestion);
    await feed(2, false, 2);
    expect(messages("suggestion")).toHaveLength(0);
  });

  it("keeps abstentions out of the transcript and allows a repeat after a fresh boundary", async () => {
    await configure();
    mock.recognize.mockResolvedValueOnce(null);
    await feed(8, true);
    await feed(8, false);
    expect(messages("suggestion")).toHaveLength(0);
    await feed(8, true);
    await feed(8, false);
    expect(messages("suggestion")).toHaveLength(1);
    expect(messages("confirmed")).toHaveLength(0);
  });

  it("preserves personal-template confirmation with one arbitration path", async () => {
    await configure(1, "asl", true);
    mock.personal.mockReturnValue({ label: "SAVED", text: "Saved", confidence: 0.9 });
    await feed(9, true);
    await feed(10, false);
    expect(messages("confirmed")).toEqual([expect.objectContaining({ source: "personal", gloss: "SAVED" })]);
    expect(messages("suggestion")).toHaveLength(0);
    expect(mock.recognize).not.toHaveBeenCalled();
  });

  it("reports stage diagnostics only when the page asks for them, including a rejected decision", async () => {
    await configure();
    await feed(9, true);
    await feed(12, false);
    expect(messages("analysis").every(message => !("diagnostics" in message))).toBe(true);

    await worker.onmessage({ data: { type: "templates", language: "asl", templates: [], session: 2, aslEngine: "v3.1", diagnostics: true } });
    mock.recognize.mockImplementation(async (_frames: unknown, options: { onDecision?: (decision: unknown) => void }) => {
      options.onDecision?.({ status: "unknown", best: "PLEASE", top3: [{ label: "PLEASE", p: 0.9 }], pTop1: 0.9, pUnknown: 0,
        proto: 0.7, handFrames: 9, reason: "unlike training examples of PLEASE (similarity 0.70 < 0.81)" });
      return null;
    });
    await feed(9, true, 2);
    await feed(12, false, 2);
    const last = messages("analysis").at(-1);
    expect(last?.type === "analysis" && last.diagnostics).toMatchObject({
      observations: 21, handFrames: 9, segmentsOpened: 1, segmentsCompleted: 1, model: "ready", inferences: 1,
      decisions: { accepted: 0, unknown: 1 }, suggestionsPosted: 0,
      lastDecision: expect.objectContaining({ best: "PLEASE", reason: expect.stringContaining("similarity") }),
    });
    expect(messages("suggestion")).toHaveLength(1); // only the earlier, accepted session
  });
});

describe("completed V3.1 segments under backpressure", () => {
  async function isolated() {
    await feed(3, true);
    await feed(6, false);
  }
  async function flush() {
    for (let i = 0; i < 30; i++) await Promise.resolve();
  }
  it.each(["load", "inference"])("drains three fresh boundaries without another frame after stalled %s", async phase => {
    let release!: () => void;
    const pause = new Promise<void>(resolve => { release = resolve; });
    if (phase === "load") mock.warm.mockReturnValueOnce(pause);
    else mock.recognize.mockReturnValueOnce(pause.then(() => suggestion));
    await configure();
    await isolated();
    await isolated();
    await isolated();
    expect(messages("analysis")).toHaveLength(27);
    expect(mock.recognize).toHaveBeenCalledTimes(phase === "load" ? 0 : 1);
    release();
    await flush();
    const withoutFrame = messages("suggestion").length;
    await feed(3, false);
    await flush();
    expect({ withoutFrame, afterFrames: messages("suggestion").length }).toEqual({ withoutFrame: 3, afterFrames: 3 });
    expect(mock.recognize).toHaveBeenCalledTimes(3);
    expect(messages("confirmed")).toHaveLength(0);
  });
  it("discards an expired prefix on camera time, preserving fresh repeats", async () => {
    let release!: () => void;
    mock.warm.mockReturnValueOnce(new Promise<void>(resolve => { release = resolve; }));
    await configure();
    for (let i = 0; i < 5; i++) await isolated();
    release();
    await flush();
    expect(messages("suggestion")).toHaveLength(3);
    expect(mock.recognize).toHaveBeenCalledTimes(3);
  });
  it("expires queued work by wall time even when capture freezes", async () => {
    const clock = vi.spyOn(performance, "now").mockReturnValue(1);
    try {
      let release!: () => void;
      mock.warm.mockReturnValueOnce(new Promise<void>(resolve => { release = resolve; }));
      await configure();
      await isolated();
      clock.mockReturnValue(2502);
      release();
      await flush();
      await feed(1, false);
      expect(mock.recognize).not.toHaveBeenCalled();
    } finally { clock.mockRestore(); }
  });
  it("never carries a queue or old decisions across a session change", async () => {
    let release!: () => void;
    mock.recognize.mockReturnValueOnce(new Promise<void>(resolve => { release = resolve; }).then(() => suggestion));
    await configure();
    await isolated();
    await isolated();
    await configure(2, "csl");
    release();
    await flush();
    expect(messages("suggestion")).toHaveLength(0);
    expect(mock.recognize).toHaveBeenCalledOnce();
  });
});

describe("continuous signing", () => {
  type Clip = Float32Array[];
  // Every sixth of the x axis is one sign: a window is confident when almost all of its frames show the same one.
  const scoreByPosition = async (clips: Clip[]) => clips.map(clip => {
    const seen = clip.map(f => Math.floor(f[0] * 6 + 1e-6)).filter(Number.isFinite);
    const label = seen.sort((a, b) => seen.filter(v => v === b).length - seen.filter(v => v === a).length)[0];
    return { label: `SIGN-${label}`, p: seen.filter(v => v === label).length / clip.length > 0.9 ? 0.99 : 0.5, unknown: 0, proto: 0.95 };
  });
  async function sign(position: number, frames: number, session = 1) {
    for (let i = 0; i < frames; i++) {
      const aslV3Features = new Float32Array(N_POINTS * 3).fill(NaN);
      const point = { x: (position + 0.5) / 6, y: 0.2, z: 0 };
      aslV3Features.set([point.x, point.y, point.z]);
      await worker.onmessage({ data: { type: "frame", session, frameId: timestamp, frame: { timestamp, aslV3Features, pose: [], face: [],
        hands: [{ handedness: "Right", gesture: "None", gestureScore: 0, landmarks: Array.from({ length: 21 }, () => point) }] } } });
      timestamp += 70;
      for (let k = 0; k < 6; k++) await Promise.resolve();
    }
  }
  async function start(options: { aslContinuous?: boolean; msPerWindow?: number } = {}) {
    mock.warm.mockResolvedValue(options.msPerWindow ?? 10);
    mock.score.mockImplementation(scoreByPosition);
    await worker.onmessage({ data: { type: "templates", language: "asl", templates: [], session: 1, aslEngine: "v3.1", aslTuning: "improved", diagnostics: true,
      ...("aslContinuous" in options ? { aslContinuous: options.aslContinuous } : { aslContinuous: true }) } });
    await feed(3, false);
    for (let k = 0; k < 10; k++) await Promise.resolve();
    await feed(2, false);
  }
  const glosses = () => messages("suggestion").map(m => (m.type === "suggestion" ? m.gloss : ""));

  it("suggests each sign of an unbroken movement with its time span and never confirms it", async () => {
    await start();
    for (const p of [0, 1, 2, 3]) await sign(p, 16);
    await feed(10, false);
    expect(glosses()).toEqual(["SIGN-0", "SIGN-1", "SIGN-2", "SIGN-3"]);
    expect(messages("suggestion")[1]).toMatchObject({ continuous: true, modelVersion: "v3.1", source: "model" });
    expect(messages("confirmed")).toHaveLength(0);
    expect(mock.recognize).not.toHaveBeenCalled();
  });

  it("still classifies a single paused sign once, as a whole", async () => {
    await start();
    await sign(1, 14);
    await feed(10, false);
    expect(glosses()).toEqual(["THANK-YOU"]);
    expect(mock.recognize).toHaveBeenCalledOnce();
  });

  it.each([["not requested", { aslContinuous: undefined }], ["switched off", { aslContinuous: false }], ["too slow for the device", { msPerWindow: 400 }]])("uses the isolated pipeline when %s", async (_, options) => {
    await start(options);
    for (const p of [0, 1, 2]) await sign(p, 16);
    await feed(10, false);
    expect(mock.score).not.toHaveBeenCalled();
    expect(glosses()).toEqual(["THANK-YOU"]);
  });

  it("drops window results that arrive after the session was reset", async () => {
    await start();
    let finish!: () => void;
    mock.score.mockImplementation((clips: Clip[]) => new Promise(resolve => { finish = () => resolve(scoreByPosition(clips)); }));
    for (const p of [0, 1, 2]) await sign(p, 16);
    await worker.onmessage({ data: { type: "reset", session: 2 } });
    finish();
    await feed(10, false, 2);
    expect(messages("suggestion")).toHaveLength(0);
  });

  it("recovers after a failed batch", async () => {
    await start();
    mock.score.mockRejectedValueOnce(new Error("inference failed"));
    for (const p of [0, 1]) await sign(p, 16);
    await feed(80, false);
    for (const p of [2, 3, 4]) await sign(p, 16);
    await feed(10, false);
    expect(glosses().slice(-3)).toEqual(["SIGN-2", "SIGN-3", "SIGN-4"]);
  });
});
