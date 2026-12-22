import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { MemoryBackend } from "../lib/adapt/backend";
import { createBackup, parseBackup } from "../lib/adapt/backup";
import { packClip, type LandmarkClip } from "../lib/adapt/clip";
import { AdaptEngine } from "../lib/adapt/engine";
import type { LegacySource } from "../lib/adapt/legacy";
import { AdaptSession, type AdaptRequest } from "../lib/adapt/session";
import { AdaptStore } from "../lib/adapt/store";
import { recognizePersonalTemplate } from "../lib/personalized-recognition";
import type { CalibrationTemplate, VisionFrame } from "../lib/vision-types";
import { syntheticClip } from "./fixtures/adapt-clips";

/** Everything a browser offers for sending data. Any use fails the test. */
const network = vi.fn(() => { throw new Error("Adapt tried to use the network"); });
beforeEach(() => { for (const name of ["fetch", "XMLHttpRequest", "WebSocket", "EventSource", "RTCPeerConnection"]) vi.stubGlobal(name, network); vi.stubGlobal("navigator", { sendBeacon: network, storage: undefined }); });
afterEach(() => { vi.unstubAllGlobals(); expect(network).not.toHaveBeenCalled(); });

function port() {
  const engine = new AdaptEngine();
  const self = { onmessage: null as ((event: MessageEvent) => void) | null, onerror: null, terminate: vi.fn(), sent: [] as string[],
    postMessage(raw: AdaptRequest) {
      const request = structuredClone(raw); self.sent.push(request.type);
      const run = request.type === "start" ? Promise.resolve({ network: false }) : request.type === "configure" ? engine.configure(request.config)
        : request.type === "recognise" ? engine.recognise(request.clip, request.external) : engine.assess(request.clip, request.target, request.rawEnds);
      void run.then(result => self.onmessage?.({ data: structuredClone({ id: request.id, result }) } as MessageEvent));
    } };
  return self;
}
const open = (legacy: LegacySource | null = null) => AdaptStore.open({ backend: new MemoryBackend(), legacy });
const takes = (name: "circle" | "slide" | "hold", from = 1) => [0, 1, 2].map(i => ({ clip: packClip(syntheticClip(name, from + i)) }));
const start = (store: AdaptStore, language: "asl" | "bsl" = "asl") => { const ports: ReturnType<typeof port>[] = [];
  return { ports, session: new AdaptSession(store, language, () => { const next = port(); ports.push(next); return next as unknown as Worker; }) }; };
const best = async (session: AdaptSession, clip: LandmarkClip) => (await session.recognise(clip)).recognition;

