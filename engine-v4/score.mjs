// Recount suggestions from emission timestamps. No hand or pose coordinates are written.
import assert from "node:assert/strict";
import { readFileSync, writeFileSync } from "node:fs";
import { pathToFileURL } from "node:url";

export const read = path => JSON.parse(readFileSync(path,"utf8"));
export const save = (path, data) => writeFileSync(path, JSON.stringify(data, null, 1)+"\n");
export const reels = ["shared","broad","A","B"];
export const reference = key => read("docs/sprint-2026-11-23/evidence/replay/cand-"+key+".json");
const group = (items, by) => Object.groupBy(items, by);
export const quantile = (xs,q) => xs.length ? [...xs].sort((a,b)=>a-b)[Math.ceil(q*xs.length)-1] : null;
export const percentiles = xs => [quantile(xs,0.5),quantile(xs,0.95)];
function rate(n,d) {
  if (!d) return null;
  const p=n/d, z=1.959964, mid=p+z*z/(2*d), radius=z*Math.sqrt((p*(1-p)+z*z/(4*d))/d);
  return {n,d,p, wilson95:[-1,1].map(sign=>Math.max(0, Math.min(1,(mid+sign*radius)/(1+z*z/d))))};
}
export const norm = label => label.replaceAll("-"," ").trim().toUpperCase();
export function outcome(row, labels) {
  if (row.category==="out_of_vocabulary") return labels.length?"false-accept":"rejected";
  return !labels.length?"abstained":labels.some(x=>norm(x)!==norm(row.label))?"wrong":"correct";
}
export function signer(r) {
  if(r.source.includes("/game/val/")) return "v21-"+r.source.split("/").at(-1).split("-")[0];
  return "v10-"+r.trial_id.split("-").at(-1).replace("gtsignstudy","");
}
function count(rows) {
  const g=group(rows,r=>r.outcome), n=k=>g[k]?.length??0;
  const c=n("correct"), w=n("wrong"), a=n("abstained"), f=n("false-accept"), u=f+n("rejected");
  return {known:c+w+a,correct:c,wrong:w,abstain:a,unknown:u,falseAccept:f,
    duplicates:rows.reduce((s,r)=>s+Math.max(0,r.labels.length-1),0)};
}
export function metrics(rows) {
  const c=count(rows), aggregate=key=>Object.fromEntries(Object.entries(group(rows,r=>r[key])).map(([k,g])=>[k,count(g)]));
  const perClass=aggregate("label"), covered=Object.values(perClass).filter(x=>x.known);
  return {...c, correctRate:rate(c.correct,c.known), wrongRate:rate(c.wrong,c.known), abstention:rate(c.abstain,c.known),
    precision:rate(c.correct,c.correct+c.wrong), precisionIncludingUnknown:rate(c.correct,c.correct+c.wrong+c.falseAccept),
    far:rate(c.falseAccept,c.unknown), macroRecall:covered.length?covered.reduce((sum,x)=>sum+x.correct/x.known,0)/covered.length:null,
    perClass,perSigner:aggregate("signer"),perReel:aggregate("reel"),
    confusion:Object.fromEntries(Object.entries(group(rows,r=>r.label+" -> "+(r.labels.join("+")||"∅"))).map(([k,v])=>[k,v.length]))};
}
export function audit(key,run) {
  const ref=reference(key).intervals;
  assert.equal(run.intervals.length,ref.length);
  const offset=run.intervals[0].start-ref[0].start;
  const events=[...run.intervals.flatMap(x=>x.events),...run.idleEvents].filter(x=>x.status==="accepted");
  const buckets=ref.map(()=>[]), idle=[];
  for(const event of events){
    assert(Number.isFinite(event.anchor));
    const i=ref.findIndex(x=>event.anchor>=offset+x.start-0.10 && event.anchor<=offset+x.end+0.85);
    (buckets[i]??idle).push(event);
  }
  const rows=ref.map((r,i)=>{
    const t=run.intervals[i];
    for(const k of ["sha256","label","category","trial_id"]) assert.equal(t[k],r[k]);
    for(const k of ["start","end"]) assert(Math.abs(t[k]-r[k]-offset)<1e-5,key+" duration mismatch "+r.trial_id);
    const labels=buckets[i].map(x=>x.label);
    assert.equal(outcome(r,labels),t.outcome);
    const stats=run.tracking.perSign[i];
    assert.equal(stats.trial_id,r.trial_id);
    return {reel:key,signer:signer(r),label:r.label,...stats,outcome:t.outcome,labels,
      emissionMs:buckets[i].map(e=>Math.round(1000*(e.anchor-t.end)))};
  });
  return {rows,detail:{revision:run.applicationRevision,browser:run.browser,hash:run.reel_sha256,model:run.modelHash,
    tracker:run.trackerHash,offset,startup:run.startupMs,fps:run.tracking.analysedOrForwardedFps,
    signingFps:rows.reduce((s,r)=>s+r.observations,0)/ref.reduce((s,r)=>s+r.end-r.start,0),
    idle:idle.length,stages:run.stages,heap:run.mainThreadJsHeapBytes,errors:run.runtimeErrors,
    browserErrors:run.browserErrors,transcript:run.transcriptEntries,speech:run.spoken.length,
    stopped:run.tracksStopped,external:run.outboundRequests.length}};
}
if(process.argv[1] && import.meta.url===pathToFileURL(process.argv[1]).href){
  const [prefix,dest,...keys]=process.argv.slice(2);
  const runs=Object.fromEntries((keys.length?keys:reels).map(k=>[k,audit(k,prefix==="historical"?reference(k):read(prefix+"-"+k+".json"))]));
  const rows=Object.values(runs).flatMap(x=>x.rows);
  const result={...metrics(rows),emissionMsP50P95:percentiles(rows.flatMap(r=>r.emissionMs)),
    details:Object.fromEntries(Object.entries(runs).map(([k,v])=>[k,v.detail])),rows};
  console.log(count(rows),result.emissionMsP50P95);
  save(dest,result);
}
