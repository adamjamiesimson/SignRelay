import { describe, expect, it } from "vitest";
import { arbitrate, generalOnly, type GeneralSignal, type PersonalMatch } from "../lib/adapt/arbitration";
import { EMBEDDING_SIZE, type Embedder } from "../lib/adapt/asl-v31-embedder";
import { packClip, unpackClip, type LandmarkClip } from "../lib/adapt/clip";
import { describe as descriptorOf, describeLegacyRows, STEPS } from "../lib/adapt/descriptor";
import { dtwDistance } from "../lib/adapt/dtw";
import { AdaptEngine } from "../lib/adapt/engine";
import { assessRecording } from "../lib/adapt/quality";
import type { PersonalExample, PersonalSign, SignKind } from "../lib/adapt/types";
import { syntheticClip, type SyntheticSign } from "./fixtures/adapt-clips";

// Synthetic hands: these prove the code's behaviour, not recognition of real signing.
const sign = (id: string, kind: SignKind = "community", label = id.toUpperCase(), language: PersonalSign["language"] = "asl"): PersonalSign =>
  ({ id, profileId: "p", language, label, text: id, kind, movement: "auto", createdAt: 0, updatedAt: 0 });
const example = (signId: string, clip: LandmarkClip, id = `${signId}-${Math.random()}`): PersonalExample =>
  ({ id, signId, createdAt: 0, source: "teach", clip: packClip(clip), legacyRows: null, embedding: null, fingerprint: id, warnings: [] });
const vector = (...values: [number, number][]) => { const out = new Float32Array(EMBEDDING_SIZE); for (const [i, v] of values) out[i] = v; const n = Math.hypot(...out); return out.map(v => v / n); };

/** Puts each synthetic sign on its own axis, with general words WATER (axis 0) and HOUSE (axis 1). */
function fakeEmbedder(place: (clip: LandmarkClip) => Float32Array, general = { accepted: null as string | null, p: 0.05, pUnknown: 0.9, proto: 0.1 }): Embedder & { calls: number } {
  const prototypes = new Float32Array(EMBEDDING_SIZE * 2); prototypes[0] = 1; prototypes[EMBEDDING_SIZE + 1] = 1;
  return { model: "fake", labels: ["WATER", "HOUSE"], prototypes, calls: 0,
    async embed(clip) { this.calls++; return { embedding: place(clip), general: { accepted: general.accepted, top: [{ label: general.accepted ?? "HOUSE", p: general.p }], pUnknown: general.pUnknown, proto: general.proto } }; } };
}
const motion = (clip: LandmarkClip) => { const xs = clip.map(f => f[63]).filter(Number.isFinite), ys = clip.map(f => f[64]).filter(Number.isFinite); return [Math.max(...xs) - Math.min(...xs), Math.max(...ys) - Math.min(...ys)]; };
const byMotion = (clip: LandmarkClip) => { const [x, y] = motion(clip); return vector([10, 0.2], [x > 0.15 && y < 0.1 ? 11 : y > 0.1 ? 12 : 13, 1]); };

describe("landmark descriptor", () => {
  it("ignores camera distance and position", () => {
    const near = descriptorOf(syntheticClip("circle", 1, { noise: 0 }))!, far = descriptorOf(syntheticClip("circle", 1, { noise: 0, scale: 0.6, x: 0.35, y: 0.6 }))!;
    expect(dtwDistance(near, far)).toBeLessThan(0.02);
  });
  it("separates different movements and tolerates a different speed", () => {
    const slow = descriptorOf(syntheticClip("circle", 1, { frames: 38 }))!, fast = descriptorOf(syntheticClip("circle", 2, { frames: 18 }))!, other = descriptorOf(syntheticClip("slide", 3))!;
    expect(dtwDistance(slow, fast)).toBeLessThan(dtwDistance(slow, other) / 2);
  });
  it("reads templates of the original panel into the same space", () => {
    const row = (dx: number) => { const out = new Float32Array(132); out[0] = 1; out[1] = dx; out[2] = 0.5; for (let j = 1; j < 21; j++) { out[3 + j * 3] = (j % 4) / 50; out[4 + j * 3] = j === 9 ? -1 : -0.9; } return out; };
    const legacy = describeLegacyRows(Array.from({ length: STEPS }, (_, t) => row(t / 10)), 4 / 3);
    expect(legacy.rows).toHaveLength(STEPS);
    expect(legacy.rows[10][1]).toBeCloseTo(1);
    expect(legacy.rows[10][2]).toBeCloseTo(0.375); // squashed axis undone
    expect(Math.hypot(legacy.rows[0][1 + 18], legacy.rows[0][2 + 18])).toBeCloseTo(1); // knuckle 9 is one palm away
  });
  it("stores a clip without changing what matching sees", () => {
    const clip = syntheticClip("slide", 4), again = unpackClip(packClip(clip));
    expect(dtwDistance(descriptorOf(clip)!, descriptorOf(again)!)).toBeLessThan(0.005);
    expect(packClip(clip).data.byteLength).toBeLessThan(17_000);
  });
});

