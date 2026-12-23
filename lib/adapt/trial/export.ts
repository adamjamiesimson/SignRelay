import { ADAPT_VERSION } from "../types";
import { TRIAL_APPROVED } from "./consent";
import type { PromptKind, Round } from "./plan";
import { FEEDBACK_QUESTIONS, type Outcome, type TrialRecord } from "./record";

/**
 * The results file. It holds totals only and is never sent anywhere: the participant sees all of it,
 * decides whether to save it, and hands it over themselves.
 *
 * It is de-identified, not anonymous: it describes one person, and whoever collects it knows
 * who gave it to them. So it has no names, sign names, coordinates, dates, device details or
 * order of answers, and the reading time is rounded.
 */
export type Totals = { asked: number } & Record<Outcome, number>;
export type TrialExport = {
  format: "signrelay-adapt-trial-totals"; version: 1;
  /** True until the trial is approved. Such a file must not be used as evidence. */
  rehearsal: boolean;
  /** The versions that were tested. */
  models: string[]; adapt: string;
  signsTaught: number; recordings: number;
  results: Partial<Record<Round, Partial<Record<PromptKind, Totals>>>>;
  repeats: number;
  /** Typical wait for an answer, to the nearest 50 ms. */
  medianMs: number | null;
  corrections: { made: number; learned: number };
  feedback?: Record<string, number>;
  /** Only when the participant ticked the box beside it. */
  comment?: string;
};

export function createExport(record: TrialRecord): TrialExport {
  const results: TrialExport["results"] = {};
  for (const { round, kind, outcome } of record.results) {
    const totals = (results[round] ??= {})[kind] ??= { asked: 0, right: 0, wrong: 0, offered: 0, "offered-wrong": 0, nothing: 0 };
    totals.asked++; totals[outcome]++;
  }
  const times = record.results.map(result => result.ms).filter(ms => Number.isFinite(ms) && ms >= 0).sort((a, b) => a - b), scores = record.feedback?.scores ?? {}, comment = record.feedback?.shareComment ? record.feedback.comment.trim() : "";
  // Built field by field, so that something added to the record later is not exported by accident.
  return { format: "signrelay-adapt-trial-totals", version: 1, rehearsal: !TRIAL_APPROVED, models: [...record.models], adapt: ADAPT_VERSION,
    signsTaught: new Set(record.teaching.map(item => item.item)).size, recordings: record.teaching.reduce((sum, item) => sum + item.takes, 0), results,
    repeats: record.results.reduce((sum, item) => sum + item.repeats, 0), medianMs: times.length ? Math.round(times[times.length >> 1] / 50) * 50 : null,
    corrections: { made: record.corrections.made, learned: record.corrections.learned },
    ...(Object.keys(scores).length ? { feedback: Object.fromEntries(FEEDBACK_QUESTIONS.flatMap(({ id }) => scores[id] ? [[id, scores[id]!]] : [])) } : {}), ...(comment ? { comment } : {}) };
}
