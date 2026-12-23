import { describe, expect, it, vi } from "vitest";
import { packClip } from "../lib/adapt/clip";
import { AdaptEngine } from "../lib/adapt/engine";
import { EngineHost } from "../lib/adapt/host";
import { confusionAdvice, impact, selfTest, standFor, type Candidate, type Words } from "../lib/adapt/learning";
import { dot, prototypeOf } from "../lib/adapt/space";
import { featureValues, jointConfidence, type Evidence } from "../lib/adapt/tuning";
import { v31Tuning } from "../lib/adapt/tuning-v31";
import type { PersonalExample, PersonalSign } from "../lib/adapt/types";
import { syntheticClip, type SyntheticSign } from "./fixtures/adapt-clips";
import { fakeProvider } from "./fixtures/adapt-provider";

const SIZE = 384, tuning = v31Tuning("test"), { advice } = tuning, rule = tuning.wordAsExample!;
const at = (...parts: [number, number][]) => { const out = new Float32Array(SIZE); for (const [i, v] of parts) out[i] = v; const n = Math.hypot(...out); return out.map(v => v / n); };
const none: Words = { size: SIZE, values: new Float32Array() };
const candidate = (id: string, vectors: Float32Array[], word = -1): Candidate => ({ id, text: id, word, prototype: prototypeOf(vectors)!, vectors: vectors.map((vector, i) => ({ id: `${id}${i}`, vector })) });

describe("a general word as one more example", () => {
  const word = at([0, 1]), near = [at([0, 1], [1, .6])], far = [at([0, .1], [1, 1])];
  it("steadies a sign that is signed the same way, less with every recording", () => {
    const pull = (examples: Float32Array[]) => dot(standFor(examples, word, rule)!, word) - dot(prototypeOf(examples)!, word);
    expect(pull(near)).toBeGreaterThan(.05); expect(pull([...near, ...near, ...near, ...near])).toBeLessThan(pull(near) / 2);
  });
  it("is ignored when the user's version is different, or there is no such word", () => {
    expect(standFor(far, word, rule)).toEqual(prototypeOf(far)); expect(standFor(near, null, rule)).toEqual(prototypeOf(near)); expect(standFor([], word, rule)).toBeNull();
  });
});

describe("what saved examples say about a sign", () => {
  const clear = candidate("clear", [at([10, 1]), at([10, 1], [11, .1]), at([10, 1], [12, .1])]);
  const twinA = candidate("big", [at([20, 1]), at([20, 1], [21, .1])]), twinB = candidate("tall", [at([20, 1], [22, .1]), at([20, 1], [23, .1])]);
  const odd = candidate("odd", [at([30, 1]), at([30, 1], [31, .1]), at([10, 1], [30, .4])]);
  it("calls a sign that stands apart strong and asks for nothing", () => expect(selfTest(clear, [clear, twinA], none, tuning)).toMatchObject({ strength: "strong", record: false, sameAs: null, rival: null }));
  it("recognises one movement under two names, and does not ask for recordings that can't help", () => expect(selfTest(twinA, [twinA, twinB, clear], none, tuning)).toMatchObject({ strength: "weak", sameAs: { text: "tall" }, record: false }));
  it("can't judge a single example", () => expect(selfTest(candidate("one", [at([1, 1])]), [clear], none, tuning)).toMatchObject({ strength: "untested", lead: null, record: true }));
  it("shows which example holds the sign back", () => {
    const { contributions } = selfTest(odd, [odd, clear], none, tuning), lowest = contributions.reduce((a, b) => b.value < a.value ? b : a); expect(lowest.exampleId).toBe("odd2"); expect(lowest.value).toBeLessThanOrEqual(0);
  });
  it("counts general words as rivals, but not the sign's own word", () => {
    const words: Words = { size: SIZE, values: at([10, 1]) }; expect(selfTest(clear, [clear], words, tuning).strength).toBe("weak"); expect(selfTest({ ...clear, word: 0 }, [clear], words, { ...tuning, wordAsExample: null }).strength).toBe("strong");
  });
});

describe("what a new example does to other signs", () => {
  const mine = candidate("mine", [at([1, 1]), at([1, 1], [2, .2])]), other = candidate("other", [at([5, 1]), at([5, 1], [6, .2])]);
  it("names a sign that would lose, and only that one", () => {
    const wrong = candidate("mine", [at([1, 1]), at([5, 1]), at([5, 1], [7, .1])]); expect(impact(mine, wrong, [mine, other, candidate("third", [at([9, 1])])], none, advice).map(item => item.text)).toEqual(["other"]);
  });
  it("says nothing about a genuine example, or about a sign that was already behind something else", () => {
    expect(impact(mine, candidate("mine", [at([1, 1]), at([1, 1], [3, .3])]), [mine, other], none, advice)).toEqual([]);
    const words: Words = { size: SIZE, values: at([5, 1]) }, wrong = candidate("mine", [at([5, 1], [7, .1])]); expect(impact(mine, wrong, [mine, other], words, advice)).toEqual([]);
  });
});

