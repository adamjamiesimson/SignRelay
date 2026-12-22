import { ARBITRATION } from "./calibration";
import { labelKey, SIGN_KIND_LABELS, type PersonalSign, type SignKind } from "./types";

/** What the general recogniser made of the same sign. */
export type GeneralSignal = {
  /** Best word, or null when it had none. */
  label: string | null;
  /** True when the recogniser's own policy accepts the word. */
  accepted: boolean;
  /** Calibrated chance that `label` is right, or null when this recogniser is not calibrated. */
  confidence: number | null;
  alternatives: { label: string; confidence: number | null }[];
};
export type PersonalMatch = {
  sign: PersonalSign;
  /** Calibrated chance that this is the sign that was made. Comparable with GeneralSignal.confidence. */
  confidence: number;
  method: "embedding" | "landmarks";
  /** Raw evidence, for explanations and diagnostics. Not comparable between methods. */
  score: number;
  /** Lead over the closest competitor: another personal sign or, with the embedding, a general word. */
  margin: number;
  examples: number;
};
export type Choice = { source: "general" | "personal" | "both"; label: string; text: string; kind: SignKind | null; signId?: string; confidence: number | null };
export type DecisionReason = "agree" | "general" | "personal" | "personal-over-general" | "conflict" | "close-personal" | "weak-personal" | "no-match" | "off";
export type Decision = {
  /** suggest = one clear answer to confirm; choose = the user picks; none = no reliable answer. */
  outcome: "suggest" | "choose" | "none";
  choice: Choice | null;
  alternatives: Choice[];
  reason: DecisionReason;
  explanation: string;
};
export type Recognition = { decision: Decision; general: GeneralSignal | null; personal: PersonalMatch[] };

export const titleCase = (label: string) => label.toLowerCase().replace(/(^|[\s-])(\p{L})/gu, (_, gap, letter) => gap + letter.toUpperCase());

const fromGeneral = (label: string, confidence: number | null): Choice => ({ source: "general", label, text: titleCase(label), kind: null, confidence });
const fromPersonal = ({ sign, confidence }: PersonalMatch): Choice => ({ source: "personal", label: sign.label, text: sign.text, kind: sign.kind, signId: sign.id, confidence });

/** A user's own gesture is never treated as the vocabulary word it happens to be named after. */
export const sameWord = (sign: PersonalSign, label: string | null) => !!label && sign.kind !== "gesture" && labelKey(sign.label) === labelKey(label);

/**
 * Combine both recognisers. Only calibrated confidences are compared, never raw scores. The
 * rules are ordered, and each one names itself in `reason`, so a decision can be explained:
 *
 * 1. Both name the same word: suggest it.
 * 2. The general model accepts a word and no personal sign comes close: keep the general word.
 * 3. They disagree: personal wins only by a clear calibrated lead, otherwise the user chooses.
 * 4. The general model has no answer: suggest a strong personal match, offer a weak one.
 *
 * `personal` is sorted by confidence. Nothing here is ever final: the user confirms.
 */
export function arbitrate(general: GeneralSignal | null, personal: PersonalMatch[], limits: { suggest: number; offer: number; override: number } = ARBITRATION): Decision {
  const word = general?.accepted ? general.label : null;
  const [best, second] = personal;
  const strong = !!best && best.confidence >= limits.suggest, possible = !!best && best.confidence >= limits.offer;
  const examples = best ? `${best.examples} saved ${best.examples === 1 ? "example" : "examples"}` : "";
  const decide = (outcome: Decision["outcome"], reason: DecisionReason, choice: Choice | null, alternatives: Choice[], explanation: string): Decision =>
    ({ outcome, reason, choice, alternatives, explanation });

  if (best && general?.label && sameWord(best.sign, general.label) && (word || possible)) {
    return decide("suggest", "agree", { ...fromPersonal(best), source: "both", confidence: Math.max(best.confidence, general.confidence ?? 0) },
      [], `The general model and your ${examples} agree.`);
  }
  if (word) {
    const generalChoice = fromGeneral(word, general!.confidence);
    if (!possible) return decide("suggest", "general", generalChoice, [], "Recognised from the general vocabulary.");
    // An uncalibrated recogniser gives no basis for overruling it, so the user decides.
    if (strong && general!.confidence !== null && best.confidence - general!.confidence >= limits.override) {
      return decide("suggest", "personal-over-general", fromPersonal(best), [generalChoice], `Much closer to your ${examples} than to ${titleCase(word)}.`);
    }
    return decide("choose", "conflict", generalChoice, [fromPersonal(best)], `This looks like ${titleCase(word)}, but also like your ${examples} of ${best.sign.text}.`);
  }
  if (strong) {
    if (second && second.confidence >= limits.suggest) {
      return decide("choose", "close-personal", fromPersonal(best), [fromPersonal(second)], `${best.sign.text} and ${second.sign.text} look alike here.`);
    }
    return decide("suggest", "personal", fromPersonal(best), [], `Matches your ${examples}${best.sign.kind === "gesture" ? `. ${SIGN_KIND_LABELS.gesture}, not sign-language vocabulary` : ""}.`);
  }
  if (possible) {
    const others = [second && second.confidence >= limits.offer ? fromPersonal(second) : null,
      general?.label && !personal.some(match => sameWord(match.sign, general.label)) && (general.confidence ?? 0) >= limits.offer ? fromGeneral(general.label, general.confidence) : null];
    return decide("choose", "weak-personal", fromPersonal(best), others.filter(item => item !== null), `A weak match with your ${examples} of ${best.sign.text}.`);
  }
  return decide("none", "no-match", null, [], personal.length ? "No reliable match in the general vocabulary or your signs." : "No reliable match in the general vocabulary.");
}

/** What to show when personal recognition is off: exactly the general result. */
export function generalOnly(general: GeneralSignal | null): Decision {
  const decision = arbitrate(general, []);
  return { ...decision, reason: "off" };
}
