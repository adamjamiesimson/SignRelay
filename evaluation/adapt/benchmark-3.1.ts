/**
 * Sprint 3.1 benchmark: four systems on the same trials.   benchmark-3.1.mjs PREFIX OUT.json [--sizes 5,10,25]
 *   V3.1                 the general model with its strict policy
 *   panel + V3.1         the original personal-sign panel, which overrides V3.1 (it stores at most 3 examples)
 *   sprint 3             Adapt as frozen in sprint 3, from its own commit
 *   sprint 3.1           Adapt as in this checkout
 * Rules, cohorts and measures: PROTOCOL-3.1.md. Only totals leave this script.
 */
import { writeFileSync } from "node:fs";
import { AdaptEngine as Sprint3Engine } from "sprint3";
import { arbitrate, type Decision, type Recognition } from "../../lib/adapt/arbitration";
import { labelKey } from "../../lib/adapt/types";
import { recognizePersonalTemplate } from "../../lib/personalized-recognition";
import { openBenchmark, type Row } from "./harness";

const [prefix, out, ...flags] = process.argv.slice(2);
const sizes = flags.includes("--sizes") ? flags[flags.indexOf("--sizes") + 1].split(",").map(Number) : [];
const bench = await openBenchmark(prefix), { rows, clips, engine, recordings, draws, signers } = bench;
const old = new Sprint3Engine(bench.engineEmbedder);

type Outcome = "right" | "wrong" | "offered" | "offered-wrong" | "none";
type Trial = { signer: string; sign: string; clip: number; group: "taught" | "known" | "unknown"; tags: string[]; system: string; outcome: Outcome; personal: boolean; own: number; other: number; ownRight: boolean; otherRight: boolean; accepted: boolean };
const same = (a: string | null | undefined, b: string) => !!a && labelKey(a) === labelKey(b);
function outcome(decision: Decision, truth: string): Outcome {
  if (decision.outcome === "none") return "none";
  if (decision.outcome === "suggest") return same(decision.choice!.label, truth) ? "right" : "wrong";
  return [decision.choice!, ...decision.alternatives].some(choice => same(choice.label, truth)) ? "offered" : "offered-wrong";
}
const NEVER_SEEN = new Set(["CHIN", "CRIB", "GARAGE", "GUM", "HIGHCHAIR", "HUNGRY", "MILK", "SHOWER", "STAR", "TOAST"]);
/** Unknown signs that are almost a word V3.1 knows. Named from development signers, before the fresh ones were scored. */
const TWINS = new Set(["ASLEEP", "HUNGRY", "STOVE", "SHORT", "OTHER", "BUCKET"]);
const base = (i: number, taught: Set<string>) => { const row = rows[i]; return { signer: row.signer, sign: labelKey(row.label), clip: i, group: taught.has(row.label) ? "taught" as const : row.known_to_general ? "known" as const : "unknown" as const,
  tags: [row.known_to_general ? "in V3.1" : "new to V3.1", row.confusable ? "similar" : "", row.new_day ? "new day" : "", NEVER_SEEN.has(labelKey(row.label)) ? "never seen by V3.1" : "", TWINS.has(labelKey(row.label)) ? "near-twin" : "no near-twin"].filter(Boolean) }; };
function trial(system: string, i: number, taught: Set<string>, { decision, general, personal }: Recognition): Trial {
  const truth = rows[i].label, best = personal[0], agree = !!best && same(general?.label, best.sign.label);
  return { ...base(i, taught), system, outcome: outcome(decision, truth), personal: decision.choice?.source === "personal", own: best?.confidence ?? 0, other: agree ? 0 : general?.confidence ?? 0,
    ownRight: same(best?.sign.label, truth), otherRight: same(general?.label, truth), accepted: !!general?.accepted };
}

