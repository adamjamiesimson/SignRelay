import type { Impact } from "./learning";
import { dot, prototypeOf } from "./space";
import type { Advice } from "./tuning";

/**
 * Advice while teaching, from three measured quantities: how well the takes agree with each
 * other, how far they stand from the closest other sign or word, and whether one of them
 * clearly belongs to another sign. The numbers are similarities, not chances of being right,
 * so they are never shown. The limits belong to the model (tuning.ts).
 */
export type Rival = { text: string; vector: Float32Array; taught: boolean };
/** `name` is how the take is called on screen, such as "Take 2". */
export type Take = { name: string; vector: Float32Array };
export type Guidance = {
  /** "more": another take is likely to help. "enough": ready to try. */
  next: "more" | "enough";
  message: string;
  /** A take, by index, that looks like another sign the user taught. */
  question: { index: number; text: string } | null;
  /** What the sign is easily confused with, if anything. */
  similarTo: { text: string; taught: boolean } | null;
  measured: { takes: number; agreement: number | null; lead: number | null };
  /** Other taught signs that would become harder to recognise if these takes were saved. */
  affects?: Impact[];
};

const without = <T>(items: T[], index: number) => items.filter((_, i) => i !== index);
const closest = (vector: Float32Array, rivals: Rival[]) => rivals.reduce<{ rival: Rival | null; score: number }>((best, rival) => {
  const score = dot(vector, rival.vector);
  return score > best.score ? { rival, score } : best;
}, { rival: null, score: -1 });

/** The example that is clearly closer to another taught sign than to its own sign's other examples. */
export function questionable(takes: Float32Array[], rivals: Rival[], limits: Advice): Guidance["question"] {
  if (takes.length < 2) return null;
  const taught = rivals.filter(rival => rival.taught);
  let worst: Guidance["question"] = null, most = limits.otherSignLead;
  takes.forEach((take, index) => {
    const { rival, score } = closest(take, taught), lead = score - dot(take, prototypeOf(without(takes, index))!);
    if (rival && lead > most) { most = lead; worst = { index, text: rival.text }; }
  });
  return worst;
}

export function guide(items: Take[], rivals: Rival[], limits: Advice): Guidance {
  const takes = items.map(item => item.vector), count = takes.length;
  if (count < limits.minTakes) return { next: "more", message: count ? "Record it once more, so SignRelay can see what stays the same." : "Record your first take.",
    question: null, similarTo: null, measured: { takes: count, agreement: null, lead: null } };
  const own = takes.map((take, index) => dot(take, prototypeOf(without(takes, index))!));
  const other = takes.map(take => closest(take, rivals));
  const average = (values: number[]) => values.reduce((a, b) => a + b, 0) / count;
  const agreement = average(own), lead = average(own.map((score, i) => score - other[i].score));
  const near = other.reduce((a, b) => b.score > a.score ? b : a).rival;
  const similarTo = lead < limits.minLead && near ? { text: near.text, taught: near.taught } : null;
  const question = questionable(takes, rivals, limits), measured = { takes: count, agreement, lead };
  const result = (next: Guidance["next"], message: string): Guidance => ({ next, message, question, similarTo, measured });

  if (question) return result("more", `${items[question.index].name} looks like ${question.text}, which you already taught. Check that it’s the right sign, or discard it and record another.`);
  if (count >= limits.maxTakes) return result("enough", similarTo ? `That’s enough takes. This sign is close to ${similarTo.text}, so try both and see if SignRelay tells them apart.` : "That’s enough takes. Save it, then try it.");
  // More takes of only one of two similar signs pull the other one's answers towards it (evaluation/adapt/research/similar.py).
  if (similarTo) return result("more", similarTo.taught ? `This sign is close to ${similarTo.text}. Record another take, and later add one to ${similarTo.text} too, so that neither is favoured.`
    : `This sign is close to ${similarTo.text}. Another take helps SignRelay tell them apart.`);
  if (agreement < limits.minAgreement) return result("more", "Your takes differ from each other. That’s fine if you sign it that way, but record one more so SignRelay learns the variation.");
  return result("enough", "These takes agree and don’t look like anything else. You can save now.");
}

/** Problems among saved examples. Nothing is changed or deleted without the user. */
export type ExampleNote = { exampleId: string; code: "looks-like-other" | "near-copy" | "one-hand" | "unread"; text?: string };
/** A take with one hand among takes with two was not seen whole. Shares of hand frames that show both hands. */
const TWO_HANDS = 0.6, ONE_HAND = 0.2;
export function oneHanded(shares: { id: string; both: number }[]): string[] {
  const missing = shares.filter(item => item.both <= ONE_HAND), whole = shares.filter(item => item.both >= TWO_HANDS);
  // When most takes show one hand, the sign has one, and the other hand merely came into view.
  return whole.length >= missing.length ? missing.map(item => item.id).slice(0, whole.length) : [];
}
export function reviewExamples(examples: { id: string; vector: Float32Array }[], rivals: Rival[], limits: Advice): ExampleNote[] {
  const vectors = examples.map(example => example.vector), question = questionable(vectors, rivals, limits);
  const notes: ExampleNote[] = question ? [{ exampleId: examples[question.index].id, code: "looks-like-other", text: question.text }] : [];
  // Similar takes only cost space, so they are worth mentioning only when there are plenty.
  if (examples.length > limits.maxTakes) {
    const spare = vectors.map((vector, i) => ({ i, score: Math.max(...without(vectors, i).map(other => dot(vector, other))) })).reduce((a, b) => b.score > a.score ? b : a);
    if (spare.score >= limits.nearCopy && examples[spare.i].id !== notes[0]?.exampleId) notes.push({ exampleId: examples[spare.i].id, code: "near-copy" });
  }
  return notes;
}
