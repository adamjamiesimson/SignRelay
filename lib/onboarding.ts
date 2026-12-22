import type { LanguageId } from "./model-adapters";
import { MODEL_ADAPTERS } from "./model-adapters";

/** The first-run introduction. It happens inside the real translator: each step
 * uncovers a part of the product and asks the person to use it. */
export type GuideStep = "intro" | "purpose" | "language" | "camera" | "position" | "hands" | "practice"
  | "transcript" | "voice" | "signs" | "clip";
export type Purpose = "read" | "speak" | "teach";

export const GUIDE_KEY = "signrelay.introduction.v1";

export type GuideProgress = { step: GuideStep; purpose: Purpose | null; withoutCamera: boolean };
export const GUIDE_START: GuideProgress = { step: "intro", purpose: null, withoutCamera: false };

/** Steps that make sense only with a running camera. */
const LIVE: readonly GuideStep[] = ["position", "hands"];
const isClip = (language: LanguageId) => language === "rsl" || language === "bdsl";

/** A sign to try first, from each installed vocabulary. Only the ASL signs come
 * with a drawn demonstration; elsewhere people sign the word their own way. */
export const PRACTICE: Partial<Record<LanguageId, readonly string[]>> = {
  asl: ["Yes", "No", "Hello"], bsl: ["Hello", "Book", "Water"], isl: ["Hello", "Book", "Good"],
  lse: ["Comer", "Dormir"], psl: ["Book", "Good", "Help"],
};

export function guideSteps(language: LanguageId, withoutCamera: boolean): GuideStep[] {
  const opening: GuideStep[] = ["intro", "purpose", "language"];
  // Russian and Bangla capture one clip at a time in their own workspace.
  if (isClip(language)) return [...opening, "clip"];
  const automatic = MODEL_ADAPTERS[language].status === "experimental";
  const steps: GuideStep[] = automatic
    ? [...opening, "camera", "position", "hands", "practice", "transcript", "voice", "signs"]
    // Without a shared model the first word can only be one the person teaches.
    : [...opening, "camera", "position", "hands", "signs", "transcript", "voice"];
  return withoutCamera ? steps.filter(step => !LIVE.includes(step)) : steps;
}

export function moveGuide(progress: GuideProgress, language: LanguageId, by: 1 | -1): GuideStep | "finished" {
  const steps = guideSteps(language, progress.withoutCamera);
  const index = steps.indexOf(progress.step);
  if (index < 0) return "camera";
  if (by === 1 && index === steps.length - 1) return "finished";
  return steps[Math.max(0, index + by)];
}

/** Where to continue after a reload. A camera never restarts by itself, so a
 * step that was using it goes back to the step that asks for it. */
export function resumeStep(progress: GuideProgress, language: LanguageId): GuideStep {
  const steps = guideSteps(language, progress.withoutCamera);
  if (!steps.includes(progress.step)) return "language";
  return !progress.withoutCamera && (LIVE.includes(progress.step) || progress.step === "practice") ? "camera" : progress.step;
}

const STEPS: readonly GuideStep[] = ["intro", "purpose", "language", "camera", "position", "hands", "practice", "transcript", "voice", "signs", "clip"];
export type GuideRecord = { status: "completed" } | { status: "started"; progress: GuideProgress };

/** `null` means storage cannot be used: progress could not be remembered, so the
 * introduction is offered rather than forced on every visit. */
export function loadGuide(): GuideRecord | "due" | null {
  if (typeof window === "undefined") return null;
  let stored: string | null;
  try { stored = localStorage.getItem(GUIDE_KEY); } catch { return null; }
  try {
    const value = JSON.parse(stored ?? "null");
    if (value?.status === "completed") return { status: "completed" };
    if (value?.status === "started" && STEPS.includes(value.step)) return { status: "started", progress: {
      step: value.step, withoutCamera: value.withoutCamera === true,
      purpose: value.purpose === "read" || value.purpose === "speak" || value.purpose === "teach" ? value.purpose : null,
    } };
  } catch { /* Unreadable progress starts again. */ }
  return "due";
}

export function saveGuide(record: GuideRecord) {
  const value = record.status === "completed" ? { status: "completed", at: Date.now() } : { status: "started", at: Date.now(), ...record.progress };
  try { localStorage.setItem(GUIDE_KEY, JSON.stringify(value)); return true; } catch { return false; }
}

const plain = (word: string) => word.toLocaleLowerCase("en").replace(/[^\p{L}\p{N}]+/gu, " ").trim();
export const sameWord = (a: string, b: string) => plain(a) === plain(b);
