import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { missingVoice, SpeechQueue, type SpokenWord } from "../lib/speech-queue";

/** Plays one utterance at a time, and only ends it when the test says so. */
function platform() {
  const heard: string[] = [];
  let current: SpeechSynthesisUtterance | null = null;
  const synthesis = {
    speaking: false, pending: false, voices: [] as { lang: string }[], getVoices() { return this.voices; },
    speak(utterance: SpeechSynthesisUtterance) { expect(current).toBeNull(); current = utterance; synthesis.speaking = true; heard.push(utterance.text); utterance.onstart?.({} as SpeechSynthesisEvent); },
    cancel() { const cut = current; current = null; synthesis.speaking = false; cut?.onerror?.({ error: "interrupted" } as SpeechSynthesisErrorEvent); },
  };
  const end = (error?: string) => { const done = current!; current = null; synthesis.speaking = false; if (error) done.onerror?.({ error } as SpeechSynthesisErrorEvent); else done.onend?.({} as SpeechSynthesisEvent); };
  vi.stubGlobal("window", { speechSynthesis: synthesis, SpeechSynthesisUtterance: class { constructor(public text: string) {} } });
  return { heard, synthesis, end };
}
const word = (id: string, text = id) => ({ id, text });
const make = () => {
  const speaking: boolean[] = [], problems: string[] = [];
  const queue = new SpeechQueue(on => speaking.push(on), problem => problems.push(problem)), voice = { volume: 1, rate: 1, lang: "en-US" };
  return { speaking, problems, stop: () => queue.stop(), hold: (id: string) => queue.hold(id), sync: queue.sync.bind(queue),
    add: (words: SpokenWord[]) => queue.add(words, voice), replace: (words: SpokenWord[]) => queue.replace(words, voice) };
};

describe("speech queue", () => {
  beforeEach(() => void vi.useFakeTimers());
  afterEach(() => { vi.unstubAllGlobals(); vi.useRealTimers(); });

  it("says words in order, one at a time", () => {
    const { heard, end } = platform(), queue = make(), { speaking } = queue;
    queue.add([word("One")]); queue.add([word("Two")]);
    expect(heard).toEqual(["One"]); end(); expect(heard).toEqual(["One", "Two"]); end();
    expect(speaking).toEqual([true, false, true, false]);
  });
  it("reports a browser that accepts words and never says them", () => {
    for (const busy of [false, true]) {
      const { synthesis } = platform(), queue = make();
      synthesis.speak = () => { synthesis.speaking = busy; }; // no start, no end, no error: Chrome without voices
      queue.add([word("One")]); vi.advanceTimersByTime(3000);
      expect(queue.problems).toEqual(["failed"]); vi.advanceTimersByTime(9000); expect(queue.problems).toHaveLength(1);
    }
  });
  it("gives an online voice time to start", () => {
    const { synthesis } = platform(), queue = make();
    synthesis.voices = [{ lang: "en-US" }]; synthesis.speak = () => { synthesis.speaking = true; };
    queue.add([word("One")]); vi.advanceTimersByTime(8000); expect(queue.problems).toEqual([]); queue.stop();
  });
  it("never says a word that was removed while it waited, and lets the current word finish", () => {
    const { heard, end } = platform(), queue = make();
    for (const text of ["One", "Wrong", "Two"]) queue.add([word(text)]);
    queue.sync([word("One"), word("Two")]);
    expect(heard).toEqual(["One"]); end(); end();
    expect(heard).toEqual(["One", "Two"]);
  });
  it("stops at once when what is being said contains a removed word", () => {
    const { heard, synthesis } = platform(), queue = make(), { speaking } = queue;
    queue.replace([word("My"), word("Secret")]); queue.sync([word("My")]);
    expect(heard).toEqual(["My Secret"]); expect(synthesis.speaking).toBe(false); expect(speaking.at(-1)).toBe(false);
  });
  it("waits while a word is being corrected, then says the correction", () => {
    const { heard, end } = platform(), queue = make();
    for (const text of ["One", "Mistake", "Three"]) queue.add([word(text)]);
    queue.hold("Mistake"); end();
    expect(heard).toEqual(["One"]);
    queue.sync([word("One"), word("Mistake", "Right"), word("Three")]); end();
    expect(heard).toEqual(["One", "Right", "Three"]);
  });
  it("reports failures but not its own cancellations", () => {
    const { end } = platform(), queue = make(), { problems } = queue;
    queue.add([word("One")]); queue.stop(); expect(problems).toEqual([]);
    queue.add([word("Two")]); end("synthesis-failed"); expect(problems).toEqual(["failed"]);
    vi.stubGlobal("window", {}); queue.add([word("Three")]); expect(problems).toEqual(["failed", "unavailable"]);
  });
  it("goes on when a browser never reports the end of an utterance", () => {
    const { heard, synthesis } = platform(), queue = make();
    queue.add([word("One")]); queue.add([word("Two")]);
    synthesis.speaking = false;
    synthesis.speak = utterance => { heard.push(utterance.text); };
    vi.advanceTimersByTime(1000); expect(heard).toEqual(["One", "Two"]);
  });
  it("knows when no installed voice speaks the language", () => {
    const { synthesis } = platform();
    expect(missingVoice("es-ES")).toBe(false);
    synthesis.voices = [{ lang: "en_US" }]; expect(missingVoice("es-ES")).toBe(true); expect(missingVoice("en-GB")).toBe(false);
  });
});
