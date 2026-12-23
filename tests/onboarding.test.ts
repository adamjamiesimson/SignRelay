import { afterEach, describe, expect, it, vi } from "vitest";
import { GUIDE_KEY, GUIDE_START, guideSteps, loadGuide, moveGuide, resumeStep, sameWord, saveGuide, type GuideProgress, type GuideStep } from "../lib/onboarding";
import { LANGUAGE_LIST, type LanguageId } from "../lib/model-adapters";

afterEach(() => vi.unstubAllGlobals());
function storage(values: Record<string, string> = {}) {
  vi.stubGlobal("window", {});
  vi.stubGlobal("localStorage", { getItem: (key: string) => values[key] ?? null, setItem: (key: string, value: string) => { values[key] = value; } });
  return values;
}
const at = (step: GuideStep, withoutCamera = false): GuideProgress => ({ ...GUIDE_START, step, withoutCamera });

describe("introduction steps", () => {
  it("can always be finished, and walked back, in every language with and without a camera", () => {
    for (const { id } of LANGUAGE_LIST) for (const withoutCamera of [false, true]) {
      let progress = at("intro", withoutCamera), count = 0;
      const visited: GuideStep[] = [];
      for (;;) {
        visited.push(progress.step);
        const next = moveGuide(progress, id, 1);
        if (next === "finished") break;
        progress = { ...progress, step: next };
        expect(++count).toBeLessThan(15);
      }
      expect(visited).toEqual(guideSteps(id, withoutCamera));
      for (const step of [...visited].reverse().slice(1)) {
        const back = moveGuide(progress, id, -1);
        expect(back).toBe(step);
        progress = { ...progress, step };
      }
      expect(moveGuide(progress, id, -1)).toBe("intro");
    }
  });
  it("needs no camera, and shows no camera-only step, without one", () => {
    expect(guideSteps("asl", true)).not.toContain("position");
    expect(guideSteps("asl", true)).not.toContain("hands");
    expect(guideSteps("asl", true)).toContain("practice");
  });
  it("teaches first where there is no shared model, and explains clips where there is one per capture", () => {
    expect(guideSteps("auslan" as LanguageId, false)).not.toContain("practice");
    expect(guideSteps("rsl", false)).toEqual(["intro", "purpose", "language", "clip"]);
    expect(guideSteps("bdsl", false).at(-1)).toBe("clip");
  });
});

describe("introduction progress", () => {
  it("is due once, resumes where it stopped and stays finished", () => {
    storage();
    expect(loadGuide()).toBe("due");
    saveGuide({ status: "started", progress: { step: "voice", purpose: "speak", withoutCamera: true } });
    expect(loadGuide()).toEqual({ status: "started", progress: { step: "voice", purpose: "speak", withoutCamera: true } });
    saveGuide({ status: "completed" });
    expect(loadGuide()).toEqual({ status: "completed" });
  });
  it("asks for the camera again instead of starting it after a reload", () => {
    expect(resumeStep(at("hands"), "asl")).toBe("camera");
    expect(resumeStep(at("practice"), "asl")).toBe("camera");
    expect(resumeStep(at("practice", true), "asl")).toBe("practice");
    expect(resumeStep(at("transcript"), "asl")).toBe("transcript");
  });
  it("returns to the language step when the saved step does not exist for the language", () => {
    expect(resumeStep(at("practice"), "rsl")).toBe("language");
  });
  it("starts again from unreadable records and never forces itself without storage", () => {
    for (const value of ["{", "null", "[]", JSON.stringify({ status: "started", step: "elsewhere" })]) {
      storage({ [GUIDE_KEY]: value });
      expect(loadGuide()).toBe("due");
    }
    vi.stubGlobal("localStorage", { getItem() { throw new Error("denied"); }, setItem() { throw new Error("denied"); } });
    expect(loadGuide()).toBeNull();
    expect(saveGuide({ status: "completed" })).toBe(false);
  });
});

it("compares practice words by meaning, not by case or punctuation", () => {
  expect(sameWord("Thank You", "THANK-YOU")).toBe(true);
  expect(sameWord("Yes", "Yesterday")).toBe(false);
});