describe("recording checks", () => {
  const codes = (clip: LandmarkClip, movement: "auto" | "static" | "moving" = "auto") => assessRecording(clip, descriptorOf(clip), movement).issues.map(issue => issue.code);
  it("accepts a clean recording, static or moving", () => {
    expect(codes(syntheticClip("circle", 1), "moving")).toEqual([]);
    expect(codes(syntheticClip("hold", 1), "static")).toEqual([]);
  });
  it.each([
    ["no hands", syntheticClip("hold", 1).map(frame => frame.fill(NaN, 0, 126)), "auto", "no-hands"],
    ["too short", syntheticClip("circle", 1, { frames: 3 }), "auto", "too-short"],
    ["too long", syntheticClip("circle", 1, { frames: 80 }), "auto", "too-long"],
    ["mostly lost", syntheticClip("circle", 1, { gap: [4, 20] }), "auto", "landmark-loss"],
    ["cut off", syntheticClip("circle", 1, { rest: 0 }), "auto", "cut-off"],
    ["too still", syntheticClip("hold", 1), "moving", "low-motion"],
    ["moving hold", syntheticClip("circle", 1), "static", "unexpected-motion"],
  ] as const)("reports %s", (_, clip, movement, code) => expect(codes([...clip], movement)).toContain(code));
});

describe("personal matching", () => {
  it("learns from three examples and matches a new recording without a network", async () => {
    const engine = new AdaptEngine();
    await engine.configure({ language: "bsl", enabled: true, signs: [sign("circle"), sign("slide"), sign("hold")],
      examples: (["circle", "slide", "hold"] as SyntheticSign[]).flatMap(name => [1, 2, 3].map(seed => example(name, syntheticClip(name, seed)))) });
    for (const name of ["circle", "slide", "hold"] as SyntheticSign[]) {
      const { recognition } = await engine.recognise(syntheticClip(name, 50, { scale: 0.85, x: 0.45 }));
      expect(recognition.personal[0].sign.id).toBe(name);
      expect(recognition.personal[0].method).toBe("landmarks");
    }
  });
  it("back-fills missing embeddings once and reuses them", async () => {
    const network = fakeEmbedder(byMotion), engine = new AdaptEngine(network);
    const config = { language: "asl" as const, enabled: true, signs: [sign("circle")], examples: [example("circle", syntheticClip("circle", 1), "e1")] };
    const first = await engine.configure(config);
    expect(first.embeddings.map(item => item.exampleId)).toEqual(["e1"]);
    await engine.configure(config);
    expect(network.calls).toBe(1);
  });
  it("is exactly reversible: removing an example restores the earlier result", async () => {
    const engine = new AdaptEngine(fakeEmbedder(byMotion));
    const base = [example("circle", syntheticClip("circle", 1), "a"), example("slide", syntheticClip("slide", 1), "b")], signs = [sign("circle"), sign("slide")];
    const query = syntheticClip("circle", 9), run = async (examples: PersonalExample[]) => { await engine.configure({ language: "asl", enabled: true, signs, examples }); return (await engine.recognise(query)).recognition; };
    const before = await run(base), changed = await run([...base, example("circle", syntheticClip("slide", 5), "bad")]);
    expect(changed.personal[0].score).not.toBe(before.personal[0].score);
    expect(await run(base)).toEqual(before);
  });
  it("lowers confidence when a general word is closer than the personal sign", async () => {
    const engine = new AdaptEngine(fakeEmbedder(clip => motion(clip)[0] > 0.15 ? vector([0, 0.5], [11, 1]) : vector([0, 1], [11, 0.5])));
    await engine.configure({ language: "asl", enabled: true, signs: [sign("mine")], examples: [example("mine", syntheticClip("slide", 1))] });
    const own = (await engine.recognise(syntheticClip("slide", 2))).recognition.personal[0], water = (await engine.recognise(syntheticClip("hold", 2))).recognition.personal[0];
    expect(own.margin).toBeGreaterThan(0); expect(water.margin).toBeLessThan(0);
    expect(own.confidence).toBeGreaterThan(water.confidence);
  });
  it("does not treat the same word in the general vocabulary as a rival", async () => {
    const at = vector([0, 1], [11, 0.5]);
    const margin = async (item: PersonalSign) => { const engine = new AdaptEngine(fakeEmbedder(() => at)); await engine.configure({ language: "asl", enabled: true, signs: [item], examples: [example(item.id, syntheticClip("hold", 1))] }); return (await engine.recognise(syntheticClip("hold", 2))).recognition.personal[0].margin; };
    expect(await margin(sign("mine", "established", "WATER"))).toBeGreaterThan(await margin(sign("mine", "gesture", "WATER")));
  });
  it("never uses the ASL vocabulary for another language", async () => {
    const engine = new AdaptEngine(fakeEmbedder(byMotion, { accepted: "WATER", p: 0.99, pUnknown: 0, proto: 0.95 }));
    await engine.configure({ language: "bsl", enabled: true, signs: [], examples: [] });
    expect((await engine.recognise(syntheticClip("circle", 1))).recognition.decision.outcome).toBe("none");
  });
  it("returns the general result unchanged when switched off", async () => {
    const engine = new AdaptEngine(fakeEmbedder(byMotion, { accepted: "WATER", p: 0.99, pUnknown: 0, proto: 0.95 }));
    await engine.configure({ language: "asl", enabled: false, signs: [sign("circle")], examples: [example("circle", syntheticClip("circle", 1))] });
    const { recognition } = await engine.recognise(syntheticClip("circle", 2));
    expect(recognition.personal).toEqual([]);
    expect(recognition.decision).toMatchObject({ outcome: "suggest", reason: "off", choice: { label: "WATER", source: "general" } });
  });
});

