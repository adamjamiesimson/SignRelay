// Run landmark streams through the real segmenter, preprocessing, ONNX model and decision code.
//   node --experimental-strip-types engine-v3/bench/run-streams.mjs PREFIX OUT.json [--model DIR] [--segmenter JSON]
// Every classification is recorded with its scores (not only accepts), so score_streams.py can apply any policy.
// Emission time = boundary time + LATENCY_MS (measured classifier latency; queueing is tested separately).
import { readFileSync, writeFileSync, openSync, readSync } from "node:fs";
import * as ort from "onnxruntime-web";
import { softmax } from "../web/decision.mjs";
import { hasHand, N_POINTS, prepareClip, TMAX } from "../web/preprocess.mjs";
import { trackingGapLimit } from "../../lib/frame-timing.ts";
import { AslV31Segmenter } from "../../lib/asl-v31-segmenter.ts";

const args = process.argv.slice(2);
const option = (name, fallback) => (args.includes(name) ? args[args.indexOf(name) + 1] : fallback);
const [prefix, out] = args;
const dir = option("--model", "public/models/asl-v31");
const segmenterOptions = JSON.parse(option("--segmenter", "{}"));
const LATENCY_MS = Number(option("--latency", 50));
const meta = JSON.parse(readFileSync(`${dir}/meta.json`, "utf8"));
const C = meta.classes.length;
const prototypes = new Float32Array(Uint8Array.from(Buffer.from(meta.prototypes_b64, "base64")).buffer);
const T = meta.policy.temperature;
ort.env.wasm.numThreads = 1;
const session = await ort.InferenceSession.create(readFileSync(`${dir}/model.onnx`), { executionProviders: ["wasm"] });
const latency = [];

async function classify(clip) {
  const p = prepareClip(clip);
  if (!p) return null;
  const started = performance.now();
  const r = await session.run({ x: new ort.Tensor("float32", p.x, [1, TMAX, N_POINTS, 3]),
    valid: new ort.Tensor("float32", p.valid, [1, TMAX, N_POINTS]), fmask: new ort.Tensor("float32", p.fmask, [1, TMAX]) });
  latency.push(performance.now() - started);
  const emb = r.embedding.data, prob = softmax(Array.from(r.logits.data), T);
  const order = prob.slice(0, C).map((v, i) => [v, i]).sort((a, b) => b[0] - a[0]).slice(0, 5);
  const i = order[0][1], D = emb.length;
  let proto = 0;
  for (let k = 0; k < D; k++) proto += prototypes[i * D + k] * emb[k];
  return { best: meta.classes[i], p: order[0][0], p2: order[1][0], unk: prob[C], proto, hands: clip.filter(hasHand).length,
    frames: p.frames, top5: order.map(o => meta.classes[o[1]]) };
}

const spec = JSON.parse(readFileSync(`${prefix}.json`, "utf8"));
const fd = openSync(`${prefix}.bin`, "r"), W = N_POINTS * 3;
const events = [], stats = { opened: 0, completed: 0, capped: 0, tooFewHands: 0, resets: 0 };
for (const [index, stream] of spec.streams.entries()) {
  const data = Buffer.alloc(stream.n * W * 4);
  readSync(fd, data, 0, data.length, stream.offset * W * 4);
  const all = new Float32Array(data.buffer, data.byteOffset, stream.n * W);
  const segmenter = new AslV31Segmenter(segmenterOptions);
  const recent = [];
  for (let k = 0; k < stream.n; k++) {
    const t = stream.t[k] + 1000;
    if (recent.length && t - recent.at(-1).timestamp > trackingGapLimit([...recent.slice(-12), { timestamp: t }])) { segmenter.reset(); stats.resets++; }
    recent.push({ timestamp: t });
    if (recent.length > 120) recent.shift();
    const s = segmenter.observe(t, all.slice(k * W, (k + 1) * W));
    if (!s.clip) continue;
    const d = await classify(s.clip);
    if (d) events.push({ stream: index, t: t - 1000 + LATENCY_MS, kind: s.kind ?? "final", ...d });
  }
  for (const key of ["opened", "completed", "capped", "tooFewHands"]) stats[key] += segmenter.stats[key];
}
latency.sort((a, b) => a - b);
const q = v => latency[Math.min(latency.length - 1, Math.floor(latency.length * v))];
writeFileSync(out, JSON.stringify({ prefix, model: meta.model_sha256, segmenterOptions, stats,
  latency: { n: latency.length, p50: q(0.5), p95: q(0.95) }, events }));
console.log(JSON.stringify({ events: events.length, ...stats, p50: q(0.5)?.toFixed(1), p95: q(0.95)?.toFixed(1) }));
