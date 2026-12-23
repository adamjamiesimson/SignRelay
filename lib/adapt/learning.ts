import type { Advice, Tuning } from "./tuning";
import { dot, prototypeOf } from "./space";

/**
 * What the saved examples say about themselves. Everything here is worked out from approved
 * recordings when it is needed and stored nowhere, so removing a recording removes its effect.
 * What each measure predicts, on real signers: docs/adapt/EVALUATION-4.0.md.
 */
export type Vectors = { id: string; vector: Float32Array }[];
export type Candidate = { id: string; text: string; vectors: Vectors; prototype: Float32Array; /** Index of the general word with the same name, or -1. */ word: number };
export type Words = { size: number; values: Float32Array };
export const wordVector = ({ size, values }: Words, index: number) => index < 0 ? null : values.subarray(index * size, (index + 1) * size);

/**
 * One vector for a sign: the average of its examples and, when the general model has a word of
 * the same name that is signed the same way, that word as one more example. With one or two
 * recordings this steadies the average; if the user's version is different, it is left out.
 */
export function standFor(examples: Float32Array[], word: Float32Array | null, rule: Tuning["wordAsExample"]): Float32Array | null {
  const own = prototypeOf(examples);
  if (!own || !word || !rule) return own;
  const share = rule.weight * Math.min(1, Math.max(0, (dot(own, word) - rule.from) / (rule.to - rule.from)));
  // `prototypeOf` is a unit vector, but the plain average is what one more example is added to.
  return share ? prototypeOf(examples, { vector: word, weight: share }) : own;
}

/** Similarity to the closest thing that is not this sign: another taught sign or a general word. */
function closestOther(vector: Float32Array, sign: Candidate, signs: Candidate[], words: Words) {
  let best = -1, other: Candidate | null = null;
  for (const item of signs) if (item.id !== sign.id) { const score = dot(vector, item.prototype); if (score > best) { best = score; other = item; } }
  for (let at = 0, index = 0; at < words.values.length; at += words.size, index++) if (index !== sign.word) { const score = dot(vector, words.values, at); if (score > best) { best = score; other = null; } }
  return { score: best, sign: other };
}

export type SignReport = {
  signId: string;
  /** "weak": likely to be missed or mixed up. "untested": one example cannot be checked against itself. */
  strength: "strong" | "fair" | "weak" | "untested";
  /** Average lead of its examples when each is scored as if it had not been saved. */
  lead: number | null;
  /** Another taught sign with the same movement. More examples do not separate these. */
  sameAs: { signId: string; text: string } | null;
  /** The taught sign it is most easily mixed up with, if it is weak. */
  rival: { signId: string; text: string } | null;
  /** For each example, how much the others would lose without it. Negative: the sign is clearer without it. */
  contributions: { exampleId: string; value: number }[];
  /** Whether another recording is likely to help. */
  record: boolean;
};

/** Scores a sign's examples against the whole vocabulary, each without itself. */
export function selfTest(sign: Candidate, signs: Candidate[], words: Words, tuning: Tuning): SignReport {
  const { advice } = tuning, own = wordVector(words, sign.word), stand = (vectors: Vectors) => standFor(vectors.map(item => item.vector), own, tuning.wordAsExample)!;
  const twin = signs.filter(item => item.id !== sign.id).map(item => ({ item, score: dot(sign.prototype, item.prototype) })).reduce<{ item: Candidate; score: number } | null>((a, b) => !a || b.score > a.score ? b : a, null);
  const sameAs = twin && twin.score >= advice.sameMovement ? { signId: twin.item.id, text: twin.item.text } : null;
  const rivals = sign.vectors.map(({ vector }) => closestOther(vector, sign, signs, words)), count = sign.vectors.length;
  if (count < 2) return { signId: sign.id, strength: "untested", lead: null, sameAs, rival: null, contributions: [], record: true };
  const without = (skip: string[]) => stand(sign.vectors.filter(item => !skip.includes(item.id)));
  const leads = sign.vectors.map(({ id, vector }, i) => dot(vector, without([id])) - rivals[i].score), lead = mean(leads);
  // An example is worth what the others lose when it is missing too. Two examples have no others to ask.
  const contributions = count < 3 ? [] : sign.vectors.map(({ id }) => ({ exampleId: id, value: mean(sign.vectors.flatMap((item, i) => item.id === id ? [] : [leads[i] - (dot(item.vector, without([item.id, id])) - rivals[i].score)])) }));
  const strength = lead < advice.weakLead ? "weak" as const : lead < advice.weakLead * 3 ? "fair" as const : "strong" as const;
  const near = rivals.reduce((a, b) => b.score > a.score ? b : a).sign, agreement = mean(sign.vectors.map(({ id, vector }) => dot(vector, without([id]))));
  return { signId: sign.id, strength, lead, sameAs, rival: strength === "weak" && near ? { signId: near.id, text: near.text } : null, contributions,
    // Takes that disagree gain most from another one. The same movement under two names gains nothing.
    record: !sameAs && count < advice.maxTakes && (strength === "weak" || agreement < advice.minAgreement) };
}

