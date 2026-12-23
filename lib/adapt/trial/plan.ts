/**
 * The exercises of one trial, in random order. The order is drawn once from a random seed that is
 * kept on the device, so reloading the page does not change it.
 */
export type PromptKind =
  /** A sign the participant taught. */
  | "taught"
  /** An everyday word the general model knows and the participant did not teach. */
  | "general"
  /** Any other sign of the participant's choice. Only they know if the answer was right. */
  | "free";
export type Round = "before" | "after" | "again";
/** `item`: position in the list of taught signs or of general words. Names are never part of the plan. */
export type Prompt = { id: string; round: Round; kind: PromptKind; item: number };
export type TrialPlan = { seed: number; signs: number; words: string[]; prompts: Prompt[] };

/** Words V3.1 knows whose sign has no close twin in its vocabulary. */
export const GENERAL_WORDS = ["WATER", "BOOK", "DRINK", "DOG", "CAT", "BLUE", "TREE", "BIRD", "FISH", "APPLE", "RED", "PLEASE", "HELLO", "CAR", "COW", "SHOE", "HORSE", "GREEN", "YELLOW"] as const;
export const TRIAL_SIZE = { signs: 5, words: 5, before: { general: 1 }, after: { taught: 3, general: 1, free: 5 }, again: { taught: 2, free: 3 } } as const;

/** Small seeded generator (mulberry32). Not for secrets. */
export function random(seed: number) {
  let state = seed >>> 0;
  return () => { state = state + 0x6d2b79f5 >>> 0; let t = Math.imul(state ^ state >>> 15, state | 1); t ^= t + Math.imul(t ^ t >>> 7, t | 61); return ((t ^ t >>> 14) >>> 0) / 2 ** 32; };
}
export function shuffle<T>(items: readonly T[], next: () => number): T[] {
  const out = [...items];
  for (let i = out.length - 1; i > 0; i--) { const j = Math.floor(next() * (i + 1)); [out[i], out[j]] = [out[j], out[i]]; }
  return out;
}
/** Random order in which the same sign never comes twice in a row, if that is possible. */
function mix(prompts: Omit<Prompt, "id">[], next: () => number) {
  const key = (prompt: Omit<Prompt, "id">) => prompt.kind === "free" ? "free" : `${prompt.kind}${prompt.item}`;
  const repeats = (order: Omit<Prompt, "id">[]) => order.filter((prompt, i) => i && key(prompt) === key(order[i - 1])).length;
  let best = shuffle(prompts, next);
  for (let tries = 0; tries < 200 && repeats(best); tries++) { const order = shuffle(prompts, next); if (repeats(order) < repeats(best)) best = order; }
  return best;
}

export function createPlan(seed: number): TrialPlan {
  const next = random(seed), { signs } = TRIAL_SIZE, words = shuffle(GENERAL_WORDS, next).slice(0, TRIAL_SIZE.words);
  const times = (round: Round, kind: PromptKind, items: number, count: number) => Array.from({ length: items * count }, (_, i) => ({ round, kind, item: i % items }));
  const rounds = [times("before", "general", words.length, TRIAL_SIZE.before.general),
    [...times("after", "taught", signs, TRIAL_SIZE.after.taught), ...times("after", "general", words.length, TRIAL_SIZE.after.general), ...times("after", "free", 1, TRIAL_SIZE.after.free)],
    [...times("again", "taught", signs, TRIAL_SIZE.again.taught), ...times("again", "free", 1, TRIAL_SIZE.again.free)]];
  return { seed, signs, words, prompts: rounds.flatMap((round, r) => mix(round, next).map((prompt, i) => ({ id: `${r}-${i}`, ...prompt }))) };
}
