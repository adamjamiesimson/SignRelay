import { describe, expect, it, vi } from "vitest";
import { MemoryBackend } from "../lib/adapt/backend";
import { bothHands, packClip, type LandmarkClip } from "../lib/adapt/clip";
import { AdaptEngine } from "../lib/adapt/engine";
import { oneHanded } from "../lib/adapt/guidance";
import { AdaptSession, type Seen } from "../lib/adapt/session";
import { AdaptStore } from "../lib/adapt/store";
import type { VisionFrame } from "../lib/vision-types";
import { syntheticClip } from "./fixtures/adapt-clips";
import { adaptPort } from "./fixtures/adapt-port";
import { fakeProvider } from "./fixtures/adapt-provider";

/** The same movement with the hand in both places, a little apart. */
const twoHanded = (clip: LandmarkClip) => clip.map(frame => { const out = frame.slice(), [from, to] = Number.isFinite(frame[0]) ? [0, 63] : [63, 0]; for (let k = 0; k < 63; k++) out[to + k] = frame[from + k] + (k % 3 === 0 ? .2 : 0); return out; });
const axis = () => { const out = new Float32Array(384); out[10] = 1; return out; };

describe("a second hand the tracker labelled like the first", () => {
  it("is noticed while recording, and forgotten with the take", async () => {
    const store = await AdaptStore.open({ backend: new MemoryBackend(), legacy: null }), session = new AdaptSession(store, "asl", () => adaptPort() as unknown as Worker), takes: Seen[] = []; session.captureTakes((_, seen) => takes.push(seen));
    let time = 0; const sign = (labels: string[]) => { for (const features of syntheticClip("circle", 1, { rest: 14 })) session.pushFrame({ timestamp: time += 1000 / 15, hands: Number.isFinite(features[63]) || Number.isFinite(features[0]) ? labels.map(handedness => ({ handedness, landmarks: [] })) : [], face: [], pose: [], aslV3Features: features } as unknown as VisionFrame); };
    sign(["Right", "Right"]); sign(["Right", "Left"]); sign(["Right"]); expect(takes.map(item => item.secondHandLost)).toEqual([true, false, false]);
    const target = { label: "circle", kind: "community" as const, movement: "auto" as const, takes: [] }, clip = syntheticClip("circle", 1);
    const { report } = await session.assess(clip, target, true, { secondHandLost: true }), usual = await session.assess(clip, target); expect(report.ok).toBe(true); expect(report.issues.find(issue => issue.code === "landmark-loss")?.message).toMatch(/one hand is missing/); expect(usual.report.issues.some(issue => issue.code === "landmark-loss")).toBe(false);
    session.close();
  });
  it("is pointed out among saved examples only where the others show both hands", () => {
    const ids = (shares: number[]) => oneHanded(shares.map((both, i) => ({ id: `${i}`, both })));
    expect(ids([.9, .8, .1])).toEqual(["2"]); expect(ids([.9, 0])).toEqual(["1"]); expect(ids([0, .1, .9])).toEqual([]); expect(ids([.9, .5, .4])).toEqual([]); expect(ids([0, 0])).toEqual([]);
  });
  it("and recordings a model cannot read are marked for recording again, never deleted", async () => {
    const store = await AdaptStore.open({ backend: new MemoryBackend(), legacy: null }), whole = [1, 2].map(seed => twoHanded(syntheticClip("circle", seed))), single = syntheticClip("circle", 3); expect(bothHands(whole[0])).toBe(1); expect(bothHands(single)).toBe(0);
    await store.learn({ language: "asl", label: "circle", kind: "community" }, [...whole, single, syntheticClip("circle", 4).slice(0, 20)].map(clip => ({ clip: packClip(clip) })), "teach");
    const examples = store.examples(store.signs()[0].id), provider = fakeProvider(axis), refuse = vi.spyOn(provider, "embed"); refuse.mockImplementation(async clip => clip.length < 20 && bothHands(clip) === 0 ? null : { embedding: axis(), general: { accepted: null, top: [{ label: "HOUSE", p: .1 }], pUnknown: .9, proto: 0 } });
    const engine = new AdaptEngine(provider); await engine.configure({ language: "asl", enabled: true, signs: store.signs(), examples: [...examples, { ...examples[0], id: "old", clip: null, legacyRows: new Float32Array(24 * 132), embedding: null }] });
    const notes = engine.review(); expect(notes).toContainEqual({ exampleId: "old", code: "unread" }); expect(notes.filter(note => note.code === "one-hand").map(note => note.exampleId)).toEqual([examples[2].id, examples[3].id]); expect(store.signs()).toHaveLength(1);
  });
});
