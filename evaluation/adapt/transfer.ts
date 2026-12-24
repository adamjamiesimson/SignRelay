/**
 * Exploratory: does matching carry over to a sign language V3.1 never saw? Slovo (Russian Sign
 * Language), nothing tuned on it. bundled: node transfer.mjs PREFIX OUT.json
 */
import { writeFileSync } from "node:fs";
import { AdaptEngine } from "../../lib/adapt/engine";
import { openBenchmark } from "./harness";

const bench = await openBenchmark(process.argv[2], "rsl");
const { rows, clips, signers } = bench;
const engines = { embedding: bench.engine, landmarks: new AdaptEngine(null) };
type Tally = { tests: number; closest: number; right: number; wrong: number; offered: number; untaught: number; falseSuggestion: number; falseOffer: number };
const result: Record<string, object> = {};
for (const [name, engine] of Object.entries(engines)) for (const [k, draws] of Object.entries({ 1: [[0], [1], [2]], 3: [[0, 1, 2]] })) {
  const per: Tally[] = [];
  for (const signer of signers) {
    const tally: Tally = { tests: 0, closest: 0, right: 0, wrong: 0, offered: 0, untaught: 0, falseSuggestion: 0, falseOffer: 0 };
    for (const draw of draws) {
      const own = bench.of(signer);
      await bench.enrol(own.filter(i => rows[i].role === "enrol" && draw.includes(rows[i].order)), engine);
      for (const i of own.filter(i => rows[i].role !== "enrol")) {
        const { recognition: { decision, personal } } = await engine.recognise(clips[i]);
        const hit = (label?: string) => label === rows[i].label;
        if (rows[i].role === "test") {
          tally.tests++; tally.closest += +hit(personal[0]?.sign.label);
          if (decision.outcome === "suggest") tally[hit(decision.choice!.label) ? "right" : "wrong"]++;
          else if ([decision.choice, ...decision.alternatives].some(choice => hit(choice?.label))) tally.offered++;
        } else { tally.untaught++; tally.falseSuggestion += +(decision.outcome === "suggest"); tally.falseOffer += +(decision.outcome === "choose"); }
      }
    }
    per.push(tally);
  }
  const share = (part: keyof Tally, whole: "tests" | "untaught") => +(per.reduce((sum, item) => sum + item[part] / item[whole], 0) / per.length * 100).toFixed(1);
  result[`${name}, ${k} example(s)`] = { signers: per.length, trials: per.reduce((sum, item) => sum + item.tests, 0), closestIsRight: share("closest", "tests"), right: share("right", "tests"), wrong: share("wrong", "tests"), offered: share("offered", "tests"),
    untaughtTrials: per.reduce((sum, item) => sum + item.untaught, 0), untaughtSuggested: share("falseSuggestion", "untaught"), untaughtOffered: share("falseOffer", "untaught") };
}
writeFileSync(process.argv[3], JSON.stringify(result, null, 1)); console.table(result);
