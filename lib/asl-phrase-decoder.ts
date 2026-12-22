import { hasHand, N_POINTS, resampleTo15Hz, signingEvidence } from "../engine-v3/web/preprocess.mjs";

/**
 * Continuous-signing decoder for the V3 models.
 *
 * AslV31Segmenter ends a sign only after 500 ms without a hand in signing space, so signs that follow each
 * other without a pause become one movement, are cut at 4 s, and are lost. This decoder keeps that exact path for a
 * movement that ends within `phraseMs` (an isolated sign). A longer movement is a phrase: overlapping windows of
 * several lengths are scored while it runs, and the best window is committed as a sign once `look` frames have passed
 * without a better overlapping one.
 *
 * Pure logic: no timers, no model, no DOM. Research, ablations and tuning: docs/sprint-02-recognition/REPORT.md.
 */
export type PhraseOptions = {
  /** A movement longer than this is decoded as a phrase. */
  phraseMs: number;
  /** ...or one that continues this long after the end of its first committed sign. */
  continueMs: number;
  /** Windows end every `step` frames of the 15 Hz grid and last `durations` frames. */
  step: number;
  durations: readonly number[];
  /** Frames without a better overlapping window before the best one is committed. */
  look: number;
  /** Frames a new sign may overlap the last committed one. */
  overlap: number;
  /** Windows of the same label (the winner included) that must overlap the winner by half. */
  agree: number;
  minTop1: number;
  minProto: number;
  maxUnknown: number;
  /** Window weight = (p * (1 - unknown) - base) * duration ** power. */
  base: number;
  power: number;
};

export const PHRASE_DEFAULTS: PhraseOptions = {
  phraseMs: 2400, continueMs: 500, step: 4, durations: [10, 14, 19, 25, 32, 40], look: 4, overlap: 0, agree: 1,
  minTop1: 0.9, minProto: 0.8, maxUnknown: 0.3, base: 0.5, power: 1,
};

export type PhraseWindow = { start: number; end: number; frames: number; clip: Float32Array[] };
export type WindowScore = { label: string; p: number; unknown: number; proto: number };
export type PhraseSign = { label: string; confidence: number; start: number; end: number; support: number };
export type PhraseObservation = {
  reason: "hands" | "idle" | "moving" | "ready";
  /** One completed isolated movement: classify it exactly as AslV31Segmenter's clip. */
  clip?: Float32Array[];
  observedHands?: number;
  /** Windows to score now, in order. Pass the scores to `AslPhraseDecoder.offer` with the same phrase id. */
  windows?: PhraseWindow[];
  /** Identifies the current movement; stable from its first window to `ended`. */
  phrase?: number;
  /** The movement is long enough to be decoded as a phrase: committed signs may be shown. */
  release?: boolean;
  /** The phrase ended: commit what is left after its last windows. */
  ended?: boolean;
};

const FRAME_MS = 1000 / 15;
const HAND_GAP_MS = 500;
const MARGIN_MS = 600;
const EDGE_MS = 7 * FRAME_MS;
const MIN_HANDS = 3;
const KEEP_MS = 5200;

type Sample = { t: number; f: Float32Array; hand: boolean; signing: boolean };

/** Splits the camera stream into isolated movements and phrase windows. */
export class AslPhraseSegmenter {
  private samples: Sample[] = [];
  private active: { id: number; start: number; lastHand: number; nextEnd: number; released: boolean; firstSignEnd?: number } | null = null;
  private waiting = false;
  private ids = 0;
  readonly stats = { opened: 0, completed: 0, capped: 0, tooFewHands: 0, phrases: 0, windows: 0 };

  private readonly options: PhraseOptions;

  constructor(options: PhraseOptions = PHRASE_DEFAULTS) { this.options = options; }

  resetStats() { for (const key of Object.keys(this.stats) as (keyof typeof this.stats)[]) this.stats[key] = 0; }

  reset() { this.samples = []; this.active = null; this.waiting = false; }

  /** A personal sign was confirmed: ignore the rest of the current movement. */
  suppressCurrentSegment() {
    const visible = this.samples.at(-1)?.hand ?? false;
    this.reset();
    this.waiting = visible;
    this.restSince = null;
  }
  private restSince: number | null = null;

  /** The first sign of the current movement was committed: if the hands keep signing, this is a phrase. */
  noteSign(phrase: number, end: number) {
    if (this.active?.id === phrase) this.active.firstSignEnd ??= end;
  }

