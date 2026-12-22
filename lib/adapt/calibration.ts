/**
 * Every fitted number used by personal recognition. Fitted by evaluation/adapt/fit.py on
 * development signers only, then frozen before the held-out signers were scored.
 * Changing one invalidates the results in docs/adapt/EVALUATION.md.
 */
export type Logistic = { bias: number; weights: number[] };

export const CALIBRATION = {
  /** P(best personal sign is right) from [similarity, lead over the closest other word or personal sign]. */
  personalEmbedding: { bias: -1.0557, weights: [3.5999, 6.1949] } as Logistic,
  /** The same without general prototypes to compare with: [-distance, lead over next sign]. */
  personalLandmarks: { bias: 2.0261, weights: [5.7641, 6.0393] } as Logistic,
  /** P(V3.1's top word is right) from [logit(top probability), unknown probability, prototype similarity]. */
  general: { bias: -2.134, weights: [0.6567, -10.122, 1.402] } as Logistic,
} as const;

/**
 * Chosen by evaluation/adapt/sweep.ts. Results barely change between 0.6 and 0.9 for `suggest`;
 * 0.9 halves the wrong personal suggestions, and what it no longer suggests is still offered.
 */
export const ARBITRATION = {
  /** Confidence needed to suggest one personal sign when the general model has no answer. */
  suggest: 0.9,
  /** Confidence needed to offer a personal sign as one of the choices. */
  offer: 0.3,
  /** How far personal confidence must exceed general confidence to replace an accepted word. */
  override: 0.1,
} as const;

/** Distances for checks between recordings, from the same development clips. */
export const PAIR_LIMITS = {
  /** Half the smallest distance between two real performances (0.066, mean DTW cost per step). */
  duplicateDistance: 0.033,
  /** Similarity to the sign's other examples below which a take looks like a different sign (about 4 % of genuine takes). */
  inconsistentSimilarity: 0.5,
  inconsistentDistance: 1,
} as const;

export function probability({ bias, weights }: Logistic, features: number[]) {
  const z = features.reduce((sum, value, i) => sum + value * weights[i], bias);
  return 1 / (1 + Math.exp(-z));
}

export const logit = (p: number) => { const q = Math.min(1 - 1e-4, Math.max(1e-4, p)); return Math.log(q / (1 - q)); };

/** Teaching advice, chosen by evaluation/adapt/research/teaching.py and wrong_label.py. */
export const GUIDANCE = {
  minTakes: 2, maxTakes: 5,
  /** Average similarity of each take to the others below which one more take is worth recording. */
  minAgreement: 0.6,
  /** Average lead over the closest other sign or word below which the sign counts as easily confused. */
  minLead: 0,
  /** A take this much closer to another taught sign is questioned: finds 98 % of planted wrong labels, questions 1 to 2 % of genuine takes. */
  otherSignLead: 0.1,
  /** Two takes this similar add almost nothing to each other. */
  nearCopy: 0.85,
} as const;