describe("checks between recordings", () => {
  const setup = async () => { const engine = new AdaptEngine(fakeEmbedder(byMotion)); await engine.configure({ language: "asl", enabled: true, signs: [sign("circle"), sign("slide")], examples: [1, 2, 3].flatMap(seed => [example("circle", syntheticClip("circle", seed)), example("slide", syntheticClip("slide", seed))]) }); return engine; };
  const target = { signId: "circle", label: "circle", kind: "community" as const, movement: "auto" as const, takes: [] };
  it("blocks learning the same recording twice", async () => {
    const { report } = await (await setup()).assess(syntheticClip("circle", 1), target);
    expect(report.ok).toBe(false); expect(report.issues.map(issue => issue.code)).toContain("duplicate");
  });
  it("accepts another genuine take", async () => {
    const { report } = await (await setup()).assess(syntheticClip("circle", 40, { frames: 28, scale: 1.1, noise: 0.02 }), target);
    expect(report.issues).toEqual([]);
  });
  it("warns about a take that matches another taught sign instead", async () => {
    const { report } = await (await setup()).assess(syntheticClip("slide", 40, { frames: 28, noise: 0.02 }), target);
    expect(report.ok).toBe(true); // the user decides
    expect(report.issues.map(issue => issue.code)).toEqual(expect.arrayContaining(["inconsistent", "conflict"]));
  });
});

describe("arbitration", () => {
  const limits = { suggest: 0.6, offer: 0.3, override: 0.1 };
  const general = (label: string | null, confidence: number | null, accepted = true): GeneralSignal => ({ label, confidence, accepted: accepted && !!label, alternatives: [] });
  const personal = (label: string, confidence: number, kind: SignKind = "established", id = label): PersonalMatch => ({ sign: sign(id, kind, label), confidence, method: "embedding", score: 0, margin: 0, examples: 3 });
  const run = (g: GeneralSignal | null, p: PersonalMatch[]) => { const { outcome, reason, choice } = arbitrate(g, p, limits); return [outcome, reason, choice?.label ?? null]; };
  it.each([
    ["both agree", general("WATER", 0.9), [personal("WATER", 0.4)], ["suggest", "agree", "WATER"]],
    ["agreement rescues a word the general policy rejected", general("WATER", 0.4, false), [personal("WATER", 0.4)], ["suggest", "agree", "WATER"]],
    ["a weak personal match never replaces an accepted word", general("WATER", 0.9), [personal("HOUSE", 0.2)], ["suggest", "general", "WATER"]],
    ["a comparable personal match asks the user", general("WATER", 0.9), [personal("HOUSE", 0.92)], ["choose", "conflict", "WATER"]],
    ["a clearly stronger personal match wins", general("WATER", 0.6), [personal("HOUSE", 0.95)], ["suggest", "personal-over-general", "HOUSE"]],
    ["an uncalibrated recogniser is never overruled", general("WATER", null), [personal("HOUSE", 0.99)], ["choose", "conflict", "WATER"]],
    ["personal alone", general("WATER", 0.2, false), [personal("HOUSE", 0.8)], ["suggest", "personal", "HOUSE"]],
    ["two close personal signs", null, [personal("HOUSE", 0.8), personal("HOME", 0.7)], ["choose", "close-personal", "HOUSE"]],
    ["a weak personal match alone", null, [personal("HOUSE", 0.4)], ["choose", "weak-personal", "HOUSE"]],
    ["nothing reliable", general("WATER", 0.2, false), [personal("HOUSE", 0.1)], ["none", "no-match", null]],
    ["no input at all", null, [], ["none", "no-match", null]],
  ])("%s", (_, g, p, expected) => expect(run(g, p)).toEqual(expected));
  it("keeps a personal gesture separate from the word it is named after", () => {
    const decision = arbitrate(general("WATER", 0.9), [personal("WATER", 0.9, "gesture", "mine")], limits);
    expect(decision.reason).toBe("conflict");
    expect(decision.alternatives[0]).toMatchObject({ kind: "gesture", signId: "mine" });
  });
  it("reports what the general model alone would say when off", () => {
    expect(generalOnly(general("WATER", 0.9))).toMatchObject({ outcome: "suggest", reason: "off" });
    expect(generalOnly(general("WATER", 0.2, false))).toMatchObject({ outcome: "none", reason: "off" });
  });
});
