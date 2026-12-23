// Deterministic ablations on identical recorded observations. Never save coordinates in reports.
import { createHash } from "node:crypto";
import { AslV31Segmenter } from "../lib/asl-v31-segmenter.ts";
import { trackingGapLimit } from "../lib/frame-timing.ts";
import { hasHand, signingEvidence } from "../engine-v3/web/preprocess.mjs";
import { read, save, quantile, percentiles, reels, outcome, norm, metrics, signer, audit } from "./score.mjs";
import { close, encode, features, rules, trainingBank, rejector } from "./model.mjs";

const [prefix,output,mode]=process.argv.slice(2);
const bank=mode==="bank"?rejector(trainingBank()):null;
const cache=new Map();
async function rank(clip) {
  const hash=createHash("sha256");
  for(const f of clip) hash.update(f);
  const key=hash.digest("hex");
  if(!cache.has(key)){
    const d=await encode(clip);
    if(d) {
      const safe=bank?bank(d):{...d};
      delete safe.emb;
      cache.set(key,safe);
    } else cache.set(key,null);
  }
  return cache.get(key);
}
const tally=xs=>Object.fromEntries(Object.entries(Object.groupBy(xs,x=>x)).map(([k,v])=>[k,v.length]));
const variants=["control","fast","slow","adaptive","noPose","gap500","gap500Fast","everyOther","partial","shortCap","observedOnly"];
const all=Object.fromEntries(variants.map(k=>[k,[]])), tracking={}, events={};
for(const key of reels) {
  const run=read(prefix+"-"+key+".json");
  audit(key,run);
  const capture=read(prefix+"-"+key+".obs.json");
  const {tracker,cameraStart}=capture;
  const observations=capture.observations.map(x=>({t:x.t,f:features(x.f),time:(x.t-cameraStart)/1000}));
  const intervals=run.intervals.map(r=>{
    const stream=observations.filter(x=>x.time>=r.start&&x.time<=r.end);
    const visible=stream.filter(x=>hasHand(x.f));
    const slot=f=>Number.isFinite(f[0])?Number.isFinite(f[63])?3:1:Number.isFinite(f[63])?2:0;
    const changes=visible.slice(1).filter((x,i)=>(slot(x.f)^slot(visible[i].f))===3).length;
    const gaps=stream.slice(1).map((x,i)=>x.t-stream[i].t);
    return {trial:r.trial_id,label:r.label,signer:signer(r),category:r.category,reel:key,
      start:r.start,end:r.end,frames:stream.length,hands:visible.length,
      signing:visible.filter(x=>signingEvidence(x.f)).length,slotChanges:changes,
      missingShoulders:visible.filter(x=>!Number.isFinite(x.f[147])||!Number.isFinite(x.f[150])).length,
      longestGap:gaps.length?Math.max(...gaps):null,
      cut:visible[Math.ceil(visible.length/3)-1]?.time??r.start,browser:r.outcome};
  });
  tracking[key]={frames:tracker.length,forwarded:observations.length,
    handTaskMs:percentiles(tracker.filter(x=>x.timings?.hands).map(x=>x.timings.hand)),
    withoutHandMs:percentiles(tracker.filter(x=>x.timings?.hands===0).map(x=>x.timings.hand)),
    dispatchMs:percentiles(tracker.map(x=>x.at-x.t)),gapsMs:percentiles(observations.slice(1).map((x,i)=>x.t-observations[i].t))};
  for(const variant of variants){
    const rows=intervals.map(r=>({...r,decisions:[],resets:0,tooShort:0}));
    const segmenter=new AslV31Segmenter({includeObservations:true,
      closeMs:variant==="fast"||variant==="gap500Fast"?350:variant==="slow"?700:500,
      capMs:variant==="shortCap"?2500:4000,adaptive:variant==="adaptive"});
    const recent=[], idle=[];
    let resets=0;
    for(const [index,obs] of observations.entries()){
      if(variant==="everyOther"&&index%2)continue;
      const {t,time}=obs;
      const row=rows.find(r=>time>=r.start-0.1&&time<=r.end+0.85);
      const prev=recent.at(-1);
      const limit=Math.max(variant.startsWith("gap500")?500:0,trackingGapLimit([...recent.slice(-12),{timestamp:t}]));
      if(prev&&(t<=prev.timestamp||t-prev.timestamp>limit)){
        resets++;
        if(row)row.resets++;
        segmenter.reset();
        recent.length=0;
      }
      recent.push({timestamp:t});
      let f=obs.f;
      if(variant==="noPose") f=f.slice().fill(NaN,126);
      if(variant==="partial"&&row&&time>row.cut&&time<=row.end) f=f.slice().fill(NaN,0,126);
      const before=segmenter.stats.tooFewHands;
      const segment=segmenter.observe(t,f);
      if(row)row.tooShort+=segmenter.stats.tooFewHands-before;
      if(!segment.clip)continue;
      const assigned=rows.find(r=>time+0.05>=r.start-0.1&&time+0.05<=r.end+0.85);
      const d=await rank(variant==="observedOnly"?segment.observed:segment.clip);
      if(d)(assigned?.decisions??idle).push({...d,observed:segment.observedHands,at:time+0.05});
    }
    events[variant+"-"+key]={...segmenter.stats,resets,idle:idle.filter(d=>d.strict).length};
    all[variant].push(...rows);
  }
}
function score(rows,accept) {
  const results=rows.map(r=>{
    const labels=r.decisions.filter(accept).map(x=>x.best);
    return {...r,labels,outcome:outcome(r,labels)};
  });
  const {known,correct,wrong,abstain,unknown,falseAccept,duplicates,macroRecall}=metrics(results);
  const hit=n=>results.filter(r=>r.category!=="out_of_vocabulary"&&r.decisions[0]?.top5.slice(0,n).some(x=>norm(x)===norm(r.label))).length;
  return {known,correct,wrong,abstain,unknown,falseAccept,duplicates,macroRecall,top1:hit(1),top5:hit(5),
    noClassification:results.filter(r=>!r.decisions.length&&r.category!=="out_of_vocabulary").length};
}
function reason(r) {
  if(r.browser==="correct"||r.browser==="rejected")return r.browser;
  const labels=r.decisions.filter(rules.strict).map(d=>d.best);
  if(outcome(r,labels)!==r.browser) return "timing-or-replay-disagreement";
  if(labels.length)return r.browser;
  if(!r.frames)return "no-frame";
  if(!r.hands)return "no-hand";
  if(!r.signing)return "no-start-evidence";
  if(!r.decisions.length)return r.hands<3?"sparse":r.resets?"interruption-associated":r.tooShort?"too-short":"no-assigned-segment";
  const hit=r.decisions.find(d=>norm(d.best)===norm(r.label));
  return hit?"correct-rejected-"+hit.reason:"wrong-ranking-rejected";
}
const rows=all.control.map(r=>({...r,stage:reason(r)}));
const summary=Object.fromEntries(variants.map(k=>[k,score(all[k],rules.strict)]));
const eligible=rows.filter(r=>r.signer.startsWith("v21-"));
const policies=Object.fromEntries(Object.entries(rules).filter(([k])=>bank||["strict","balanced","margin","separation"].includes(k))
  .map(([k,fn])=>[k,score(eligible,fn)]));
const riskCoverage=[0,0.02,0.05,0.1,0.15,0.2,0.3,0.5].map(min=>{
  const m=score(rows,d=>d.strict&&d.separation>=min);
  return {min,coverage:(m.correct+m.wrong)/m.known,risk:m.correct+m.wrong?m.wrong/(m.correct+m.wrong):null,far:m.falseAccept/m.unknown};
});
const stages=tally(rows.map(r=>r.stage));
const interpolation=rows.flatMap(r=>r.decisions.map(d=>d.hands-d.observed));
const report={summary,policies,stages,riskCoverage,tracking,events,interpolation:{n:interpolation.length,
  increased:interpolation.filter(x=>x>0).length,median:quantile(interpolation,0.5),max:Math.max(...interpolation)},rows,
  variantOutcomes:Object.fromEntries(variants.map(k=>[k,all[k].map(r=>outcome(r,r.decisions.filter(rules.strict).map(x=>x.best)))]))};
console.table(summary);
console.log(stages);
save(output,report);
await close();
