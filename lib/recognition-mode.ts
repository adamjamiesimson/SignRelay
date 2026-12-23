import type { LanguageId } from "./model-adapters";
import { ADAPT_ENABLED } from "./adapt/flag";
import type { WorkerInput } from "./vision-types";

/**
 * How signs are recognised. One choice, so two experiments can never answer the same sign.
 * Everything except "standard" exists only in builds with experiments (scripts/experiments.mjs).
 */
export type RecognitionMode = "standard" | "improved" | "continuous" | "personal";
export const EXPERIMENTS_ENABLED = process.env.NEXT_PUBLIC_SIGNRELAY_EXPERIMENTS === "1";
export const RECOGNITION_KEY = "signrelay.recognition.v1";
/** Personal signs per language during the trial. With more, unknown signs are mistaken for yours more often. */
export const TRIAL_SIGN_LIMIT = 25;

export const RECOGNITION_MODES: { id: RecognitionMode; name: string; note: string; aslOnly?: boolean }[] = [
  { id: "standard", name: "Standard", note: "What the public site uses." },
  { id: "improved", name: "Improved recognition", aslOnly: true,
    note: "Finds more signs, above all when the camera stutters. It also suggests a wrong word a little more often." },
  { id: "continuous", name: "Signing without pauses", aslOnly: true,
    note: "Suggests several words from one flowing movement. Many are wrong, so check each one." },
  ...(ADAPT_ENABLED ? [{ id: "personal" as const, name: "Learn my signs",
    note: `Teach up to ${TRIAL_SIGN_LIMIT} signs your way and correct mistakes. Signs you did not teach can still be mistaken for yours.` }] : []),
];

const known = (value: unknown): value is RecognitionMode => RECOGNITION_MODES.some(mode => mode.id === value);

export function loadRecognitionMode(): RecognitionMode {
  if (!EXPERIMENTS_ENABLED || typeof window === "undefined") return "standard";
  try { const value = localStorage.getItem(RECOGNITION_KEY); return known(value) ? value : "standard"; } catch { return "standard"; }
}
export function saveRecognitionMode(mode: RecognitionMode) {
  try { if (mode === "standard") localStorage.removeItem(RECOGNITION_KEY); else localStorage.setItem(RECOGNITION_KEY, mode); } catch { /* Lasts for this visit. */ }
}

/** The choice that applies to this language: the V3.1 experiments exist for ASL only. */
export function modeFor(mode: RecognitionMode, language: LanguageId): RecognitionMode {
  return language !== "asl" && RECOGNITION_MODES.find(item => item.id === mode)?.aslOnly ? "standard" : mode;
}

/** What the recognition worker is told. Standard sends nothing, so the committed defaults apply. */
export function engineOptions(mode: RecognitionMode): Partial<Pick<Extract<WorkerInput, { type: "templates" }>, "aslTuning" | "aslContinuous">> {
  return mode === "improved" ? { aslTuning: "improved" } : mode === "continuous" ? { aslTuning: "improved", aslContinuous: true } : {};
}
