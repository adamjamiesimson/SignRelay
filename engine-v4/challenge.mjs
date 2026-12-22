import assert from "node:assert/strict";
import { read, save } from "./score.mjs";
import { close, encode, features, rejector, rules } from "./model.mjs";

const plan=read("engine-v4/negative-plan.json");
const train=plan.filter(x=>x.split==="train");
const val=plan.filter(x=>x.split==="val");
assert.equal(train.length+val.length,plan.length);
assert(!train.some(t=>val.some(v=>v.signer===t.signer||t.sha256===v.sha256)));
const classify=row=>encode(read("work/negative-features/"+row.sha256+".json").map(features));
const bank=[], missing=[];
for(const r of train) {
  const d=await classify(r);
  if(d&&d.hands>=3) bank.push({label:r.label,emb:Array.from(d.emb)});
  else missing.push(r.trial_id);
}
assert(bank.length>0);
save("work/bank.json",bank);
const score=rejector(bank), results=[];
for(const {trial_id,label,signer,sha256} of val) {
  const d=await classify({sha256});
  results.push({trial_id,label,signer,decision:d?score(d):null});
}
const accepts=Object.fromEntries(Object.entries(rules).map(([rule,accept])=>
  [rule,results.filter(x=>x.decision&&accept(x.decision)).length]));
const summary={train:train.length,used:bank.length,missing,n:val.length,
  noHand:results.filter(x=>!x.decision).length,accepts};
console.log(summary);
save("docs/sprint-2026-12-16/results/challenge.json",{...summary,results});
await close();
