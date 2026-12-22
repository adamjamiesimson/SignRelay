import { describe, expect, it } from "vitest";
import { N_POINTS } from "../engine-v3/web/preprocess.mjs";
import { AslPhraseDecoder, AslPhraseSegmenter, PHRASE_DEFAULTS, type PhraseSign, type PhraseWindow, type WindowScore } from "../lib/asl-phrase-decoder";
import { affordableDurations, AslPhraseRecognizer, type PhraseStep } from "../lib/asl-phrase-recognizer";
import { AslV31Segmenter } from "../lib/asl-v31-segmenter";

const FRAME = 1000 / 15;
const frame = (visible: boolean, x = 0.4) => {
  const f = new Float32Array(N_POINTS * 3).fill(NaN);
  if (visible) for (let i = 0; i < 21; i++) f.set([x + i / 100, 0.2, 0], i * 3);
  return f;
};
/** Signs at fixed times: a window is confident when it covers most of exactly one sign. */
const timeline = [["A", 0, 1200], ["B", 1400, 2600], ["C", 2800, 4000], ["D", 4200, 5400]] as const;
const oracle = (offset: number) => (w: Pick<PhraseWindow, "start" | "end">): WindowScore => {
  let best: WindowScore = { label: "A", p: 0.2, unknown: 0.7, proto: 0.3 };
  for (const [label, s, e] of timeline) {
    const inside = Math.min(w.end, e + offset) - Math.max(w.start, s + offset);
    const iou = inside / (Math.max(w.end, e + offset) - Math.min(w.start, s + offset));
    if (iou > 0.7) best = { label, p: 0.9 + iou / 10.1, unknown: 0.01, proto: 0.95 };
  }
  return best;
};

function run(recognizer: AslPhraseRecognizer, from: number, visibleMs: number, score: (w: PhraseWindow) => WindowScore, delaySteps = 0) {
  const signs: PhraseSign[] = [], clips: Float32Array[][] = [];
  let running: { step: PhraseStep; left: number } | null = null;
  for (let t = from; t < from + visibleMs + 1200; t += FRAME) {
    const seen = recognizer.observe(t, frame(t < from + visibleMs));
    signs.push(...seen.signs);
    if (seen.clip) clips.push(seen.clip);
    if (running && --running.left < 0) { signs.push(...recognizer.complete(running.step, running.step.windows.map(score), 10)); running = null; }
    const step: PhraseStep | undefined = running ? undefined : recognizer.next();
    if (step) running = { step, left: delaySteps };
  }
  return { signs, clips };
}

