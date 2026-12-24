// Replay landmark streams through the complete recognition worker (its message protocol, queue, expiry, segmenter and
// decoder) on a virtual clock, with the real model and a chosen inference time.
//        [--v4]: --model holds a V4 model (55-point input, policy.json)
//        [--segments PREFIX]: run no model; write the frames of every sign the worker closes and the time its answer would appear, so that
//        many models and policies can be compared on exactly the worker's own cuts (engine-v4/bench/segments.py)
//   node engine-v3/bench/run-worker.mjs PREFIX OUT.json --native DIR [--root REPO] [--model DIR] [--ms PER_WINDOW] [--load MS]
//        [--continuous true|false] [--stall PERIOD,LENGTH] [--both-hands] [--fps N] [--part K/N]   (streams with index % N == K, to run in parallel)
// --root points at another checkout (for example main) to compare worker versions on identical input.
// Suggestions are written as score_streams.py events ("phrase" kind: the worker has already applied every gate).
import { createRequire } from "node:module";
import { openSync, readFileSync, readSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { build } from "esbuild";
import { signingHand } from "../web/hands.mjs";
import { decide } from "../web/decision.mjs";
import { N_POINTS, prepareClip, TMAX } from "../web/preprocess.mjs";
import { prepareInput } from "../../engine-v4/web/runtime.mjs";

const args = process.argv.slice(2);
const option = (name, fallback) => (args.includes(name) ? args[args.indexOf(name) + 1] : fallback);
const [prefix, out] = args, root = resolve(option("--root", ".")), dir = option("--model", "public/models/asl-v31");
const MS = Number(option("--ms", 20)), LOAD = Number(option("--load", 0)), STALL = option("--stall", "").split(",").map(Number);
const FPS = Number(option("--fps", 0)); // analyse at most this many frames per second, as a slow device does
const V4 = args.includes("--v4");
const BOTH = args.includes("--both-hands"); // V3.1 before sprint 02: do not mask the hand that is not signing
const [part, parts] = option("--part", "0/1").split("/").map(Number);
const continuous = option("--continuous", "");
const ort = createRequire(`${resolve(option("--native", process.env.ORT_NATIVE))}/`)("onnxruntime-node");
const SEG = option("--segments", ""), cuts = [], cutFrames = []; let current = 0, began = 0;
const session = await ort.InferenceSession.create(`${dir}/model.onnx`, { intraOpNumThreads: 1, interOpNumThreads: 1 });
const meta = JSON.parse(readFileSync(`${dir}/meta.json`, "utf8"));
meta.policy = JSON.parse(readFileSync(`${dir}/${V4 ? "policy" : "policy-strict"}.json`, "utf8"));
meta.prototypes = new Float32Array(Uint8Array.from(Buffer.from(meta.prototypes_b64, "base64")).buffer);

let clock = 0, due = [];
const later = (ms, value) => new Promise(done => { due.push({ at: clock + ms, run: () => done(value) }); due.sort((a, b) => a.at - b.at); });
let computing = 0, idle = () => {};
/** Let promise chains run, and let real inference finish before the virtual clock moves. */
const settle = async () => { await new Promise(setImmediate); while (computing) { await new Promise(done => { idle = done; }); await new Promise(setImmediate); } };
async function advance(t) {
  await settle();
  while (due.length && due[0].at <= t) { const next = due.shift(); clock = Math.max(clock, next.at); next.run(); await settle(); }
  clock = t;
}
let failed;
async function classify(clip) {
  computing++;
  try { return await infer(clip); }
  catch (error) { failed ??= error; throw error; } // the worker would swallow it, and a broken run would look like a silent model
  finally { if (!--computing) idle(); }
}
/** The camera's shape for a clip4-3 model. A person's recordings can come from two cameras, so it is read from the sign being shown. */
function aspectNow() { const T = spec.streams[current].truth, t = clock - began; return (T.findLast(s => s.clip[0] <= t) ?? T[0]).aspect; }
async function infer(clip) {
  let input;
  if (V4) input = prepareInput(clip, meta.input.contract, aspectNow());
  else { const p = prepareClip(BOTH ? clip : signingHand(clip)); input = p && { x: [p.x, [1, TMAX, N_POINTS, 3]], valid: [p.valid, [1, TMAX, N_POINTS]], fmask: [p.fmask, [1, TMAX]] }; }
  if (!input) return null;
  const r = await session.run(Object.fromEntries(Object.entries(input).map(([k, [data, dims]]) => [k, new ort.Tensor("float32", data, dims)])));
  return decide(r.logits.data, r.embedding.data, meta);
}
let runs = 0;
globalThis.__bench = {
  warm: () => later(LOAD, MS),
  async recognize(clip, options) {
    const at = clock, d = SEG ? null : await classify(clip); runs++;
    await later(at + MS - clock);
    if (SEG) { cuts.push({ stream: current, t: clock, n: clip.length }); for (const f of clip) cutFrames.push(Float32Array.from(f.subarray(0, 165))); return null; }
    options.signal?.throwIfAborted();
    options.onDecision?.({ status: d.status, best: d.best, top3: [], pTop1: 0, pUnknown: 0, proto: 0, handFrames: 0, reason: "" });
    return d.status === "accepted" ? { label: d.label, text: d.label, confidence: d.scores.p_top1 } : null;
  },
  async score(clips) {
    const at = clock, result = []; runs++;
    for (const d of await Promise.all(clips.map(classify))) { result.push(d && { label: d.best, p: d.scores.p_top1, unknown: d.scores.p_unknown, proto: d.scores.proto_cos }); }
    await later(at + MS * clips.length - clock);
    return result;
  },
};
const runtime = `const b = globalThis.__bench;
export const warmAslV31Model = () => b.warm(), recognizeAslV31 = (c, o) => b.recognize(c, o), scoreAslV31Windows = c => b.score(c), aslV31Text = t => t;`;
const bundle = join(tmpdir(), `worker-${process.pid}.mjs`);
await build({ entryPoints: [join(root, "workers/recognition.worker.ts")], bundle: true, format: "esm", platform: "neutral", outfile: bundle, logLevel: "error",
  plugins: [{ name: "bench", setup(b) {
    b.onResolve({ filter: /asl-v31-runtime$/ }, () => ({ path: "runtime", namespace: "bench" }));
    b.onResolve({ filter: /^onnxruntime-web/ }, () => ({ path: "ort", namespace: "bench" }));
    b.onResolve({ filter: /^@\// }, a => b.resolve(`./${a.path.slice(2)}`, { resolveDir: root, kind: a.kind }));
    b.onLoad({ filter: /.*/, namespace: "bench" }, a => ({ contents: a.path === "runtime" ? runtime : "export const env = { wasm: {} }, InferenceSession = {}, Tensor = {};" }));
  } }] });
Object.defineProperty(performance, "now", { value: () => clock });
const posted = [];
globalThis.self = { postMessage: message => posted.push(message) };
globalThis.Worker = class { postMessage() {} terminate() {} };
await import(pathToFileURL(bundle)); rmSync(bundle);

const spec = JSON.parse(readFileSync(`${prefix}.json`, "utf8")), fd = openSync(`${prefix}.bin`, "r"), W = N_POINTS * 3;
const second = readSecond(); // per frame: 1 + the slot of a second hand that shared the first one's label; the shipped tracker drops it, V4 needs it
function readSecond() { try { return readFileSync(`${prefix}.second`); } catch { return null; } }
const events = [], totals = {};
for (const [index, stream] of spec.streams.entries()) {
  if (index % parts !== part) continue;
  const data = Buffer.alloc(stream.n * W * 4); readSync(fd, data, 0, data.length, stream.offset * W * 4);
  const base = clock + 60000; current = index; began = base + 1000; const cut0 = cuts.length;
  await advance(base);
  await self.onmessage({ data: { type: "templates", language: "asl", templates: [], session: index, aslEngine: "v3.1", diagnostics: true,
    ...(continuous ? { aslContinuous: continuous === "true" } : {}) } });
  let last;
  const drain = () => { for (const m of posted.splice(0)) {
    if (m.type === "suggestion") events.push({ stream: index, t: clock - base - 1000, kind: "phrase", best: m.gloss, p: m.confidence, continuous: Boolean(m.continuous) });
    if (m.diagnostics) last = m.diagnostics;
  } };
  // Two seconds without a person first, so that the model is requested as it is in the app before the first sign.
  const blank = () => new Float32Array(W).fill(NaN);
  const frames = LOAD ? [] : Array.from({ length: 12 }, (_, k) => [k * 66 - 900, blank()]);
  for (let k = 0; k < stream.n; k++) frames.push([stream.t[k], new Float32Array(data.buffer, data.byteOffset + k * W * 4, W)]);
  if (second && !V4) for (let k = 0; k < stream.n; k++) { const q = second[stream.offset + k]; if (q) new Float32Array(data.buffer, data.byteOffset + k * W * 4, W).fill(NaN, (q - 1) * 63, q * 63); }
  let analysed = -Infinity;
  for (const [t, f] of frames) {
    if (FPS && t - analysed < 1000 / FPS - 34) continue;
    analysed = t;
    if (STALL.length === 2 && (t + 1000) % STALL[0] < STALL[1]) continue;
    await advance(base + 1000 + t); drain();
    const hand = Number.isFinite(f[0]) || Number.isFinite(f[63]);
    await self.onmessage({ data: { type: "frame", session: index, frameId: 1, frame: { timestamp: clock, aslV3Features: f, pose: [], face: [],
      hands: hand ? [{ handedness: "Right", gesture: "None", gestureScore: 0, landmarks: [] }] : [] } } });
    await settle(); drain();
  }
  await advance(clock + 5000); drain();
  for (const c of cuts.slice(cut0)) c.t -= base + 1000;
  for (const [k, v] of Object.entries(last ?? {})) if (typeof v === "number") totals[k] = k === "queuePeak" ? Math.max(totals[k] ?? 0, v) : (totals[k] ?? 0) + v;
}
if (failed) { console.error(failed); process.exit(1); }
if (SEG) { writeFileSync(`${SEG}.json`, JSON.stringify(cuts)); writeFileSync(`${SEG}.bin`, Buffer.concat(cutFrames.map(f => Buffer.from(f.buffer)))); }
writeFileSync(out, JSON.stringify({ prefix, root, ms: MS, load: LOAD, stats: totals, events }));
console.log(JSON.stringify({ events: events.length, runs, resets: totals.trackingResets, stale: totals.suggestionsStale, skipped: totals.segmentsSkipped, dropped: totals.phraseBatchesDropped, phrases: totals.phrases }));
process.exit(0);
