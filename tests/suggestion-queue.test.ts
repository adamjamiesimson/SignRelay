import { describe, expect, it } from "vitest";
import type { TranscriptEntry } from "../lib/browser-storage";
import { insertInOrder, QUEUE_LIMIT, SuggestionQueue, type NewWord } from "../lib/suggestion-queue";

const word = (text: string, extra: Partial<NewWord> = {}): NewWord => ({ text, gloss: text.toUpperCase(), confidence: 0.9, timestamp: 1, source: "model", alternatives: [], ...extra });
const texts = (queue: SuggestionQueue) => queue.words.map(item => item.text);

describe("suggestions waiting for review", () => {
  it("adds to the end and never replaces the word being reviewed", () => {
    const queue = new SuggestionQueue();
    const first = queue.add(word("My"))!;
    queue.add(word("Name"));
    queue.add(word("Adam"));
    expect(texts(queue)).toEqual(["My", "Name", "Adam"]);
    expect(queue.head).toBe(first);
  });
  it("keeps a word that was signed twice as two suggestions, even in the same millisecond", () => {
    const queue = new SuggestionQueue();
    const a = queue.add(word("Again"))!, b = queue.add(word("Again"))!;
    expect(a.id).not.toBe(b.id);
    queue.take(a.id);
    expect(queue.words).toEqual([b]);
  });
  it("lets go of a word once, so a second press cannot add it again or add the next one", () => {
    const queue = new SuggestionQueue();
    const a = queue.add(word("Yes"))!;
    queue.add(word("No"));
    expect(queue.take(a.id)?.text).toBe("Yes");
    expect(queue.take(a.id)).toBeNull();
    expect(texts(queue)).toEqual(["No"]);
  });
  it("reviews a later word on request, then returns to the oldest", () => {
    const queue = new SuggestionQueue();
    queue.add(word("One"));
    const two = queue.add(word("Two"))!;
    queue.add(word("Three"));
    queue.select(two.id);
    expect(queue.head?.text).toBe("Two");
    queue.add(word("Four"));
    expect(queue.head?.text).toBe("Two");
    queue.take(two.id);
    expect(queue.head?.text).toBe("One");
    queue.select("gone");
    expect(queue.head?.text).toBe("One");
  });
  it("refuses new words when full instead of dropping one that was shown", () => {
    const queue = new SuggestionQueue();
    for (let i = 0; i < QUEUE_LIMIT; i++) expect(queue.add(word(`W${i}`))).not.toBeNull();
    expect(queue.add(word("Late"))).toBeNull();
    expect(texts(queue)[0]).toBe("W0");
    queue.take(queue.words[0].id);
    expect(queue.add(word("Room"))?.text).toBe("Room");
  });
  it("never reuses an id after it was cleared, so an old word cannot be confirmed as a new one", () => {
    const queue = new SuggestionQueue();
    const old = queue.add(word("Old"))!;
    queue.clear();
    queue.add(word("New"));
    expect(queue.take(old.id)).toBeNull();
    expect(texts(queue)).toEqual(["New"]);
  });
});

describe("the place of an added word", () => {
  const entry = (text: string, order?: number): TranscriptEntry => ({ id: text, text, gloss: text, confidence: 1, timestamp: 1, order });
  const list = (entries: TranscriptEntry[]) => entries.map(item => item.text).join(" ");
  it("is where it was signed, whichever word was confirmed first", () => {
    let entries: TranscriptEntry[] = [];
    for (const next of [entry("three", 3), entry("one", 1), entry("four", 4), entry("two", 2)]) entries = insertInOrder(entries, next);
    expect(list(entries)).toBe("one two three four");
  });
  it("is the end for words without an order, which later words do not move past", () => {
    let entries = insertInOrder([entry("b", 5)], entry("example"));
    entries = insertInOrder(entries, entry("a", 4));
    expect(list(entries)).toBe("b example a");
  });
});
