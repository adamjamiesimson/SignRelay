// Research only. The deployed metadata, vocabulary, preprocessing and policy remain frozen.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createHash } from "node:crypto";
import * as ort from "onnxruntime-web";
import { decide } from "../engine-v3/web/decision.mjs";
import { hasHand, N_POINTS, prepareClip, TMAX } from "../engine-v3/web/preprocess.mjs";
import { ASL_V31_ASSET_PINS } from "../lib/asl-v31-assets.mjs";
import { read } from "./score.mjs";

const pinned = file => {
  const data=readFileSync("public/models/asl-v31/"+file);
  assert.equal(createHash("sha256").update(data).digest("hex"), ASL_V31_ASSET_PINS[file].sha256);
  return file.endsWith("json") ? JSON.parse(data) : data;
};
const meta=pinned("meta.json"), policy=pinned("policy-strict.json"), balanced=pinned("policy-balanced.json");
const prototypes=new Float32Array(Uint8Array.from(Buffer.from(meta.prototypes_b64,"base64")).buffer);
assert.equal(meta.classes.length,523);
const dot=(a,b)=>a.reduce((s,x,i)=>s+x*b[i],0);
const cosine=(a,b)=>dot(a,b)/Math.sqrt(Math.max(1e-12,dot(a,a)*dot(b,b)));
ort.env.wasm.numThreads=1;
const session=await ort.InferenceSession.create(pinned("model.onnx"),{executionProviders:["wasm"]});
export const close=()=>session.release();
export async function encode(frames) {
  const prep=prepareClip(frames);
  if (!prep) return null;
  const inputs={
    x:new ort.Tensor("float32",prep.x,[1,TMAX,N_POINTS,3]),
    valid:new ort.Tensor("float32",prep.valid,[1,TMAX,N_POINTS]),
    fmask:new ort.Tensor("float32",prep.fmask,[1,TMAX])
  };
  let result;
  try {
    result=await session.run(inputs);
    const emb=result.embedding.data.slice(), logits=result.logits.data;
    assert(emb.every(Number.isFinite)&&logits.every(Number.isFinite));
    const decision=decide(logits,emb,{classes:meta.classes,policy,prototypes});
    const b=decide(logits,emb,{classes:meta.classes,policy:balanced,prototypes});
    const {p_top1:p,proto_cos:sim,p_unknown:unknown,margin}=decision.scores;
    const hands=frames.filter(hasHand).length;
    let other=-Infinity;
    for(let j=0;j<meta.classes.length;j++) if(j!==decision.index)
      other=Math.max(other,dot(emb,prototypes.subarray(j*384,(j+1)*384)));
    const reason=hands<policy.min_hand_frames?"hands":unknown>=policy.max_unknown?"unknown":
      p<policy.min_top1?"probability":sim<policy.min_proto?"prototype":"accepted";
    const strict=hands>=policy.min_hand_frames && decision.status==="accepted";
    assert.equal(strict,reason==="accepted");
    return {emb,best:decision.best,top5:decision.top5.map(t=>t.label),p,unknown,margin,sim,
      separation:sim-other,hands,reason,strict,balanced:hands>=policy.min_hand_frames&&b.status==="accepted"};
  } finally {
    for(const t of [...Object.values(inputs),...Object.values(result??{})]) t.dispose();
  }
}
export const features=f=>Float32Array.from(f,v=>v===null?NaN:v);
export function trainingBank() {
  const data=read("work/bank.json");
  return data.map(x=>({...x,emb:Float32Array.from(x.emb)}));
}
// Compete against each hard negative and its concept centroid. No signs are added or relabelled.
export function rejector(bank) {
  const centers=Object.values(Object.groupBy(bank,x=>x.label)).map(group=>
    Float32Array.from(group[0].emb,(_,i)=>group.reduce((s,x)=>s+x.emb[i],0)/group.length));
  return d=>{
    const {emb,...safe}=d;
    const nearest=Math.max(...bank.map(x=>cosine(emb,x.emb)));
    const centroid=Math.max(...centers.map(x=>cosine(emb,x)));
    return {...safe,nearest,centroid};
  };
}
export const rules={
  strict:d=>d.strict,
  balanced:d=>d.balanced,
  margin:d=>d.strict&&d.margin>=0.9,
  separation:d=>d.strict&&d.separation>=0.1,
  centroid:d=>d.strict&&d.sim-d.centroid>=0.05,
  exemplars:d=>d.strict&&d.sim-d.nearest>=0.05,
  combined:d=>d.strict&&d.sim-Math.max(d.centroid,d.nearest)>=0.05&&d.separation>=0.1
};