/** Teach these recordings to every system and test on `queries`. */
async function episode(taughtClips: number[], queries: number[], panel: boolean): Promise<Trial[]> {
  const taught = new Set(taughtClips.map(i => rows[i].label)), trials: Trial[] = [];
  await bench.enrol(taughtClips, engine); await bench.enrol(taughtClips, old as never);
  const templates = panel ? taughtClips.map(bench.template).filter(item => item !== null) : [];
  for (const i of queries) {
    const now = (await engine.recognise(clips[i])).recognition, before = (await old.recognise(clips[i])).recognition as Recognition;
    trials.push(trial("V3.1", i, taught, { decision: arbitrate(before.general, []), general: before.general, personal: [] }), trial("sprint 3", i, taught, before), trial("sprint 3.1", i, taught, now));
    if (!panel) continue;
    const frames = recordings.visionFrames(rows[i]), match = recognizePersonalTemplate(frames.slice(0, frames.findLastIndex(frame => frame.hands.length) + 1), templates), label = match?.label ?? rows[i].general?.accepted;
    trials.push({ ...base(i, taught), system: "panel + V3.1", outcome: !label ? "none" : same(label, rows[i].label) ? "right" : "wrong", personal: !!match, own: 0, other: 0, ownRight: false, otherRight: false, accepted: false });
  }
  return trials;
}

// ---------- Statistics ----------
let seed = 7;
const random = () => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 2 ** 32; };
const mean = (values: number[]) => values.reduce((a, b) => a + b, 0) / values.length, pct = (value: number) => +(value * 100).toFixed(1);
/** Mean over signers. The interval resamples signers and, within each, signs, so repeats of one sign never count as independent. */
function rate(trials: Trial[], test: (item: Trial) => boolean) {
  const people = [...new Set(trials.map(item => item.signer))].map(signer => { const signs = new Map<string, [number, number]>();
    for (const item of trials) if (item.signer === signer) { const at = signs.get(item.sign) ?? [0, 0]; at[0] += +test(item); at[1]++; signs.set(item.sign, at); } return [...signs.values()]; });
  if (!people.length) return null;
  const of = (signs: [number, number][]) => signs.reduce((sum, item) => sum + item[0], 0) / signs.reduce((sum, item) => sum + item[1], 0), pick = <T>(list: T[]) => list.map(() => list[Math.floor(random() * list.length)]);
  const boot = Array.from({ length: 1000 }, () => mean(pick(people).map(signs => of(pick(signs))))).sort((a, b) => a - b), each = people.map(of);
  return { pct: pct(mean(each)), ci95: [pct(boot[25]), pct(boot[974])], perSigner: each.map(pct) };
}
const OUTCOMES: Outcome[] = ["right", "wrong", "offered", "offered-wrong", "none"];
function summarise(trials: Trial[]) {
  const table: Record<string, Record<string, object>> = {}, taught = trials.filter(item => item.group === "taught");
  const groups: Record<string, Trial[]> = { taught, "other known words": trials.filter(item => item.group === "known"), "unknown signs": trials.filter(item => item.group === "unknown") };
  for (const tag of ["near-twin", "no near-twin"]) groups[`unknown signs, ${tag}`] = groups["unknown signs"].filter(item => item.tags.includes(tag));
  for (const tag of ["in V3.1", "new to V3.1", "never seen by V3.1", "similar", "new day"]) groups[`taught, ${tag}`] = taught.filter(item => item.tags.includes(tag));
  for (const [name, list] of Object.entries(groups)) for (const system of new Set(list.map(item => item.system))) {
    const own = list.filter(item => item.system === system);
    (table[name] ??= {})[system] = { trials: own.length, recordings: new Set(own.map(item => item.clip)).size, ...Object.fromEntries(OUTCOMES.map(kind => [kind, rate(own, item => item.outcome === kind)])), wrongAndPersonal: rate(own, item => item.outcome === "wrong" && item.personal)?.pct };
  }
  return table;
}
/** Suggestions only, for every threshold: how many taught signs are answered, how many of those answers are right, and how many unknown signs get one. */
function curve(trials: Trial[], system: string) {
  const own = trials.filter(item => item.system === system);
  return [.3, .4, .5, .6, .7, .75, .8, .85, .9, .93, .95, .97, .98, .99].map(limit => {
    const says = (item: Trial) => Math.max(item.own, item.accepted ? item.other : 0) >= limit, hit = (item: Trial) => item.own >= (item.accepted ? item.other : 0) ? item.ownRight : item.otherRight;
    const at = (group: string, test: (item: Trial) => boolean) => rate(own.filter(item => item.group === group), test)?.pct ?? null;
    return { limit, taughtAnswered: at("taught", says), taughtRight: at("taught", item => says(item) && hit(item)), taughtWrong: at("taught", item => says(item) && !hit(item)), knownRight: at("known", item => says(item) && hit(item)), unknownAnswered: at("unknown", says) };
  });
}

