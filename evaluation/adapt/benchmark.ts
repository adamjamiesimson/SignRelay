/**
 * Benchmark of the shipped engine and arbitration on cached network outputs.
 * bundled: node benchmark.mjs PREFIX OUT.json
 *
 * Each signer has their own profile and their own recordings only. Examples come from the
 * earliest recordings, tests from the latest, and no test recording is ever learned.
 */
import { writeFileSync } from "node:fs";
import { arbitrate, generalOnly, type Decision } from "../../lib/adapt/arbitration";
import { v31Tuning } from "../../lib/adapt/tuning-v31";
const { limits } = v31Tuning("");
import { labelKey } from "../../lib/adapt/types";
import { recognizePersonalTemplate } from "../../lib/personalized-recognition";
import { openBenchmark, type Row } from "./harness";

const [prefix, out] = process.argv.slice(2);
const bench = await openBenchmark(prefix);
const { rows, clips, engine, recordings, draws, template, signers, enrol } = bench;

// ---------- Scoring ----------
type Outcome = "right" | "wrong" | "offered" | "offered-wrong" | "none";
type Trial = { signer: string; group: string; tags: string[]; system: string; outcome: Outcome; personalWrong: boolean };
function outcome(decision: Decision, truth: string): Outcome {
  const hit = (label: string) => labelKey(label) === labelKey(truth);
  if (decision.outcome === "none") return "none";
  if (decision.outcome === "suggest") return hit(decision.choice!.label) ? "right" : "wrong";
  return [decision.choice!, ...decision.alternatives].some(choice => hit(choice.label)) ? "offered" : "offered-wrong";
}
const personalWrong = (decision: Decision, truth: string) => decision.outcome === "suggest" && decision.choice!.source === "personal" && labelKey(decision.choice!.label) !== labelKey(truth);
const group = (row: Row) => row.role === "test" ? row.known_to_general ? "taught, general vocabulary" : "taught, new sign" : row.role === "untaught" ? "not taught, general vocabulary" : "not taught, unknown to both";

async function trial(i: number): Promise<Trial[]> {
  const row = rows[i], { recognition } = await engine.recognise(clips[i]);
  const tags = [row.confusable ? "similar" : "", row.new_day ? "new day" : "", NEVER_SEEN.has(labelKey(row.label)) ? "never seen by V3.1" : ""].filter(Boolean);
  return Object.entries({ general: generalOnly(recognition.general), personal: arbitrate(null, recognition.personal, limits), combined: recognition.decision })
    .map(([system, decision]) => ({ signer: row.signer, group: group(row), tags, system, outcome: outcome(decision, row.label), personalWrong: personalWrong(decision, row.label) }));
}

/** PopSign words left out of every V3.1 set. It met the other unknown words as examples of "unknown". */
const NEVER_SEEN = new Set(["CHIN", "CRIB", "GARAGE", "GUM", "HIGHCHAIR", "HUNGRY", "MILK", "SHOWER", "STAR", "TOAST"]);
const OUTCOMES: Outcome[] = ["right", "wrong", "offered", "offered-wrong", "none"];
let seed = 7;
const random = () => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 2 ** 32; };
/** Rates averaged over signers, with a 95 % interval from resampling whole signers. */
function rate(trials: Trial[], test: (item: Trial) => boolean) {
  const per = signers.map(signer => trials.filter(item => item.signer === signer)).filter(list => list.length).map(list => list.filter(test).length / list.length);
  if (!per.length) return null;
  const mean = (values: number[]) => values.reduce((a, b) => a + b, 0) / values.length;
  const boot = Array.from({ length: 2000 }, () => mean(per.map(() => per[Math.floor(random() * per.length)]))).sort((a, b) => a - b);
  const pct = (value: number) => +(value * 100).toFixed(1);
  return { pct: pct(mean(per)), ci95: [pct(boot[50]), pct(boot[1949])], min: pct(Math.min(...per)), max: pct(Math.max(...per)) };
}
function summarise(trials: Trial[]) {
  const table: Record<string, Record<string, object>> = {};
  const add = (name: string, list: Trial[]) => {
    for (const system of [...new Set(list.map(item => item.system))]) {
      const own = list.filter(item => item.system === system);
      (table[name] ??= {})[system] = { trials: own.length, ...Object.fromEntries(OUTCOMES.map(kind => [kind, rate(own, item => item.outcome === kind)])),
        personalWrong: rate(own, item => item.personalWrong) };
    }
  };
  for (const name of new Set(trials.map(item => item.group))) add(name, trials.filter(item => item.group === name));
  const taught = trials.filter(item => item.group.startsWith("taught"));
  add("taught, all", taught);
  for (const tag of ["similar", "new day", "never seen by V3.1"]) add(`taught, ${tag}`, taught.filter(item => item.tags.includes(tag)));
  return table;
}

