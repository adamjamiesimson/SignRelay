import type { Space } from "./space";

/**
 * Every number that was fitted for one model: the space signs are compared in, how evidence
 * becomes a chance of being right, and the limits for suggesting, asking and advising.
 * A new model gets its own Tuning (docs/adapt/V4-HANDOFF.md). The engine has no other constants of this kind.
 */
export type Logistic = { bias: number; weights: number[] };

/** What is known about one candidate sign for one recording. Similarities are measured in the tuning's space. */
export type Evidence = {
  similarity: number;
  /** Lead over the user's closest other sign, at most MAX_LEAD. */
  leadOverSigns: number;
  /** Lead over the closest general word that is not the same word. */
  leadOverWords: number;
  /** 1 when the general model's best word is this sign's word. */
  agrees: number;
  /** log(examples of the sign), log(signs taught). */
  logExamples: number; logSigns: number;
  /** Mean similarity of the recording to the ten closest general words and to the user's next ten signs. */
  wordCrowd: number; signCrowd: number;
  /** Mean similarity of the sign to the ten signs or words closest to it. */
  signDensity: number;
  /** The general model's own numbers: log-odds of its best word, its chance of "unknown", its prototype similarity. */
  top: number; pUnknown: number; proto: number;
};
export type EvidenceName = keyof Evidence;
/** One factor, or two multiplied: "logSigns*similarity". */
export type Feature = EvidenceName | `${EvidenceName}*${EvidenceName}`;

export type Tuning = {
  /** The EmbeddingProvider.model it was fitted for. */
  model: string;
  /** The model whose general words it was fitted with, when that is another one (`splitProvider`). */
  words?: string;
  /** Names this set of numbers in reports. */
  version: string;
  space: Space;
  /** How much a general word counts as an extra example of the same personal sign, from not at all below `from` to fully at `to`. */
  wordAsExample: { weight: number; from: number; to: number } | null;
  /** Your sign, the general word, or neither: log-odds of the first two against "neither". */
  joint: { features: Feature[]; own: Logistic; other: Logistic };
  /** P(best personal sign is right) where the model's words mean nothing (other languages). */
  personalOnly: Logistic & { features: Feature[] };
  /** P(the model's top word is right) from [top, pUnknown, proto], before anything was taught. */
  general: Logistic;
  limits: Limits;
  /** Limits for languages without general words, where nothing else vouches for a match. `limits` when missing. */
  limitsAlone?: Limits;
  /** Offer both of two signs with one movement (Advice.sameMovement) instead of choosing. On unless false. */
  twins?: boolean;
  advice: Advice;
};
/** The limits for a recording: with general words of the same language, or without. */
export const limitsFor = (tuning: Pick<Tuning, "limits" | "limitsAlone">, words: boolean): Limits => words ? tuning.limits : tuning.limitsAlone ?? tuning.limits;
export type Limits = {
  /** Confidence needed to suggest one of the user's signs. */
  suggest: number;
  /** Confidence needed to keep a word the general model accepts, once the user has personal signs. Below it, Adapt asks or stays silent. */
  general: number;
  /** Combined confidence of the plausible answers needed to ask the user. */
  ask: number;
  /** Confidence an answer needs to be listed as an option. */
  option: number;
};
export type Advice = {
  minTakes: number; maxTakes: number;
  /** Average similarity of each take to the others below which one more take is worth recording. */
  minAgreement: number;
  /** Average lead over the closest other sign or word below which the sign counts as easily confused. */
  minLead: number;
  /** A take this much closer to another taught sign is questioned. */
  otherSignLead: number;
  /** Two takes this similar add almost nothing to each other. */
  nearCopy: number;
  /** Similarity to the sign's other examples below which a take shares almost nothing with them. */
  inconsistentSimilarity: number;
  /** A first take this similar to another taught sign is probably that sign. */
  sameSignSimilarity: number;
  /** Two taught signs this similar are the same movement as far as the model can see: more examples do not separate them. */
  sameMovement: number;
  /** Self-test lead below which a sign is likely to be missed later. */
  weakLead: number;
  /** A saved example of another sign that loses this much lead is worth a warning. */
  harmfulChange: number;
};

export function probability({ bias, weights }: Logistic, features: number[]) {
  const z = features.reduce((sum, value, i) => sum + value * weights[i], bias);
  return 1 / (1 + Math.exp(-z));
}
export const logit = (p: number) => { const q = Math.min(1 - 1e-4, Math.max(1e-4, p)); return Math.log(q / (1 - q)); };
export const featureValues = (features: Feature[], evidence: Evidence) => features.map(feature => feature.split("*").reduce((value, name) => value * evidence[name as EvidenceName], 1));

/** Chances that the personal sign is right, that the general word is right, and (the rest) that neither is. */
export function jointConfidence({ joint }: Pick<Tuning, "joint">, evidence: Evidence): { own: number; other: number } {
  const values = featureValues(joint.features, evidence);
  const [own, other] = [joint.own, joint.other].map(({ bias, weights }) => Math.exp(Math.min(30, values.reduce((sum, value, i) => sum + value * weights[i], bias))));
  return { own: own / (1 + own + other), other: evidence.agrees ? 0 : other / (1 + own + other) };
}