describe("privacy", () => {
  it("teaches, recognises, corrects and backs up without touching the network", async () => {
    const store = await open(), { session } = start(store);
    await store.learn({ language: "asl", label: "circle", kind: "community" }, takes("circle"), "teach");
    expect((await best(session, syntheticClip("circle", 9))).personal[0].sign.label).toBe("CIRCLE");
    await store.updateSettings({ correctionLearning: true });
    await store.learn({ language: "asl", label: "slide", kind: "community" }, takes("slide").slice(0, 1), "correction", "CIRCLE");
    await createBackup(store);
    session.close();
  });
  it("has one place that downloads anything, and it can only fetch the pinned model from this site", () => {
    const files = ["lib/adapt", "components/adapt", "workers"].flatMap(dir => readdirSync(dir).filter(file => /\.tsx?$/.test(file)).filter(file => dir !== "workers" || file.startsWith("adapt")).map(file => join(dir, file)));
    const text = Object.fromEntries(files.map(file => [file, readFileSync(file, "utf8")]));
    const sends = /\bfetch\(|XMLHttpRequest|sendBeacon|WebSocket|EventSource|RTCPeerConnection|https?:\/\//;
    expect(files.filter(file => sends.test(text[file]))).toEqual([]);
    expect(files.filter(file => text[file].includes("downloadModelBytes("))).toEqual(["lib/adapt/asl-v31-embedder.ts"]);
    expect(text["lib/adapt/asl-v31-embedder.ts"]).toContain("downloadModelBytes(`${ASL_V31_ASSET_PATH}/${file}`");
  });
  it("stores coordinates of hands and upper body only: no pixels, sound or face mesh", async () => {
    const store = await open(), backend = (store as unknown as { backend: MemoryBackend }).backend;
    await store.learn({ language: "asl", label: "circle", kind: "community" }, takes("circle"), "teach");
    const [example] = (await backend.load()).examples as { clip: { frames: number; data: Int16Array } }[];
    expect(example.clip.data.length).toBe(example.clip.frames * 55 * 3);
    expect(Object.keys(example).sort()).toEqual(["clip", "createdAt", "embedding", "fingerprint", "id", "legacyRows", "signId", "source", "warnings"]);
  });
});

describe("switched off", () => {
  it("starts no worker, downloads nothing and ignores the camera", async () => {
    const store = await open(); await store.updateSettings({ enabled: false });
    const { ports, session } = start(store), results = vi.fn(); session.onResult(results);
    for (const [i, features] of syntheticClip("circle", 1, { rest: 14 }).entries()) session.pushFrame({ timestamp: i * 1000 / 15, hands: [], face: [], pose: [], aslV3Features: features } as VisionFrame);
    expect(ports).toHaveLength(0); expect(session.status.state).toBe("off"); expect(results).not.toHaveBeenCalled();
    session.close();
  });
  it("releases the worker when turned off, keeps what was learned, and picks up again when turned on", async () => {
    const store = await open(), { ports, session } = start(store);
    await store.learn({ language: "asl", label: "circle", kind: "community" }, takes("circle"), "teach");
    await vi.waitFor(() => expect(session.status.state).toBe("ready"));
    await store.updateSettings({ enabled: false });
    await new Promise(resolve => setTimeout(resolve, 5));
    expect(ports[0].terminate).toHaveBeenCalled(); expect(ports).toHaveLength(1); expect(session.status.state).toBe("off"); expect(store.signs()).toHaveLength(1);
    await store.updateSettings({ enabled: true });
    expect(ports).toHaveLength(2); expect((await best(session, syntheticClip("circle", 9))).personal[0].sign.label).toBe("CIRCLE");
    session.close();
  });
  it("turning it off while it is still starting does not restart it", async () => {
    const store = await open(), { ports, session } = start(store);
    await store.updateSettings({ enabled: false }); await new Promise(resolve => setTimeout(resolve, 5));
    expect(ports).toHaveLength(1); expect(session.status.state).toBe("off");
    session.close();
  });
});

describe("forgetting reaches recognition", () => {
  const taught = async () => {
    const store = await open(), { session } = start(store);
    const { sign, examples } = await store.learn({ language: "asl", label: "circle", kind: "community" }, takes("circle"), "teach");
    await store.learn({ language: "asl", label: "slide", kind: "community" }, takes("slide"), "teach");
    return { store, session, sign, examples, names: async () => (await best(session, syntheticClip("circle", 9))).personal.map(match => match.sign.label).sort() };
  };
  it("a deleted example no longer influences the match", async () => {
    const { store, session, examples } = await taught(), before = (await best(session, syntheticClip("circle", 9))).personal[0];
    await store.deleteExample(examples[0].id); const after = (await best(session, syntheticClip("circle", 9))).personal[0];
    expect(after.examples).toBe(before.examples - 1); expect(after.score).not.toBe(before.score); session.close();
  });
  it("a deleted sign, an undone lesson, a reset profile and a full delete are gone at once", async () => {
    const one = await taught(); await one.store.deleteSign(one.sign.id); expect(await one.names()).toEqual(["SLIDE"]);
    await one.store.undoLastLearning(); expect(await one.names()).toEqual([]); one.session.close();
    const two = await taught(); await two.store.resetProfile(); expect(await two.names()).toEqual([]); two.session.close();
    const three = await taught(); await three.store.deleteEverything(); expect(await three.names()).toEqual([]);
    expect(three.store.history()).toEqual([]); expect(three.store.settings.correctionLearning).toBe(false); three.session.close();
  });
  it("a corrected example can be undone without losing the lesson before it", async () => {
    const { store, session, sign } = await taught(); await store.updateSettings({ correctionLearning: true });
    const clip = syntheticClip("circle", 9), before = (await best(session, clip)).personal[0].score;
    await store.learn({ signId: sign.id }, [{ clip: packClip(syntheticClip("hold", 4)) }], "correction", "SLIDE"); expect((await best(session, clip)).personal[0].examples).toBe(4);
    await store.undoLastLearning(); expect((await best(session, clip)).personal[0]).toMatchObject({ score: before, examples: 3 }); session.close();
  });
});

describe("separation", () => {
  it("never matches another profile's or language's signs, and switching back restores them", async () => {
    const store = await open(), { session } = start(store), first = store.activeProfile.id;
    await store.learn({ language: "asl", label: "circle", kind: "community" }, takes("circle"), "teach");
    await store.learn({ language: "bsl", label: "slide", kind: "community" }, takes("slide"), "teach");
    const names = async () => (await best(session, syntheticClip("circle", 9))).personal.map(match => match.sign.label);
    expect(await names()).toEqual(["CIRCLE"]);
    await store.createProfile("Someone else"); expect(await names()).toEqual([]);
    await store.selectProfile(first); expect(await names()).toEqual(["CIRCLE"]); session.close();
  });
  it("recognises the same way after a backup is restored on another device", async () => {
    const store = await open(), other = await open(), clip = syntheticClip("circle", 9);
    await store.learn({ language: "asl", label: "circle", kind: "community" }, takes("circle"), "teach");
    await other.importSigns((await parseBackup(await createBackup(store))).signs);
    const [a, b] = [start(store).session, start(other).session];
    expect((await best(b, clip)).personal[0].score).toBeCloseTo((await best(a, clip)).personal[0].score, 10); a.close(); b.close();
  });
});

describe("the original panel", () => {
  it("is copied once and answers once: an emptied template list leaves only Adapt matching", async () => {
    const template: CalibrationTemplate = { id: "old", language: "asl", gloss: "WAVE", text: "Wave", createdAt: 1, frames: Array.from({ length: 24 }, (_, t) => Array.from({ length: 208 }, (_, i) => i === 0 || i === 66 ? 1 : Math.sin(i + t / 8) * 0.2)) };
    const store = await open({ load: async () => [template], remove: async () => {}, clear: async () => {} }), { session } = start(store);
    const { personal } = await best(session, syntheticClip("circle", 1)); expect(personal.map(match => match.sign.label)).toEqual(["WAVE"]);
    const frames = Array.from({ length: 30 }, (_, i): VisionFrame => ({ timestamp: i * 66, hands: [{ landmarks: Array.from({ length: 21 }, (_, j) => ({ x: .5 + j / 100, y: .5 - j / 100, z: 0 })), handedness: "Right", gesture: "None", gestureScore: 0 }], face: [], pose: [] }));
    expect(recognizePersonalTemplate(frames, [])).toBeNull(); session.close();
  });
});