export type Impact = { signId: string; text: string; /** Change in the lead of its saved examples. */ change: number };
/** The user's other signs that would be recognised less clearly if `sign` changed from one state to the other. */
export function impact(before: Candidate | null, after: Candidate, signs: Candidate[], words: Words, advice: Advice): Impact[] {
  const others = signs.filter(item => item.id !== after.id);
  return others.flatMap(item => {
    if (dot(item.prototype, after.prototype) < NEAR) return [];
    const change = mean(item.vectors.map(({ vector }) => {
      // Only a rival closer than everything else takes any lead away.
      const floor = closestOther(vector, item, others, words).score;
      return Math.max(floor, before ? dot(vector, before.prototype) : -1) - Math.max(floor, dot(vector, after.prototype));
    }));
    return change <= -advice.harmfulChange ? [{ signId: item.id, text: item.text, change }] : [];
  }).sort((a, b) => a.change - b.change);
}
/** Signs further apart than this never compete, so they are not worth comparing in detail. */
const NEAR = 0.3;

/** The user corrected `shown` to `meant`. */
export type Confusion = { meantId: string; shownId: string };
export type ConfusionAdvice = {
  meant: { signId: string; text: string }; shown: { signId: string; text: string };
  times: number;
  /** "record": one more example of `meant` is likely to help. "same": they are one movement, so SignRelay will ask. "enough": more recordings have stopped helping. */
  next: "record" | "same" | "enough";
  message: string;
};
/**
 * Signs that were mixed up at least twice, and the one thing worth doing about each. One extra example
 * of the sign that was missed is asked for once: beyond that, measured gains are too small to keep asking.
 */
export function confusionAdvice(confusions: Confusion[], signs: Candidate[], advice: Advice): ConfusionAdvice[] {
  const byId = new Map(signs.map(sign => [sign.id, sign])), pairs = new Map<string, Confusion[]>();
  for (const item of confusions) if (item.meantId !== item.shownId && byId.has(item.meantId) && byId.has(item.shownId)) {
    const key = [item.meantId, item.shownId].sort().join("|");
    pairs.set(key, [...pairs.get(key) ?? [], item]);
  }
  return [...pairs.values()].filter(items => items.length >= 2).map(items => {
    // The sign that was missed most often is the one to strengthen.
    const count = (id: string) => items.filter(item => item.meantId === id).length, { meantId, shownId } = items.reduce((a, b) => count(b.meantId) > count(a.meantId) ? b : a);
    const meant = byId.get(meantId)!, shown = byId.get(shownId)!, same = dot(meant.prototype, shown.prototype) >= advice.sameMovement;
    const next = same ? "same" as const : meant.vectors.length < advice.maxTakes && items.length < 4 ? "record" as const : "enough" as const;
    return { meant: { signId: meantId, text: meant.text }, shown: { signId: shownId, text: shown.text }, times: items.length, next,
      message: next === "same" ? `You sign ${meant.text} and ${shown.text} the same way, so SignRelay can’t tell them apart. It will offer both.`
        : next === "record" ? `${meant.text} was read as ${shown.text} ${items.length} times. One more example of ${meant.text} may help.`
          : `${meant.text} and ${shown.text} are still mixed up at times. More examples are unlikely to help, so SignRelay will ask when it isn’t sure.` };
  }).sort((a, b) => b.times - a.times);
}

const mean = (values: number[]) => values.length ? values.reduce((a, b) => a + b, 0) / values.length : 0;
