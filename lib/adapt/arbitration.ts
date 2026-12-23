import type { Limits } from "./tuning";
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
  /** Id of the runner-up, when the user signs both with the same movement and this recording fits both. */
  sameAs?: string;
};
export type Choice = { source: "general" | "personal" | "both"; label: string; text: string; kind: SignKind | null; signId?: string; confidence: number | null };
export type DecisionReason = "agree" | "general" | "personal" | "personal-over-general" | "conflict" | "close-personal" | "same-movement" | "weak-personal" | "no-match" | "off";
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
 * Combine both recognisers. Confidences are the engine's estimates that each answer is right,
 * made together, so they can be compared and added; what is left over is the chance that it is
 * neither. One rule covers every case, and `reason` says which case it was:
 *
 * 0. If the user has two signs with one movement, offer both: a suggestion would be a coin toss.
 * 1. Suggest the likelier answer if it is likely enough on its own. Each source has its own bar.
 * 2. Otherwise ask, if the right answer is probably among the two.
 * 3. Otherwise say nothing. A sign neither side knows should end here.
 *
 * The general word is only suggested when the general model's own policy accepts it: Adapt can
 * hold back a general suggestion, never add one. Without personal signs nothing is held back.
 * `personal` is sorted by confidence. Nothing here is ever final: the user confirms.
 */
export function arbitrate(general: GeneralSignal | null, personal: PersonalMatch[], limits: Limits): Decision {
  const word = general?.accepted ? general.label : null, [best, ...others] = personal;
  const decide = (outcome: Decision["outcome"], reason: DecisionReason, choice: Choice | null, alternatives: Choice[], explanation: string): Decision =>
    ({ outcome, reason, choice, alternatives, explanation });
  if (!best) return word ? decide("suggest", "general", fromGeneral(word, general!.confidence), [], "Recognised from the general vocabulary.")
    : decide("none", "no-match", null, [], "No reliable match in the general vocabulary.");

  const examples = `${best.examples} saved ${best.examples === 1 ? "example" : "examples"}`, same = sameWord(best.sign, general?.label ?? null);
  const own = best.confidence, other = same ? 0 : general?.confidence ?? 0;
  // Another recogniser's score says nothing about how it compares with a personal match, so its accepted word stands unless the user's sign is likely too.
  if (word && !same && general!.confidence === null) return own < limits.ask ? decide("suggest", "general", fromGeneral(word, null), [], "Recognised from the general vocabulary.")
    : decide("choose", "conflict", fromGeneral(word, null), [fromPersonal(best)], `This looks like ${titleCase(word)}, but also like your ${examples} of ${best.sign.text}.`);
  const twin = best.sameAs && others.find(match => match.sign.id === best.sameAs);
  if (twin && own >= other && own + other + twin.confidence >= limits.ask) return decide("choose", "same-movement", fromPersonal(best), [fromPersonal(twin)],
    `You sign ${best.sign.text} and ${twin.sign.text} the same way, so SignRelay can’t tell which one you mean.`);
  if (same && (own >= limits.suggest || (word && general!.confidence === null))) return decide("suggest", "agree", { ...fromPersonal(best), source: "both" }, [], `The general model and your ${examples} agree.`);
  if (own >= limits.suggest && own >= other) return word ? decide("suggest", "personal-over-general", fromPersonal(best), [fromGeneral(word, other)], `Much closer to your ${examples} than to ${titleCase(word)}.`)
    : decide("suggest", "personal", fromPersonal(best), [], `Matches your ${examples}${best.sign.kind === "gesture" ? `. ${SIGN_KIND_LABELS.gesture}, not sign-language vocabulary` : ""}.`);
  if (word && other >= limits.general && other >= own) return decide("suggest", "general", fromGeneral(word, other), [], "Recognised from the general vocabulary.");
  if (own + other >= limits.ask) {
    const options = [fromPersonal(best), ...(general?.label && !same && other >= limits.option ? [fromGeneral(general.label, other)] : []), ...others.filter(match => match.confidence >= limits.option).slice(0, 1).map(fromPersonal)]
      .filter(option => (option.confidence ?? 0) >= limits.option).sort((a, b) => (b.confidence ?? 0) - (a.confidence ?? 0));
    if (options.length) return decide("choose", options.length > 1 ? options.some(option => option.source === "general") ? "conflict" : "close-personal" : "weak-personal", options[0], options.slice(1),
      options.length > 1 ? `${options.map(option => option.text).join(" and ")} look alike here.` : `A weak match with ${options[0].source === "general" ? "the general vocabulary" : `your ${examples}`}.`);
  }
  return decide("none", "no-match", null, [], "No reliable match in the general vocabulary or your signs.");
}

/** Without personal signs nothing is compared, so no limit applies. */
const ALWAYS: Limits = { suggest: 1, general: 0, ask: 1, option: 1 };
/** What to show when personal recognition is off: exactly the general result. */
export function generalOnly(general: GeneralSignal | null): Decision {
  const decision = arbitrate(general, [], ALWAYS);
  return { ...decision, reason: "off" };
}
