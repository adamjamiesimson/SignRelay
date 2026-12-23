import type { Decision } from "../arbitration";
import { labelKey } from "../types";
import type { Consent } from "./consent";
import { consentValid } from "./consent";
import type { PromptKind, Round, TrialPlan } from "./plan";

/**
 * What the trial measures, kept in this browser only. It holds no names of signs, no coordinates,
 * no video and no time of day: taught signs are "sign 1", "sign 2" and so on.
 */
export type Outcome = "right" | "wrong" | "offered" | "offered-wrong" | "nothing";
export type Result = { prompt: string; round: Round; kind: PromptKind; item: number; outcome: Outcome; fromPersonal: boolean; /** Milliseconds from the end of the sign to the answer. */ ms: number; /** Times the participant asked to do it over. */ repeats: number };
export type Teaching = { item: number; takes: number };
export type Corrections = { made: number; learned: number };
export const FEEDBACK_QUESTIONS = [
  { id: "teach", text: "Teaching a sign was easy." },
  { id: "advice", text: "SignRelay told me clearly when a recording was good enough." },
  { id: "trust", text: "I could tell when SignRelay wasn’t sure." },
  { id: "control", text: "I felt in control of what SignRelay learned." },
  { id: "use", text: "I would use personal signs again." },
] as const;
export type FeedbackId = typeof FEEDBACK_QUESTIONS[number]["id"];
export type Feedback = { /** 1 (disagree) to 5 (agree). Every question can be skipped. */ scores: Partial<Record<FeedbackId, number>>; comment: string; shareComment: boolean };
export const STEPS = ["information", "consent", "before", "teach", "after", "correct", "again", "feedback", "finish"] as const;
export type Step = typeof STEPS[number];
export type TrialRecord = { version: 1; step: Step; consent: Consent | null; plan: TrialPlan | null; /** The global models that answered. More than one means the results are mixed. */ models: string[]; results: Result[]; teaching: Teaching[]; corrections: Corrections; feedback: Feedback | null };

export const emptyRecord = (): TrialRecord => ({ version: 1, step: "information", consent: null, plan: null, models: [], results: [], teaching: [], corrections: { made: 0, learned: 0 }, feedback: null });

/** Scores an answer against what was asked. For a sign of the participant's own choice, only they can say. */
export function outcomeOf(decision: Decision, target: { signId?: string; label?: string }): Outcome {
  if (decision.outcome === "none") return "nothing";
  const matches = (choice: Decision["choice"]) => !!choice && (target.signId !== undefined ? choice.signId === target.signId || choice.source === "general" && !!target.label && labelKey(choice.label) === labelKey(target.label) : !!target.label && labelKey(choice.label) === labelKey(target.label));
  if (decision.outcome === "suggest") return matches(decision.choice) ? "right" : "wrong";
  return [decision.choice, ...decision.alternatives].some(matches) ? "offered" : "offered-wrong";
}

const KEY = "signrelay-adapt-trial";
type Box = Pick<Storage, "getItem" | "setItem" | "removeItem">;
/** Reads a trial in progress. A damaged one, or one whose consent no longer counts, starts over and measures nothing until the participant agrees again. */
export function loadRecord(storage: Box): TrialRecord {
  try {
    const value = JSON.parse(storage.getItem(KEY) ?? "null") as TrialRecord | null;
    if (!value || value.version !== 1 || !STEPS.includes(value.step) || !Array.isArray(value.results) || !Array.isArray(value.teaching) || !Array.isArray(value.models)) return emptyRecord();
    return STEPS.indexOf(value.step) > STEPS.indexOf("consent") && !consentValid(value.consent) ? emptyRecord() : value;
  } catch { return emptyRecord(); }
}
/** Nothing is written before the participant has agreed. */
export function saveRecord(storage: Box, record: TrialRecord) { if (consentValid(record.consent)) storage.setItem(KEY, JSON.stringify(record)); }
export const deleteRecord = (storage: Box) => storage.removeItem(KEY);
export const hasRecord = (storage: Box) => storage.getItem(KEY) !== null;