// ---------- 1. General alone, personal alone, combined and the original panel, by examples per sign ----------
const byK: Record<string, object> = {}, perSigner: Record<string, object> = {};
const harm: Record<string, { lost: number; gained: number; trials: number; examples: string[] }> = {};
for (const [k, sets] of Object.entries(draws)) {
  const trials: Trial[] = [];
  const change = harm[k] = { lost: 0, gained: 0, trials: 0, examples: [] as string[] };
  for (const signer of signers) for (const draw of sets) {
    const own = bench.of(signer);
    const taught = own.filter(i => rows[i].role === "enrol" && draw.includes(rows[i].order));
    await enrol(taught);
    const templates = (Number(k) <= 3 ? taught.map(template) : []).filter(item => item !== null);
    for (const i of own.filter(i => rows[i].role !== "enrol")) {
      const results = await trial(i);
      trials.push(...results);
      if (rows[i].role === "untaught") {
        change.trials++;
        const [before, after] = [results[0].outcome === "right", results[2].outcome === "right"];
        if (before && !after) { change.lost++; change.examples.push(`${signer} ${rows[i].label}: ${results[2].outcome}`); } else if (after && !before) change.gained++;
      }
      if (!templates.length) continue;
      // The original panel stores at most three examples and overrides the general model.
      const frames = recordings.visionFrames(rows[i]);
      const match = recognizePersonalTemplate(frames.slice(0, frames.findLastIndex(frame => frame.hands.length) + 1), templates);
      const right = (label: string | null | undefined): Outcome => !label ? "none" : labelKey(label) === labelKey(rows[i].label) ? "right" : "wrong";
      const base = { ...results[0], personalWrong: !!match && right(match.label) === "wrong" };
      trials.push({ ...base, system: "original panel alone", outcome: right(match?.label) },
        { ...base, system: "original panel + general", outcome: right(match?.label ?? rows[i].general?.accepted) });
    }
  }
  byK[k] = summarise(trials);
  perSigner[k] = Object.fromEntries(signers.map(signer => [signer, Object.fromEntries(["general", "personal", "combined"].map(system => {
    const own = trials.filter(item => item.signer === signer && item.system === system && item.group.startsWith("taught"));
    return [system, +(own.filter(item => item.outcome === "right").length / own.length * 100).toFixed(1)];
  }))]));
}

// ---------- 2. Before and after corrections ----------
// Everyone starts with one example. The other nine earlier recordings are then "used" in order.
// Whenever the result is not right, the user gives the correct word and approves the example.
const before: Trial[] = [], after: Trial[] = [];
let corrections = 0, used = 0;
for (const signer of signers) {
  const own = bench.of(signer), tests = own.filter(i => rows[i].role !== "enrol");
  const known = own.filter(i => rows[i].role === "enrol" && rows[i].order === 0);
  await enrol(known);
  for (const i of tests) before.push(...await trial(i));
  for (const i of own.filter(i => rows[i].role === "enrol" && rows[i].order > 0).sort((a, b) => rows[a].order - rows[b].order)) {
    used++;
    const { recognition } = await engine.recognise(clips[i]);
    if (outcome(recognition.decision, rows[i].label) === "right") continue;
    const target = rows[i].label;
    const { report } = await engine.assess(clips[i], { signId: known.some(e => rows[e].label === target) ? target : undefined, label: target, kind: rows[i].known_to_general ? "established" : "community", movement: "auto", takes: [] }, false);
    if (!report.ok) continue;
    corrections++; known.push(i);
    await enrol(known);
  }
  for (const i of tests) after.push(...await trial(i));
}
const correctionResults = { used, corrections, before: summarise(before), after: summarise(after) };

// ---------- 3. Checks while teaching: how often does a genuine recording trigger each one? ----------
const checks: Record<string, number> = {};
let assessed = 0;
for (const signer of signers) {
  const pool = bench.of(signer).filter(i => rows[i].role === "enrol");
  const others = pool.filter(i => rows[i].order < 3);
  await enrol(others);
  for (const i of pool.filter(i => rows[i].order >= 3)) {
    assessed++;
    const { report } = await engine.assess(clips[i], { signId: rows[i].label, label: rows[i].label, kind: rows[i].known_to_general ? "established" : "community", movement: "auto", takes: [] });
    for (const { code, severity } of report.issues) checks[`${code} (${severity})`] = (checks[`${code} (${severity})`] ?? 0) + 1;
    if (!report.issues.length) checks.clean = (checks.clean ?? 0) + 1;
  }
}

writeFileSync(out, JSON.stringify({ signers, clips: rows.length, examplesPerSign: byK, taughtRightPerSigner: perSigner, generalWordsNotTaught: harm, corrections: correctionResults, teachingChecks: { assessed, counts: checks } }, null, 1));
