import type { TranscriptEntry } from "./browser-storage";

export type WordOption = { text: string; gloss: string; source: "model" | "personal" | "starter" };
/** One recognised sign, waiting for the person who made it. */
export type QueuedWord = WordOption & {
  id: string;
  /** Position in the order the signs were made. Never reused, so a repeated word is a different suggestion. */
  order: number;
  confidence: number;
  timestamp: number;
  /** Other words it could have been, likeliest first. */
  alternatives: WordOption[];
  /** The page still holds this movement, so a correction can be learned from it. */
  learnable?: boolean;
  /** The recogniser could not decide between `text` and the alternatives: the person has to pick. */
  undecided?: boolean;
};
export type NewWord = Omit<QueuedWord, "id" | "order">;

/** A phrase, not a backlog. A full queue takes no more words, so none that was shown is ever dropped. */
export const QUEUE_LIMIT = 24;

/**
 * Words waiting for review, in signing order. Only the person removes a word: by adding it, rejecting it or replacing it.
 * A new suggestion goes to the end and never changes the one being looked at.
 */
export class SuggestionQueue {
  words: readonly QueuedWord[] = [];
  private selected: string | null = null;
  private next = 1;

  /** The word being decided on: the one picked by the person, otherwise the oldest. */
  get head(): QueuedWord | null { return this.words.find(word => word.id === this.selected) ?? this.words[0] ?? null; }
  get full() { return this.words.length >= QUEUE_LIMIT; }

  /** Also used for words that skip the review, so that they keep their place among those that do not. */
  takeOrder() { return this.next++; }

  add(word: NewWord): QueuedWord | null {
    if (this.full) return null;
    const order = this.takeOrder(), added = { ...word, id: `suggestion-${order}`, order };
    this.words = [...this.words, added];
    return added;
  }
  select(id: string) { if (this.words.some(word => word.id === id)) this.selected = id; }
  /** Removes one word and returns it, or null when it is no longer waiting (a second click, or a cleared queue). */
  take(id: string): QueuedWord | null {
    const word = this.words.find(item => item.id === id) ?? null;
    if (word) this.words = this.words.filter(item => item !== word);
    if (this.selected === id) this.selected = null;
    return word;
  }
  clear() { this.words = []; this.selected = null; }
}

/** Puts a word where it was signed, even when a later one was added first. Words without an order stay where they are. */
export function insertInOrder(entries: TranscriptEntry[], entry: TranscriptEntry): TranscriptEntry[] {
  let at = entries.length;
  if (entry.order !== undefined) while (at > 0 && (entries[at - 1].order ?? -1) > entry.order) at--;
  return [...entries.slice(0, at), entry, ...entries.slice(at)];
}