describe("continuous ASL decoding", () => {
  it("finds each sign of an unbroken movement once, in order", () => {
    const { signs, clips } = run(new AslPhraseRecognizer(10), 1000, 5400, oracle(1000));
    expect(signs.map(s => s.label)).toEqual(["A", "B", "C", "D"]);
    expect(clips).toHaveLength(0);
  });

  it("applies late results in order and still finishes the phrase", () => {
    const { signs } = run(new AslPhraseRecognizer(10), 1000, 5400, oracle(1000), 3);
    expect(signs.map(s => s.label)).toEqual(["A", "B", "C", "D"]);
  });

  it("returns an isolated movement as exactly the clip of the isolated segmenter, with no phrase signs", () => {
    const isolated = new AslV31Segmenter();
    let expected: Float32Array[] | undefined;
    for (let t = 1000; t < 3200; t += FRAME) expected ??= isolated.observe(t, frame(t < 2000)).clip;
    const { signs, clips } = run(new AslPhraseRecognizer(10), 1000, 1000, oracle(1000));
    expect(signs).toHaveLength(0);
    expect(clips).toEqual([expected]);
  });

  it("invents nothing when no window passes the gates", () => {
    const unsure = () => ({ label: "A", p: 0.99, unknown: 0.5, proto: 0.95 });
    expect(run(new AslPhraseRecognizer(10), 1000, 5400, unsure).signs).toHaveLength(0);
    const unlike = () => ({ label: "A", p: 0.99, unknown: 0, proto: PHRASE_DEFAULTS.minProto - 0.01 });
    expect(run(new AslPhraseRecognizer(10), 1000, 5400, unlike).signs).toHaveLength(0);
    const invalid = () => ({ label: "A", p: NaN, unknown: NaN, proto: NaN });
    expect(run(new AslPhraseRecognizer(10), 1000, 5400, invalid).signs).toHaveLength(0);
  });

  it("discards results from before a reset", () => {
    const recognizer = new AslPhraseRecognizer(10);
    let step: PhraseStep | undefined;
    for (let t = 1000; !step; t += FRAME) { recognizer.observe(t, frame(true)); step = recognizer.next(); }
    recognizer.reset();
    expect(recognizer.complete(step, step.windows.map(() => ({ label: "A", p: 1, unknown: 0, proto: 1 })), 10)).toEqual([]);
    expect(recognizer.next()).toBeUndefined();
  });

  it("keeps a bounded backlog while the model is busy", () => {
    const recognizer = new AslPhraseRecognizer(10);
    let running: PhraseStep | undefined;
    for (let t = 1000; t < 9000; t += FRAME) { recognizer.observe(t, frame(true)); running ??= recognizer.next(); }
    expect(recognizer.stats.droppedBatches).toBeGreaterThan(20);
    recognizer.complete(running!, null);
    let waiting = 0;
    for (let step; (step = recognizer.next()); waiting++) recognizer.complete(step, null);
    expect(waiting).toBeLessThanOrEqual(2);
  });

  it("scores one window length on slower devices and turns itself off when even that does not fit", () => {
    expect(affordableDurations(10)).toEqual(PHRASE_DEFAULTS.durations);
    expect(affordableDurations(80)).toEqual([19]);
    expect(affordableDurations(200)).toEqual([]);
    const recognizer = new AslPhraseRecognizer(80);
    let step: PhraseStep | undefined;
    for (let t = 1000; t < 4200; t += FRAME) { recognizer.observe(t, frame(true)); step = recognizer.next() ?? step; if (step) recognizer.complete(step, null); }
    expect(step!.windows.length).toBe(1);
    for (let i = 0; i < 30; i++) recognizer.complete({ ...step!, epoch: -1 }, step!.windows.map(() => null), 5000);
    expect(recognizer.capable).toBe(false);
  });

  it("does not decode the rest of a movement after a personal sign was confirmed", () => {
    const segmenter = new AslPhraseSegmenter();
    for (let t = 1000; t < 1500; t += FRAME) segmenter.observe(t, frame(true));
    segmenter.suppressCurrentSegment();
    for (let t = 1500; t < 4000; t += FRAME) expect(segmenter.observe(t, frame(true)).windows).toBeUndefined();
    let resumed = false;
    for (let t = 4000; t < 5000; t += FRAME) segmenter.observe(t, frame(false));
    for (let t = 5000; t < 6500; t += FRAME) resumed ||= Boolean(segmenter.observe(t, frame(true)).windows);
    expect(resumed).toBe(true);
  });

  it("holds signs until the movement is known to be a phrase", () => {
    const decoder = new AslPhraseDecoder({ ...PHRASE_DEFAULTS, agree: 1 });
    const good = { label: "A", p: 0.99, unknown: 0, proto: 0.95 }, bad = { ...good, p: 0.1 };
    const w = (start: number, end: number) => ({ start, end, frames: Math.round((end - start) / FRAME) });
    expect(decoder.offer(1, [w(0, 1000)], [good], false)).toEqual([]);
    expect(decoder.offer(1, [w(1000, 2000)], [bad], false)).toEqual([]);
    expect(decoder.pending.map(s => s.end)).toEqual([1000]);
    expect(decoder.offer(1, [], [], true).map(s => s.label)).toEqual(["A"]);
    expect(decoder.finish(1)).toEqual([]);
  });
});
