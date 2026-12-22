/**
 * DEVELOPMENT signers: choose the arbitration limits. bundled: node sweep.mjs PREFIX
 * Scores every setting on the same matches: +1 for the right suggestion, +0.5 when the right
 * word is one of the choices, -1 for a wrong suggestion. Settings that suggest a wrong
 * personal sign for more than 5 % of words the user never taught are excluded.
 */
import { arbitrate, type GeneralSignal, type PersonalMatch } from "../../lib/adapt/arbitration";
import { labelKey } from "../../lib/adapt/types";
import { openBenchmark } from "./harness";

const bench = await openBenchmark(process.argv[2]);
const cases: { signer: string; taught: boolean; truth: string; general: GeneralSignal | null; personal: PersonalMatch[] }[] = [];
for (const k of [1, 3, 5]) for (const signer of bench.signers) for (const draw of bench.draws[k]) {
  const own = bench.of(signer);
  await bench.enrol(own.filter(i => bench.rows[i].role === "enrol" && draw.includes(bench.rows[i].order)));
  for (const i of own.filter(i => bench.rows[i].role !== "enrol")) {
    const { recognition: { general, personal } } = await bench.engine.recognise(bench.clips[i]);
    cases.push({ signer, taught: bench.rows[i].role === "test", truth: labelKey(bench.rows[i].label), general, personal });
  }
}
const mean = (values: number[]) => values.reduce((a, b) => a + b, 0) / values.length;
const results = [];
for (const suggest of [0.4, 0.5, 0.6, 0.7, 0.75, 0.8, 0.85, 0.9, 0.95]) for (const offer of [0.1, 0.2, 0.3, 0.4, 0.5]) for (const override of [-1, 0, 0.1, 0.2, 0.4, 2]) {
  if (offer > suggest) continue;
  const score = { taught: [] as number[], other: [] as number[] }, wrong: number[] = [], right: number[] = [], falsePersonal: number[] = [], asks: number[] = [];
  for (const item of cases) {
    const { outcome, choice, alternatives } = arbitrate(item.general, item.personal, { suggest, offer, override });
    const hit = choice && labelKey(choice.label) === item.truth, offered = [choice, ...alternatives].some(c => c && labelKey(c.label) === item.truth);
    score[item.taught ? "taught" : "other"].push(outcome === "none" ? 0 : outcome === "choose" ? offered ? 0.5 : -0.25 : hit ? 1 : -1);
    if (item.taught) { right.push(+(outcome === "suggest" && !!hit)); wrong.push(+(outcome === "suggest" && !hit)); }
    else falsePersonal.push(+(outcome === "suggest" && choice!.source === "personal" && !hit));
    asks.push(+(outcome === "choose"));
  }
  results.push({ suggest, offer, override, utility: mean([mean(score.taught), mean(score.other)]), right: mean(right), wrong: mean(wrong), other: mean(score.other), falsePersonal: mean(falsePersonal), asks: mean(asks) });
}
const round = (row: Record<string, number>) => Object.fromEntries(Object.entries(row).map(([key, value]) => [key, +value.toFixed(3)]));
console.table(results.filter(row => row.falsePersonal <= 0.05).sort((a, b) => b.utility - a.utility).slice(0, 14).map(round));
console.log("the suggestion limit alone, offer 0.2, override 0.1:"); console.table(results.filter(row => row.override === 0.1 && row.offer === 0.2).map(round));
