// Run landmark streams through the real segmenter, preprocessing, ONNX model and decision code.
//   node --experimental-strip-types engine-v3/bench/run-streams.mjs PREFIX OUT.json [--model DIR] [--segmenter JSON] [--phrases JSON]
// Every classification is recorded with its scores (not only accepts), so score_streams.py can apply any policy.
// Set --native DIR (or ORT_NATIVE) for speed. Emission time = boundary time + LATENCY_MS (measured classifier latency; queueing is tested separately).
import { existsSync, readFileSync, writeFileSync, openSync, readSync } from "node:fs";
import { createRequire } from "node:module";
import * as web from "onnxruntime-web";
import { softmax } from "../web/decision.mjs";
import { signingHand } from "../web/hands.mjs";
import { hasHand, N_POINTS, prepareClip, TMAX } from "../web/preprocess.mjs";
import { MAX_TRACKING_GAP_MS, trackingGapLimit } from "../../lib/frame-timing.ts";
import { AslV31Segmenter } from "../../lib/asl-v31-segmenter.ts";
import { AslPhraseDecoder, AslPhraseSegmenter, PHRASE_DEFAULTS } from "../../lib/asl-phrase-decoder.ts";

const args = process.argv.slice(2);
const option = (name, fallback) => (args.includes(name) ? args[args.indexOf(name) + 1] : fallback);
const [prefix, out] = args;
const dir = option("--model", "public/models/asl-v31");
const sweep = args.includes("--sweep") ? JSON.parse(readFileSync(option("--sweep"), "utf8")) : null; // [{...PhraseOptions}]
const segmenterOptions = JSON.parse(option("--segmenter", "{}"));
const phrases = args.includes("--phrases") ? { ...PHRASE_DEFAULTS, ...JSON.parse(option("--phrases")) } : null;
const GAP_MS = Number(option("--gap", MAX_TRACKING_GAP_MS)); // 0 = the limit used before sprint 02
const STALL = option("--stall", ""); // "PERIOD,LENGTH": lose LENGTH ms of frames every PERIOD ms, as when a device pauses
const [stallEvery, stallFor] = STALL ? STALL.split(",").map(Number) : [Infinity, 0];
const [part, parts] = option("--part", "0/1").split("/").map(Number); // streams with index % N == K, to run in parallel
const BOTH = args.includes("--both-hands"); // V3.1 before sprint 02: do not mask the hand that is not signing
const LATENCY_MS = Number(option("--latency", 50));
const meta = JSON.parse(readFileSync(`${dir}/meta.json`, "utf8"));
const C = meta.classes.length;
const prototypes = new Float32Array(Uint8Array.from(Buffer.from(meta.prototypes_b64, "base64")).buffer);
const T = meta.policy.temperature;
// Native ONNX Runtime (a directory holding onnxruntime-node) gives the same scores several times faster; latency needs WASM.
const native = option("--native", process.env.ORT_NATIVE ?? "");
const ort = native ? createRequire(`${native}/`)("onnxruntime-node") : web;
if (!native) ort.env.wasm.numThreads = 1;
const session = await ort.InferenceSession.create(native ? `${dir}/model.onnx` : readFileSync(`${dir}/model.onnx`),
  native ? { intraOpNumThreads: 1, interOpNumThreads: 1 } : { executionProviders: ["wasm"] });
const latency = [];

async function classify(clip) {
  const p = prepareClip(BOTH ? clip : signingHand(clip));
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

// Window scores depend only on the model, stream, end time and length, so decoding rules can be swept without the model.
const cacheFile = option("--cache", "");
const cache = new Map(cacheFile && existsSync(cacheFile) ? JSON.parse(readFileSync(cacheFile, "utf8")) : []);
const known = cache.size;
async function scored(key, clip) {
  if (!cache.has(key)) cache.set(key, await classify(clip));
  return cache.get(key);
}

const spec = JSON.parse(readFileSync(`${prefix}.json`, "utf8"));
const fd = openSync(`${prefix}.bin`, "r"), W = N_POINTS * 3;
const loaded = spec.streams.map(stream => {
  const data = Buffer.alloc(stream.n * W * 4);
  readSync(fd, data, 0, data.length, stream.offset * W * 4);
  return Array.from({ length: stream.n }, (_, k) => new Float32Array(data.buffer, data.byteOffset + k * W * 4, W));
});
async function replay(phrases) {
const events = [], stats = { opened: 0, completed: 0, capped: 0, tooFewHands: 0, resets: 0 };
for (const [index, stream] of spec.streams.entries()) {
  if (index % parts !== part) continue;
  const segmenter = phrases ? new AslPhraseSegmenter(phrases) : new AslV31Segmenter(segmenterOptions);
  const decoder = phrases && new AslPhraseDecoder(phrases);
  const recent = [];
  for (let k = 0; k < stream.n; k++) {
    const t = stream.t[k] + 1000;
    if (STALL && t % stallEvery < stallFor) continue;
    if (recent.length && t - recent.at(-1).timestamp > (GAP_MS || trackingGapLimit([...recent.slice(-12), { timestamp: t }]))) { segmenter.reset(); decoder?.reset(); stats.resets++; }
    recent.push({ timestamp: t });
    if (recent.length > 120) recent.shift();
    const s = segmenter.observe(t, loaded[index][k]);
    if (decoder) {
      const signs = [];
      if (s.windows) {
        const scores = [];
        for (const w of s.windows) { const d = await scored(`${index}:${Math.round(w.end)}:${w.frames}`, w.clip); scores.push(d && { label: d.best, p: d.p, unknown: d.unk, proto: d.proto }); }
        signs.push(...decoder.offer(s.phrase, s.windows, scores, s.release));
        segmenter.noteSigns(s.phrase, decoder.pending);
      } else if (s.release) signs.push(...decoder.offer(s.phrase, [], [], true));
      if (s.ended) signs.push(...decoder.finish(s.phrase));
      for (const sign of signs) events.push({ stream: index, t: t - 1000 + LATENCY_MS, kind: "phrase", best: sign.label, p: sign.confidence, start: sign.start - 1000, end: sign.end - 1000, support: sign.support });
    }
    if (!s.clip) continue;
    const d = await scored(`${index}:clip:${Math.round(t)}`, s.clip);
    if (d) events.push({ stream: index, t: t - 1000 + LATENCY_MS, kind: s.kind ?? "final", ...d });
  }
  for (const [key, n] of Object.entries(segmenter.stats)) stats[key] = (stats[key] ?? 0) + n;
}
return { events, stats };
}
const runs = [];
for (const p of sweep ?? [phrases]) runs.push({ phrases: p && { ...PHRASE_DEFAULTS, ...p }, ...(await replay(p && { ...PHRASE_DEFAULTS, ...p })) });
if (cacheFile && cache.size > known) writeFileSync(cacheFile, JSON.stringify([...cache]));
const { events, stats } = runs[0];
latency.sort((a, b) => a - b);
const q = v => latency[Math.min(latency.length - 1, Math.floor(latency.length * v))];
writeFileSync(out, JSON.stringify({ prefix, model: meta.model_sha256, segmenterOptions, stats,
  latency: { n: latency.length, p50: q(0.5), p95: q(0.95) }, events, ...(sweep ? { runs } : {}) }));
console.log(JSON.stringify({ events: events.length, ...stats, p50: q(0.5)?.toFixed(1), p95: q(0.95)?.toFixed(1) }));
