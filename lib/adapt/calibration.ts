/**
 * Every fitted number used by personal recognition. Fitted by evaluation/adapt/fit_decision.py (landmark and stand-alone parts: fit.py) on
 * development signers only, then frozen before the held-out signers were scored.
 * Changing one invalidates the results in docs/adapt/EVALUATION-3.1.md.
 */
export type Logistic = { bias: number; weights: number[] };

export const CALIBRATION = {
  /**
   * Your sign, the general word, or neither: log-odds of the first two against "neither", from [similarity, lead over your
   * other signs, lead over other words, V3.1 names the same word, logit(V3.1's top probability), its unknown probability,
   * its prototype similarity, that logit when both name the same word, log(examples)]. Similarities are in the personal space.
   */
  joint: {
    own: { bias: -0.7595, weights: [5.3588, 6.7713, 4.4406, -0.8199, 0.1336, -2.4250, -2.6444, 0.3025, -0.7078] } as Logistic,
    other: { bias: -3.6706, weights: [12.8248, 0.4082, -12.4583, -6.2040, 0.3006, -3.2702, -8.4226, -0.3946, -0.0123] } as Logistic,
  },
  /** P(best personal sign is right) where V3.1's words mean nothing (other languages): [similarity, both leads, log(examples)]. */
  personalOnly: { bias: -2.2513, weights: [3.4923, 6.5591, 5.1033, -0.6090] } as Logistic,
  /** The same without general prototypes to compare with: [-distance, lead over next sign]. */
  personalLandmarks: { bias: 2.0261, weights: [5.7641, 6.0393] } as Logistic,
  /** P(V3.1's top word is right) from [logit(top probability), unknown probability, prototype similarity]. */
  general: { bias: -2.134, weights: [0.6567, -10.122, 1.402] } as Logistic,
} as const;

/** Chosen by evaluation/adapt/fit_decision.py. */
export const ARBITRATION = {
  /** Confidence needed to suggest one of the user's signs. */
  suggest: 0.82,
  /** Confidence needed to keep a word V3.1 accepts, once the user has personal signs. Below it, Adapt asks or stays silent. */
  general: 0.60,
  /** Combined confidence of the plausible answers needed to ask the user. */
  ask: 0.62,
  /** Confidence an answer needs to be listed as an option. */
  option: 0.15,
} as const;

/** Distances for checks between recordings, from the same development clips. */
export const PAIR_LIMITS = {
  /** Half the smallest distance between two real performances (0.066, mean DTW cost per step). */
  duplicateDistance: 0.033,
  /** Similarity to the sign's other examples below which a take shares almost nothing with them (about 1 to 2 % of genuine takes). */
  inconsistentSimilarity: 0.3,
  inconsistentDistance: 1,
  /**
   * A first take this similar to another taught sign is probably that sign (evaluation/adapt/research/first_take.py, 19 other
   * signs): finds 72 % of mix-ups and questions 3 % of genuine takes. By landmarks alone only 11 % are found, for 1 %.
   */
  sameSignSimilarity: 0.7,
  sameSignDistance: 0.3,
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
  minAgreement: 0.7,
  /** Average lead over the closest other sign or word below which the sign counts as easily confused. */
  minLead: 0,
  /** A take this much closer to another taught sign is questioned: finds 98 % of planted wrong labels, questions 1 to 2 % of genuine takes. */
  otherSignLead: 0.1,
  /** Two takes this similar add almost nothing to each other. */
  nearCopy: 0.85,
} as const;
