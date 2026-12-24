import type { QualityReport } from "./quality";
import type { AdaptSession, Observation } from "./session";
import type { AdaptStore } from "./store";
import type { PersonalSign } from "./types";

export type CorrectionResult = { learned: PersonalSign } | { report: QualityReport };

/** Match by what the user sees: a gesture called "Water" stays separate from the sign. */
export const signNamed = (store: AdaptStore, session: AdaptSession, word: string) =>
  store.signs({ language: session.language }).find(sign => sign.text.toLocaleLowerCase() === word.trim().toLocaleLowerCase());

/**
 * Learn the movement of a corrected result under the right word. Only call this when the person asked for it.
 * A recording with quality problems is not learned; its report says why, and `accepted` learns it after a warning.
 */
export async function learnCorrection(store: AdaptStore, session: AdaptSession, observation: Observation, word: string,
  accepted: QualityReport | null = null): Promise<CorrectionResult> {
  const existing = signNamed(store, session, word);
  if (!accepted) {
    const { report } = await session.assess(observation.clip, { signId: existing?.id, label: word, kind: existing?.kind ?? "established",
      movement: existing?.movement ?? "auto", takes: [] });
    if (report.issues.length) return { report };
  }
  const { sign } = await store.learn(existing ? { signId: existing.id } : { language: session.language, label: word, kind: "established" },
    [{ clip: observation.packed, embedding: observation.embedding, warnings: accepted?.issues.map(issue => issue.code) }],
    "correction", observation.recognition.decision.choice?.text ?? null);
  return { learned: sign };
}