describe("signs that keep being mixed up", () => {
  const big = candidate("big", [at([20, 1]), at([20, 1], [21, .1])]), tall = candidate("tall", [at([20, 1], [22, .1])]), cat = candidate("cat", [at([1, 1])]), dog = candidate("dog", [at([1, .6], [2, 1])]);
  const mix = (meantId: string, shownId: string, times: number) => Array.from({ length: times }, () => ({ meantId, shownId }));
  const next = (items: ReturnType<typeof mix>) => confusionAdvice(items, [big, tall, cat, dog], advice).map(item => [item.meant.text, item.next]);
  it("waits for a second time, asks for one example of the missed sign, then stops asking", () => {
    expect(next(mix("cat", "dog", 1))).toEqual([]); expect(next(mix("cat", "dog", 2))).toEqual([["cat", "record"]]); expect(next(mix("cat", "dog", 4))).toEqual([["cat", "enough"]]);
  });
  it("counts both directions together and strengthens the sign missed most", () => expect(next([...mix("cat", "dog", 1), ...mix("dog", "cat", 2)])).toEqual([["dog", "record"]]));
  it("never asks for recordings of one movement with two names", () => expect(next(mix("big", "tall", 2))).toEqual([["big", "same"]]));
  it("ignores signs that no longer exist", () => expect(next(mix("gone", "cat", 5))).toEqual([]));
});

describe("inside the engine", () => {
  const extent = (clip: Float32Array[], axis: number) => { const v = clip.map(frame => frame[63 + axis]).filter(Number.isFinite); return Math.max(...v) - Math.min(...v); };
  const sign = (id: string): PersonalSign => ({ id, profileId: "p", language: "asl", label: id.toUpperCase(), text: id, kind: "community", movement: "auto", createdAt: 0, updatedAt: 0 });
  const example = (signId: string, name: SyntheticSign, seed: number, more: Partial<PersonalExample> = {}): PersonalExample => ({ id: `${signId}-${name}-${seed}`, signId, createdAt: 0, source: "teach", clip: packClip(syntheticClip(name, seed)), legacyRows: null, embedding: null, fingerprint: `${signId}${name}${seed}`, warnings: [], ...more });
  const engine = () => new AdaptEngine(fakeProvider(clip => extent(clip, 1) > .1 ? at([10, 1], [40, .1]) : extent(clip, 0) > .15 ? at([11, 1], [40, .1]) : at([12, 1], [40, .1])));
  it("offers both names for one movement and says why", async () => {
    const target = engine(); await target.configure({ language: "asl", enabled: true, signs: [sign("big"), sign("tall"), sign("cat")], examples: [1, 2, 3].flatMap(seed => [example("big", "circle", seed), example("tall", "circle", seed + 10), example("cat", "hold", seed)]) });
    const { decision, personal } = (await target.recognise(syntheticClip("circle", 50))).recognition; expect(personal[0].sameAs).toBeDefined();
    if (decision.outcome === "choose") { expect(decision.reason).toBe("same-movement"); expect(decision.explanation).toMatch(/the same way/); }
    expect(decision.outcome).not.toBe("suggest");
  });
  it("learns about confusions only from corrections the user approved or made during this visit", async () => {
    const target = engine(), correct = (seed: number) => example("cat", "hold", seed, { source: "correction", predicted: "dog" });
    const signs = [sign("cat"), sign("dog")], base = [example("cat", "hold", 1), example("dog", "slide", 1)];
    await target.configure({ language: "asl", enabled: true, signs, examples: [...base, correct(2)] }); expect(target.insights().confusions).toEqual([]);
    expect(target.insights([{ meantId: "cat", shownId: "dog" }]).confusions).toMatchObject([{ meant: { text: "cat" }, times: 2, next: "record" }]);
    await target.configure({ language: "asl", enabled: true, signs, examples: base }); expect(target.insights().confusions).toEqual([]); // undone, so forgotten
  });
  it("warns while teaching when takes would pull another sign's answers away", async () => {
    const target = engine(); await target.configure({ language: "asl", enabled: true, signs: [sign("cat")], examples: [1, 2, 3].map(seed => example("cat", "hold", seed)) });
    const take = async (name: SyntheticSign) => ({ clip: packClip(syntheticClip(name, 70)), embedding: (await target.recognise(syntheticClip(name, 70))).embedding });
    const advise = async (name: SyntheticSign) => target.guide({ label: "dog", kind: "community", movement: "auto", takes: [await take(name)] })!.affects!.map(item => item.text);
    expect(await advise("hold")).toEqual(["cat"]); expect(await advise("circle")).toEqual([]);
  });
});

