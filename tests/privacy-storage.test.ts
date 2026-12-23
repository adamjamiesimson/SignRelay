import { afterEach, describe, expect, it, vi } from "vitest";
import { clearLocalSignRelayData, DEFAULT_SETTINGS, loadDraft, loadHistory, loadSettings, saveDraft, saveSession, saveSettings } from "../lib/browser-storage";
import { CONSENT_KEY, CONSENT_MAX_AGE, readConsent, startAnalytics } from "../lib/analytics-consent";
import { createCustomVocabularyEntry } from "../lib/model-adapters";
import { validCalibrationTemplate } from "../lib/calibration-storage";

afterEach(() => vi.unstubAllGlobals());
function storage(values: Record<string, string> = {}) {
  vi.stubGlobal("window", {});
  vi.stubGlobal("localStorage", { getItem: (key: string) => values[key] ?? null, setItem: vi.fn() });
}
describe("untrusted and unavailable browser storage", () => {
  it("validates settings instead of trusting stored object properties", () => {
    storage({ "signrelay.settings.v1": JSON.stringify({ autoSpeak: "true", volume: 50, rate: -1, showOverlay: null }) });
    expect(loadSettings()).toEqual({ autoSpeak: false, volume: 1, rate: 0.5, showOverlay: true });
  });
  it("rejects malformed history and invalid entries", () => {
    storage({ "signrelay.history.v1": JSON.stringify([null, {}, { entries: [{ text: {} }] }]) });
    expect(loadHistory()).toEqual([]);
  });
  it("rejects a session whose time is not a date, which the history could not show", () => {
    const session = (createdAt: number) => ({ id: "1", language: "asl", createdAt, entries: [] });
    storage({ "signrelay.history.v1": JSON.stringify([session(9e15), session(-9e15), session(1)]) });
    expect(loadHistory().map(s => s.createdAt)).toEqual([1]);
  });
  it("handles browser storage denial without crashing", () => {
    vi.stubGlobal("window", {});
    vi.stubGlobal("localStorage", { getItem() { throw new Error("denied"); }, setItem() { throw new Error("denied"); } });
    expect(loadSettings()).toEqual(DEFAULT_SETTINGS);
    expect(() => saveSettings(DEFAULT_SETTINGS)).not.toThrow();
    expect(saveSession({ id: "1", language: "asl", createdAt: 1, entries: [{ id: "1", text: "Hello", gloss: "HELLO", timestamp: 1, confidence: 0.9 }] })).toBe(false);
  });
  it("preserves existing history if reading storage fails while writing is possible", () => {
    const setItem = vi.fn();
    vi.stubGlobal("window", {});
    vi.stubGlobal("localStorage", { getItem() { throw new Error("unreadable"); }, setItem });
    expect(saveSession({ id: "1", language: "asl", createdAt: 1, entries: [{ id: "1", text: "Hello", gloss: "HELLO", timestamp: 1, confidence: 0.9 }] })).toBe(false);
    expect(setItem).not.toHaveBeenCalled();
  });
  it("attempts every local-data removal and reports partial failures", () => {
    const removeItem = vi.fn((key: string) => {
      if (key === "signrelay.settings.v1") throw new Error("denied");
    });
    vi.stubGlobal("localStorage", { removeItem });
    expect(clearLocalSignRelayData()).toBe(false);
    expect(removeItem.mock.calls).toEqual([["signrelay.settings.v1"], ["signrelay.history.v1"], ["signrelay.transcript.v1"], ["signrelay.language.v1"],
      ["signrelay.introduction.v1"], ["signrelay.theme.v1"], ["signrelay.recognition.v1"], ["signrelay.onboarding.v1"]]);
    removeItem.mockImplementation(() => {});
    expect(clearLocalSignRelayData()).toBe(true);
  });
  it("rejects oversized labels and invalid landmark sequences", () => {
    expect(createCustomVocabularyEntry("a".repeat(49))).toBeNull();
    expect(createCustomVocabularyEntry("<>")).toBeNull();
    const t = { id: "a", gloss: "HELLO", text: "Hello", createdAt: 1, frames: Array.from({ length: 24 }, () => Array(240).fill(0)) };
    expect(validCalibrationTemplate(t)).toBe(true);
    t.frames[0][0] = Infinity;
    expect(validCalibrationTemplate(t)).toBe(false);
  });
  it("accepts the expanded language IDs but rejects invented ones", () => {
    const frames = Array.from({ length: 24 }, () => Array(240).fill(0));
    expect(validCalibrationTemplate({ id: "uae", language: "uaesl", gloss: "HELP", text: "Help", createdAt: 1, frames })).toBe(true);
    expect(validCalibrationTemplate({ id: "bad", language: "made-up", gloss: "HELP", text: "Help", createdAt: 1, frames })).toBe(false);
  });
});
describe("the transcript on screen", () => {
  const word = (text: string) => ({ id: text, text, gloss: text.toUpperCase(), confidence: 0.9, timestamp: 1 });
  it("comes back after a reload, without words left empty by an open edit", () => {
    const values: Record<string, string> = {};
    vi.stubGlobal("window", {});
    vi.stubGlobal("localStorage", { getItem: (key: string) => values[key] ?? null, setItem: (key: string, value: string) => { values[key] = value; }, removeItem: (key: string) => { delete values[key]; } });
    const draft = { id: "1", language: "bsl" as const, createdAt: 1, entries: [word("Book"), word("Good")] };
    expect(saveDraft(draft)).toBe(true); expect(loadDraft()).toEqual(draft);
    saveDraft({ ...draft, entries: [word("Book"), { ...word("Good"), text: " " }] }); expect(loadDraft()?.entries.map(e => e.text)).toEqual(["Book"]);
    saveDraft({ ...draft, entries: [] }); expect(values).toEqual({}); expect(loadDraft()).toBeNull();
  });
  it("ignores damaged or unavailable storage", () => {
    for (const value of ["{", "[]", JSON.stringify({ id: "1", language: "asl", createdAt: 1, entries: [{ text: {} }] })]) {
      storage({ "signrelay.transcript.v1": value }); expect(loadDraft()).toBeNull();
    }
    vi.stubGlobal("localStorage", { getItem() { throw new Error("denied"); }, setItem() { throw new Error("denied"); } });
    expect(loadDraft()).toBeNull(); expect(saveDraft({ id: "1", language: "asl", createdAt: 1, entries: [word("Hello")] })).toBe(false);
  });
});
describe("privacy defaults", () => {
  it("rejects absent, malformed, future and expired consent", () => {
    for (const value of ["null", "{", JSON.stringify({ choice: "accepted", savedAt: Date.now() + 60000 }), JSON.stringify({ choice: "accepted", savedAt: Date.now() - CONSENT_MAX_AGE - 1 })]) {
      storage({ [CONSENT_KEY]: value }); expect(readConsent()).toBeNull();
    }
  });
  it("retains a valid rejection and never starts analytics without an ID", () => {
    storage({ [CONSENT_KEY]: JSON.stringify({ choice: "rejected", savedAt: Date.now() }) });
    expect(readConsent()).toBe("rejected");
    // No document or navigator is provided: no script or network work should run.
    expect(() => startAnalytics()).not.toThrow();
  });
});
