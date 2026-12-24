import type { GeneralSignal } from "./arbitration";

/** Longest wait for the personal answer to a sign before the general one is shown on its own. */
export const GENERAL_HOLD_MS = 1500;

/**
 * For languages whose general recogniser is separate from Adapt. Both see the same movement but finish at different times;
 * this keeps the general word until Adapt has used it, and lets it through when no personal result comes, so one sign gives one word.
 */
export class GeneralGate<Word extends { text: string }> {
  private held: { word: Word; at: number } | null = null;
  private answered = -Infinity;

  /** A general word arrived. Dropped when Adapt has just answered the same movement. */
  hold(word: Word, now: number) { if (now - this.answered >= GENERAL_HOLD_MS) this.held = { word, at: now }; }
  /** For AdaptSession.setGeneralSource: the word for the sign that just ended. Using it consumes it. */
  read(): GeneralSignal | null {
    const word = this.held?.word;
    this.held = null;
    return word ? { label: word.text, accepted: true, confidence: null, alternatives: [] } : null;
  }
  /** Adapt produced a result people will see. */
  answer(now: number) { this.answered = now; this.held = null; }
  /** The held word once nothing else has claimed it. */
  release(now: number): Word | null {
    if (!this.held || now - this.held.at < GENERAL_HOLD_MS) return null;
    const { word } = this.held;
    this.held = null;
    return word;
  }
  reset() { this.held = null; this.answered = -Infinity; }
}