const primary = (row: Row) => (row as Row & { primary?: boolean }).primary !== false;
const result: Record<string, unknown> = { signers, recordings: rows.length };
const byExamples: Record<string, object> = {}, curves: Record<string, object> = {}, changes: Record<string, object> = {};
for (const [k, sets] of Object.entries(draws)) {
  const trials: Trial[] = [];
  for (const signer of signers) for (const draw of sets) {
    const own = bench.of(signer), pool = own.filter(i => rows[i].role === "enrol" && primary(rows[i])), taught = pool.filter(i => draw.includes(rows[i].order));
    // A sign without all the examples of this draw is not taught in it, and not tested either.
    const full = new Set(taught.map(i => rows[i].label).filter(label => taught.filter(i => rows[i].label === label).length === Number(k)));
    if (full.size < 5) continue;
    const names = new Set(pool.map(i => rows[i].label));
    trials.push(...await episode(taught.filter(i => full.has(rows[i].label)), own.filter(i => rows[i].role !== "enrol" && (full.has(rows[i].label) || !names.has(rows[i].label))), Number(k) <= 3));
  }
  if (!trials.length) continue;
  byExamples[k] = summarise(trials);
  if (k === "3") for (const system of ["sprint 3", "sprint 3.1"]) curves[system] = curve(trials, system);
  // Regressions, trial by trial: what sprint 3.1 lost and gained against each other system.
  const now = new Map(trials.filter(item => item.system === "sprint 3.1").map((item, n) => [n, item]));
  changes[k] = Object.fromEntries(["V3.1", "sprint 3"].map(system => { const list = trials.filter(item => item.system === system), count = (group: string, test: (a: Trial, b: Trial) => boolean) => list.filter((item, n) => item.group === group && test(item, now.get(n)!)).length;
    return [system, Object.fromEntries(["taught", "known", "unknown"].map(group => [group, { trials: count(group, () => true), rightBefore_notNow: count(group, (a, b) => a.outcome === "right" && b.outcome !== "right"), ofWhichStillOffered: count(group, (a, b) => a.outcome === "right" && b.outcome === "offered"),
      rightNow_notBefore: count(group, (a, b) => a.outcome !== "right" && b.outcome === "right"), wrongBefore_notNow: count(group, (a, b) => a.outcome === "wrong" && b.outcome !== "wrong"), wrongNow_notBefore: count(group, (a, b) => a.outcome !== "wrong" && b.outcome === "wrong") }]))]; }));
}
Object.assign(result, { byExamples, coverage: curves, changes });

const bySize: Record<string, object> = {};
for (const size of sizes) {
  const trials: Trial[] = [], reached: number[] = [];
  for (const signer of signers) {
    const own = bench.of(signer), labels = [...new Set(own.filter(i => rows[i].role === "enrol").map(i => rows[i].label))].filter(label => own.filter(i => rows[i].label === label && rows[i].role === "enrol").length >= 3 && own.some(i => rows[i].label === label && rows[i].role === "test"));
    if (labels.length < size * .9) continue;
    for (let turn = 0; turn < (size <= 25 ? 4 : size <= 100 ? 2 : 1); turn++) {
      const chosen = new Set([...labels].map(label => [random(), label] as const).sort((a, b) => a[0] - b[0]).slice(0, size).map(item => item[1])); reached.push(chosen.size);
      const queries = own.filter(i => rows[i].role === "unknown" || rows[i].role === "untaught" || (rows[i].role === "test" && chosen.has(rows[i].label)));
      trials.push(...await episode(own.filter(i => rows[i].role === "enrol" && rows[i].order < 3 && chosen.has(rows[i].label)), queries, false));
    }
  }
  if (trials.length) bySize[size] = { signsTaught: Math.min(...reached), signers: new Set(trials.map(item => item.signer)).size, ...summarise(trials) };
}
if (sizes.length) result.byVocabularySize = bySize;
writeFileSync(out, JSON.stringify(result, null, 1));