describe("evidence", () => {
  const evidence: Evidence = { similarity: .8, leadOverSigns: .3, leadOverWords: .2, agrees: 1, logExamples: 1, logSigns: 4, wordCrowd: .2, signCrowd: .3, signDensity: .4, top: 2, pUnknown: .1, proto: .5 };
  it("multiplies named factors", () => expect(featureValues(["similarity", "logSigns*similarity", "agrees*top"], evidence)).toEqual([.8, 3.2, 2]));
  it("does not let the general model's doubt decide about someone's own sign", () => {
    // V3.1 only says "unknown" to signs it was trained to reject. Someone's own sign gets no such warning, so the decision must not count on one.
    const fitted = v31Tuning("m"), own = (more: Partial<Evidence>) => jointConfidence(fitted, { ...evidence, agrees: 0, ...more }).own;
    expect(own({ pUnknown: .95, top: -3, proto: .3 })).toBeCloseTo(own({ pUnknown: 0, top: 3, proto: .9 }), 10);
  });
  it("gives chances that never add up to more than one, however strong the evidence", () => {
    const strong = { ...tuning, joint: { features: ["similarity" as const], own: { bias: 900, weights: [0] }, other: { bias: 900, weights: [0] } } }, { own, other } = jointConfidence(strong, { ...evidence, agrees: 0 });
    expect(own + other).toBeLessThanOrEqual(1); expect(own).toBeCloseTo(.5, 5); expect(jointConfidence(strong, evidence).other).toBe(0);
  });
});

describe("advice about many signs", () => {
  const settle = () => new Promise(resolve => setTimeout(resolve));
  it("lets a sign be recognised first, and starts over when the signs change", async () => {
    const provider = fakeProvider(() => at([3, 1])), host = new EngineHost([{ model: provider.model, load: async () => provider }]);
    await host.handle({ type: "start", id: 0, loadNetwork: true });
    const vectors = Array.from({ length: 240 }, (_, i) => Float32Array.from({ length: provider.size }, (_, j) => Math.sin(i * 7.3 + j * (1 + i % 11)))), clip = packClip(syntheticClip("circle", 1));
    const config = (count: number) => ({ language: "asl" as const, enabled: true, signs: Array.from({ length: count }, (_, i) => ({ id: `S${i}`, profileId: "p", language: "asl", label: `S${i}`, text: `S${i}`, kind: "community", movement: "auto", createdAt: 0, updatedAt: 0 }) satisfies PersonalSign), examples: Array.from({ length: count * 3 }, (_, i) => ({ id: `e${i}`, signId: `S${i % count}`, createdAt: i, source: "teach" as const, clip, legacyRows: null, embedding: { model: provider.model, values: vectors[i % 240] }, fingerprint: `${i}`, warnings: [] })) });
    await host.handle({ type: "configure", id: 1, config: config(80) });
    const order: string[] = [], steps = vi.spyOn(host.engine, "insightSteps").mockImplementation(function* () { for (let i = 0; i < 40; i++) { const until = performance.now() + 3; while (performance.now() < until); yield; } return { signs: [], confusions: [] }; });
    const advice = host.handle({ type: "insights", id: 2, noted: [] }).then(() => order.push("advice")); await settle(); await settle();
    const answer = host.handle({ type: "recognise", id: 3, clip: syntheticClip("circle", 2), external: null }).then(() => order.push("answer"));
    await Promise.all([advice, answer]); expect(order).toEqual(["answer", "advice"]); expect(steps).toHaveBeenCalledTimes(1);
    const again = host.handle({ type: "insights", id: 4, noted: [] }); await settle(); await settle(); await host.handle({ type: "configure", id: 5, config: config(79) }); await again; expect(steps).toHaveBeenCalledTimes(3); steps.mockRestore();
    expect(await host.handle({ type: "insights", id: 6, noted: [] })).toEqual(host.engine.insights()); expect(await host.handle({ type: "review", id: 7 })).toEqual(host.engine.review());
  });
});
