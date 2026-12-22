import {
  AslPhraseDecoder, AslPhraseSegmenter, PHRASE_DEFAULTS,
  type PhraseOptions, type PhraseSign, type PhraseWindow, type WindowScore,
} from "./asl-phrase-decoder";

export type PhraseStep = { epoch: number; phrase: number; windows: PhraseWindow[] };
export type PhraseUpdate = { reason: "hands" | "idle" | "moving" | "ready"; clip?: Float32Array[]; observedHands?: number; signs: PhraseSign[] };

/** Share of real time that window scoring may use, leaving the rest for tracking and isolated signs. */
const BUDGET = 0.5;
const MAX_WAITING_STEPS = 2;
/** Window lengths kept when a device cannot score all of them. Fewer than three is not worth running. */
const REDUCED: Record<number, readonly number[]> = { 5: [0, 1, 2, 3, 5], 4: [0, 2, 3, 5], 3: [1, 2, 4] };

/** How many window lengths this device can score per step, or 0 when phrases must stay off. */
export function phraseCapacity(msPerWindow: number, options: PhraseOptions = PHRASE_DEFAULTS) {
  const affordable = Math.floor(BUDGET * options.step * (1000 / 15) / msPerWindow);
  return affordable >= options.durations.length ? options.durations.length : affordable >= 3 ? affordable : 0;
}

/**
 * Scheduling around the phrase decoder: a short, bounded list of window batches waiting for the model, results applied
 * in order, and nothing from before a reset. The caller owns the model and runs one batch at a time.
 */
export class AslPhraseRecognizer {
  private readonly options: PhraseOptions;
  private readonly segmenter: AslPhraseSegmenter;
  private readonly decoder: AslPhraseDecoder;
  private waiting: PhraseStep[] = [];
  private running: PhraseStep | null = null;
  private released = -1;
  private ended = new Set<number>();
  private epoch = 0;
  private msPerWindow: number;
  readonly stats = { batches: 0, windows: 0, droppedBatches: 0, signs: 0 };

  constructor(msPerWindow: number, options: PhraseOptions = PHRASE_DEFAULTS) {
    this.options = options;
    this.msPerWindow = msPerWindow;
    this.segmenter = new AslPhraseSegmenter(options);
    this.decoder = new AslPhraseDecoder(options);
  }

  get segmentStats() { return this.segmenter.stats; }
  /** False once measured inference time no longer leaves room for tracking. */
  get capable() { return phraseCapacity(this.msPerWindow, this.options) > 0; }

  reset() {
    this.segmenter.reset();
    this.clear();
  }

  resetStats() {
    this.segmenter.resetStats();
    Object.assign(this.stats, { batches: 0, windows: 0, droppedBatches: 0, signs: 0 });
  }

  suppressCurrentSegment() {
    this.segmenter.suppressCurrentSegment();
    this.clear();
  }

  observe(now: number, features: Float32Array | undefined): PhraseUpdate {
    const seen = this.segmenter.observe(now, features);
    const signs: PhraseSign[] = [];
    if (seen.clip) {
      // An isolated sign: the whole movement is classified instead of its windows.
      this.clear();
      return { reason: seen.reason, clip: seen.clip, observedHands: seen.observedHands, signs };
    }
    if (seen.phrase === undefined) return { reason: seen.reason, signs };
    if (seen.windows) {
      const kept = REDUCED[phraseCapacity(this.msPerWindow, this.options)];
      const windows = kept ? seen.windows.filter(w => kept.includes(this.options.durations.indexOf(w.frames))) : seen.windows;
      if (windows.length) this.waiting.push({ epoch: this.epoch, phrase: seen.phrase, windows });
      if (this.waiting.length > MAX_WAITING_STEPS) { this.waiting.shift(); this.stats.droppedBatches++; }
    }
    if (seen.release && this.released !== seen.phrase) {
      this.released = seen.phrase;
      if (this.decoder.current === seen.phrase) signs.push(...this.decoder.offer(seen.phrase, [], [], true));
    }
    if (seen.ended) {
      this.ended.add(seen.phrase);
      signs.push(...this.finishIfDone(seen.phrase));
    }
    this.stats.signs += signs.length;
    return { reason: seen.reason, signs };
  }

  /** The next batch to score, if any. Call `complete` with its result before asking for another. */
  next(): PhraseStep | undefined {
    if (this.running) return undefined;
    const step = this.waiting.shift();
    this.running = step ?? null;
    return step;
  }

  /** Scores for a batch, in window order; `null` when it failed. Returns the signs that became final. */
  complete(step: PhraseStep, scores: readonly (WindowScore | null)[] | null, elapsedMs?: number): PhraseSign[] {
    if (this.running === step) this.running = null;
    if (scores && elapsedMs !== undefined) {
      this.msPerWindow += 0.2 * (elapsedMs / step.windows.length - this.msPerWindow);
      this.stats.batches++;
      this.stats.windows += step.windows.length;
    }
    if (step.epoch !== this.epoch) return [];
    const signs = scores ? this.decoder.offer(step.phrase, step.windows, scores, this.released === step.phrase) : [];
    if (this.decoder.heldEnd !== undefined) this.segmenter.noteSign(step.phrase, this.decoder.heldEnd);
    signs.push(...this.finishIfDone(step.phrase));
    this.stats.signs += signs.length;
    return signs;
  }

  private finishIfDone(phrase: number) {
    if (!this.ended.has(phrase) || this.running?.phrase === phrase || this.waiting.some(step => step.phrase === phrase)) return [];
    this.ended.delete(phrase);
    return this.decoder.finish(phrase);
  }

  private clear() {
    this.epoch++;
    this.waiting = [];
    this.ended.clear();
    this.decoder.reset();
  }
}