  observe(t: number, f: Float32Array | undefined): PhraseObservation {
    if (!Number.isFinite(t) || f?.length !== N_POINTS * 3) { this.reset(); return { reason: "hands" }; }
    if (this.samples.length && t <= this.samples[this.samples.length - 1].t) this.reset();
    const hand = hasHand(f), signing = signingEvidence(f), idle = hand ? "idle" as const : "hands" as const;
    if (this.waiting) {
      this.restSince = signing ? null : this.restSince ?? t;
      if (this.restSince === null || t - this.restSince <= HAND_GAP_MS) return { reason: idle };
      this.waiting = false;
    }
    this.samples.push({ t, f, hand, signing });
    while (this.samples[0].t < t - KEEP_MS) this.samples.shift();

    if (!this.active && signing) {
      this.active = { id: ++this.ids, start: t, lastHand: t, nextEnd: t + this.options.step * FRAME_MS, released: false };
      this.stats.opened++;
    }
    const active = this.active;
    if (!active) return { reason: idle };
    if (signing) active.lastHand = t;

    if (!signing && t - active.lastHand > HAND_GAP_MS) {
      this.active = null;
      if (active.released) {
        this.drop(active.lastHand);
        return { reason: "ready", phrase: active.id, ended: true };
      }
      const segment = this.samples.filter(s => s.t >= active.start - MARGIN_MS && s.t <= Math.min(t, active.lastHand + MARGIN_MS));
      this.drop(active.lastHand);
      const observedHands = segment.filter(s => s.hand).length;
      if (observedHands < MIN_HANDS) { this.stats.tooFewHands++; return { reason: "hands" }; }
      this.stats.completed++;
      return { reason: "ready", clip: resampleTo15Hz(segment), observedHands, phrase: active.id };
    }

    if (!active.released && signing && (t - active.start > this.options.phraseMs
      || t - (active.firstSignEnd ?? Infinity) > this.options.continueMs)) { active.released = true; this.stats.phrases++; }
    const windows: PhraseWindow[] = [];
    while (active.nextEnd <= t) {
      // After a long stall only recent windows are still useful.
      if (active.nextEnd > t - KEEP_MS / 2) windows.push(...this.windowsEnding(active.nextEnd, active));
      active.nextEnd += this.options.step * FRAME_MS;
    }
    this.stats.windows += windows.length;
    return { reason: "moving", phrase: active.id, release: active.released, ...(windows.length ? { windows } : {}) };
  }

  private drop(until: number) { this.samples = this.samples.filter(s => s.t > until); }

  private windowsEnding(end: number, active: { start: number; lastHand: number }) {
    const out: PhraseWindow[] = [];
    if (end - active.lastHand > EDGE_MS) return out;
    for (const frames of this.options.durations) {
      const start = end - frames * FRAME_MS;
      if (start < active.start - EDGE_MS) break;
      const inside = this.samples.filter(s => s.t >= start && s.t <= end);
      if (inside.filter(s => s.hand).length < MIN_HANDS || !inside.some(s => s.signing && s.t < start + EDGE_MS)) continue;
      const first = this.samples.indexOf(inside[0]);
      const span = this.samples.slice(Math.max(0, first - 1), first + inside.length + 1);
      out.push({ start, end, frames, clip: resampleTo15Hz(span, start, end - FRAME_MS) });
    }
    return out;
  }
}

type Candidate = { weight: number; start: number; end: number; label: string; p: number };

/** Turns scored windows into committed signs. One instance per phrase stream; `offer` calls must be in time order. */
export class AslPhraseDecoder {
  private phrase = -1;
  private best: Candidate | null = null;
  private last = -Infinity;
  private seen: Candidate[] = [];
  private held: PhraseSign[] = [];

  private readonly options: PhraseOptions;

  constructor(options: PhraseOptions = PHRASE_DEFAULTS) { this.options = options; }

  reset() { this.phrase = -1; this.best = null; this.last = -Infinity; this.seen = []; this.held = []; }

  /** Score windows of one step. Signs are returned only when `release` is set; until then they are held. */
  offer(phrase: number, windows: readonly Pick<PhraseWindow, "start" | "end" | "frames">[], scores: readonly (WindowScore | null)[], release: boolean) {
    if (phrase !== this.phrase) { this.reset(); this.phrase = phrase; }
    const { look, overlap, minTop1, minProto, maxUnknown, base, power } = this.options;
    for (let i = 0; i < windows.length; i++) {
      const w = windows[i];
      if (this.best && w.end - this.best.end >= (look - 0.5) * FRAME_MS) this.commit();
      const s = scores[i];
      if (!s || !(s.p >= minTop1) || !(s.unknown < maxUnknown) || !(s.proto >= minProto)) continue;
      const weight = (s.p * (1 - s.unknown) - base) * w.frames ** power;
      if (weight <= 0) continue;
      const candidate = { weight, start: w.start, end: w.end, label: s.label, p: s.p };
      this.seen.push(candidate);
      if (w.start < this.last - (overlap + 0.5) * FRAME_MS) continue;
      if (!this.best || weight > this.best.weight) this.best = candidate;
    }
    return release ? this.held.splice(0) : [];
  }

  get current() { return this.phrase; }

  /** End of the first committed sign that has not been released yet. */
  get heldEnd() { return this.held[0]?.end; }

  /** The phrase ended: commit the pending best window. */
  finish(phrase: number) {
    if (phrase !== this.phrase) return [];
    if (this.best) this.commit();
    const out = this.held;
    this.reset();
    return out;
  }

  private commit() {
    const best = this.best!;
    this.best = null;
    const support = this.seen.filter(c => c.label === best.label
      && Math.min(c.end, best.end) - Math.max(c.start, best.start) >= 0.5 * Math.min(c.end - c.start, best.end - best.start)).length;
    // An unsupported winner still ends its stretch, so that its fragments are not offered again.
    this.last = best.end;
    if (support >= this.options.agree) this.held.push({ label: best.label, confidence: best.p, start: best.start, end: best.end, support });
    this.seen = this.seen.filter(c => c.end > best.end);
  }
}
