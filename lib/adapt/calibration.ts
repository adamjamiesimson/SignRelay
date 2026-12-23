import type { Logistic } from "./tuning";

/**
 * Limits for comparing landmarks directly, used for signs without an embedding and for exact
 * duplicates. They depend on no model. Everything that does is in a Tuning (tuning.ts).
 * Fitted by evaluation/adapt/fit.py on development signers.
 */
/** P(best personal sign is right) from [-distance, lead over next sign]. */
export const LANDMARK_CONFIDENCE: Logistic = { bias: 2.0261, weights: [5.7641, 6.0393] };
export const LANDMARK_LIMITS = {
  /** Half the smallest distance between two real performances (0.066, mean DTW cost per step). */
  duplicate: 0.033,
  inconsistent: 1,
  /** A first take this close to another taught sign is probably that sign. */
  sameSign: 0.3,
} as const;
/** How decisions are made when no model is available. Landmark confidences are cautious, so the same bars work. */
export const LANDMARK_DECISION = { suggest: 0.82, general: 0.6, ask: 0.62, option: 0.15 } as const;
