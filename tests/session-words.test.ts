import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

// Two browser stores and a lock manager, shared by the "tabs" of a test. A tab is a fresh copy of the module.
const word = (text: string) => ({ id: text, text, gloss: text.toUpperCase(), confidence: 0.9, timestamp: 1 });
const session = (...texts: string[]) => ({ id: "1", language: "bsl" as const, createdAt: 1, entries: texts.map(word) });
const texts = (value: { entries: { text: string }[] } | null) => value?.entries.map(entry => entry.text) ?? null;
type Store = Map<string, string>;
const storage = (values: Store) => ({ getItem: (key: string) => values.get(key) ?? null, setItem: (key: string, value: string) => void values.set(key, value), removeItem: (key: string) => void values.delete(key) });
let device: Store, locks: Set<string>;

async function tab(own: Store = new Map()) {
  const held = new Set<string>();
  const enter = () => {
    vi.stubGlobal("window", {});
    vi.stubGlobal("localStorage", storage(device)); vi.stubGlobal("sessionStorage", storage(own));
    vi.stubGlobal("navigator", { locks: {
      request: (name: string, _options: object, run: (lock: object | null) => unknown) => { const free = !locks.has(name); if (free) { locks.add(name); held.add(name); } return Promise.resolve(run(free ? {} : null)); },
      query: async () => ({ held: [...locks].map(name => ({ name })) }) } });
  };
  enter(); vi.resetModules();
  const words = await import("../lib/session-words");
  return { own, words, close: () => held.forEach(name => locks.delete(name)) };
}
beforeEach(() => { device = new Map(); locks = new Set(); });
afterEach(() => { vi.unstubAllGlobals(); vi.useRealTimers(); });

describe("words that have not been saved", () => {
  it("come back after a reload of the same tab, and are not on the device", async () => {
    const first = await tab();
    expect(first.words.saveWords(session("Book", "Good"), false)).toBe(true);
    expect([...device].join()).not.toMatch(/Book|Good/);
    expect(texts((await tab(first.own)).words.wordsInThisTab())).toEqual(["Book", "Good"]);
    expect((await tab()).words.wordsInThisTab()).toBeNull();
  });
  it("leave out a word that an open edit had emptied, and vanish with the last word", async () => {
    const { words, own } = await tab(), draft = session("Book", "Good");
    words.saveWords({ ...draft, entries: [draft.entries[0], { ...draft.entries[1], text: " " }] }, false);
    expect(texts(words.wordsInThisTab())).toEqual(["Book"]);
    words.saveWords(session(), false);
    expect(own.size).toBe(0);
  });
  it("do not come back in a tab the browser reopens after local data was cleared elsewhere", async () => {
    const closed = await tab();
    closed.words.saveWords(session("Secret"), false); closed.close();
    const other = await tab();
    expect(other.words.clearAllWords()).toBe(true);
    expect(device.size).toBe(0);
    other.words.saveWords(session("New"), false);
    const reopened = await tab(closed.own);
    expect(reopened.words.wordsInThisTab()).toBeNull();
    expect([...closed.own.values()].join()).not.toContain("Secret");
  });
  it("survive damaged or blocked storage without an exception", async () => {
    for (const value of ["{", "[]", JSON.stringify({ savedAt: 1, mark: null, session: { id: "1", language: "asl", createdAt: 1, entries: [{ text: {} }] } })])
      expect((await tab(new Map([["signrelay.transcript.v1", value]]))).words.wordsInThisTab()).toBeNull();
    const blocked = () => { throw new Error("denied"); };
    const { words } = await tab();
    for (const name of ["localStorage", "sessionStorage"]) vi.stubGlobal(name, { getItem: blocked, setItem: blocked, removeItem: blocked });
    expect(words.wordsInThisTab()).toBeNull(); expect(words.saveWords(session("Hello"), true)).toBe(false);
    expect(words.clearAllWords()).toBe(false); expect(words.setPrivateSession(true)).toBe(false);
  });
});

describe("keeping unsaved words after the tab closes, only when asked", () => {
  it("brings them to the next tab once, and never takes them from a tab that is open", async () => {
    const first = await tab(); await first.words.claimTab();
    first.words.saveWords(session("Kept"), true);
    const second = await tab();
    expect(await second.words.recoverWords()).toBeNull(); // still open
    first.close();
    expect(texts(await second.words.recoverWords())).toEqual(["Kept"]);
    second.words.saveWords(session("Kept", "More"), true);
    expect(await (await tab()).words.recoverWords()).toBeNull();
  });
  it("gives a duplicated tab its own name, so the two do not overwrite each other", async () => {
    const first = await tab(); await first.words.claimTab(); first.words.saveWords(session("One"), true);
    const copy = await tab(new Map(first.own));
    expect(await copy.words.claimTab()).not.toBe(await first.words.claimTab());
  });
  it("forgets them when the setting goes off, when the session ends and after 30 days", async () => {
    const first = await tab(); await first.words.claimTab();
    first.words.saveWords(session("Kept"), true); first.words.forgetKeptWords();
    expect([...device.values()].join()).not.toContain("Kept");
    first.words.saveWords(session("Again"), true); first.words.forgetWords();
    expect([...device.values()].join()).not.toContain("Again");
    first.words.saveWords(session("Old"), true); first.close();
    vi.useFakeTimers(); vi.setSystemTime(Date.now() + 31 * 86400000);
    expect(await (await tab()).words.recoverWords()).toBeNull();
  });
});

describe("words an older version left on the device", () => {
  it("are offered, neither shown nor deleted by themselves", async () => {
    device.set("signrelay.transcript.v1", JSON.stringify(session("Earlier")));
    const { words } = await tab();
    expect(words.wordsInThisTab()).toBeNull(); expect(await words.recoverWords()).toBeNull();
    expect(texts(words.oldWords())).toEqual(["Earlier"]);
    words.saveWords(session("New"), true); words.forgetWords();
    expect(texts(words.oldWords())).toEqual(["Earlier"]);
    words.forgetOldWords(); expect(words.oldWords()).toBeNull();
  });
});
