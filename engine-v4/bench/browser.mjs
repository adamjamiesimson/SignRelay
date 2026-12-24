// Inference time and answer parity in real Chromium with the app's WebAssembly runtime.
//   node browser.mjs OUT.json CLIPS.bin NAME=DIR[:FILE] ...    CLIPS.bin: float32 frames [n,165] of one or more clips, CLIPS.json: frame counts (parity.py)
// A V4 directory holds model.onnx, meta.json, policy.json; NAME=v31:DIR[:FILE] times a V3.1 file with its own input step.
import { createServer } from "node:http";
import { createRequire } from "node:module";
import { readFileSync, writeFileSync } from "node:fs";
import { cpus } from "node:os";
import { extname, resolve } from "node:path";
const [out, clips, ...systems] = process.argv.slice(2), root = resolve("."), files = {}, require = createRequire(import.meta.url), { chromium } = require("playwright");
const ortDir = resolve(require.resolve("onnxruntime-web"), ".."), type = { ".mjs": "text/javascript", ".js": "text/javascript", ".wasm": "application/wasm", ".html": "text/html", ".json": "application/json" };
files["/clips.raw"] = `${clips}.raw`; files["/clips.json"] = `${clips}.json`;
const specs = systems.map(s => { const [name, rest] = s.split("="), old = rest.startsWith("v31:"), [dir, file = "model.onnx"] = rest.replace("v31:", "").split(":"); for (const f of [file, "meta.json"]) files[`/m/${name}/${f}`] = resolve(dir, f); return { name, file, old }; });
const server = createServer((q, r) => {
  const p = new URL(q.url, "http://x").pathname; let f = files[p] ?? (p.startsWith("/ort/") ? `${ortDir}/${p.slice(5)}` : p.startsWith("/engine-v") && !p.includes("..") ? root + p : null);
  try { const b = p === "/" ? Buffer.from("<!doctype html><title>bench</title>") : readFileSync(f); r.writeHead(200, { "content-type": p === "/" ? "text/html" : type[extname(f)] ?? "application/octet-stream", "cross-origin-opener-policy": "same-origin", "cross-origin-embedder-policy": "require-corp" }); r.end(b); } catch { r.writeHead(404); r.end(); }
}).listen(0, "127.0.0.1"); await new Promise(d => server.once("listening", d));
const browser = await chromium.launch(), report = { cpu: cpus()[0].model, cores: cpus().length, browser: browser.version(), runs: [] };
for (const threads of [1, 4]) for (const slow of [1, 4]) for (const s of specs) {
  const page = await browser.newPage(); await page.goto(`http://127.0.0.1:${server.address().port}/`);
  if (slow > 1) await (await page.context().newCDPSession(page)).send("Emulation.setCPUThrottlingRate", { rate: slow });
  const r = await page.evaluate(async ({ s, threads }) => {
    const ort = await import("/ort/ort.wasm.min.mjs"), pre = await import("/engine-v3/web/preprocess.mjs"), { signingHand } = await import("/engine-v3/web/hands.mjs"), v4 = await import("/engine-v4/web/runtime.mjs"), contract = (await (await fetch(`/m/${s.name}/meta.json`)).json()).input?.contract; ort.env.wasm.numThreads = threads; ort.env.wasm.wasmPaths = "/ort/";
    const get = async u => (await fetch(u)).arrayBuffer(), lens = await (await fetch("/clips.json")).json(), raw = new Float32Array(await get("/clips.raw")), bytes = new Uint8Array(await get(`/m/${s.name}/${s.file}`)), t0 = performance.now(), session = await ort.InferenceSession.create(bytes, { executionProviders: ["wasm"], graphOptimizationLevel: "all" }), load = performance.now() - t0, prep = [], run = [], best = []; let at = 0;
    for (const n of lens.slice(0, 60)) {
      const frames = Array.from({ length: n }, (_, t) => { const f = new Float32Array(258).fill(NaN); f.set(raw.subarray((at + t) * 165, (at + t + 1) * 165)); return f; }); at += n;
      const a = performance.now(); let input;
      if (s.old) { const p = pre.prepareClip(signingHand(frames)); input = p && { x: [p.x, [1, 48, 86, 3]], valid: [p.valid, [1, 48, 86]], fmask: [p.fmask, [1, 48]] }; } else input = v4.prepareInput(frames, contract, .75);
      const b = performance.now(); if (!input) continue;
      const o = await session.run(Object.fromEntries(Object.entries(input).map(([k, [data, dims]]) => [k, new ort.Tensor("float32", data, dims)]))); run.push(performance.now() - b); prep.push(b - a); const l = o.logits.data; best.push(l.indexOf(Math.max(...l)));
    }
    const q = (v, f) => { const w = [...v].sort((x, y) => x - y); return Math.round(w[Math.floor((w.length - 1) * f)] * 10) / 10; }, w = run.slice(5); return { bytes: bytes.length, load_ms: Math.round(load), prepare_ms: q(prep.slice(5), .5), median_ms: q(w, .5), p95_ms: q(w, .95), clips: w.length, best };
  }, { s, threads }); report.runs.push({ name: s.name, threads, cpu_slowdown: slow, ...r }); console.log(s.name, "threads", threads, "slowdown", slow, r.bytes, "bytes, load", r.load_ms, "ms, median", r.median_ms, "ms, p95", r.p95_ms, "ms"); await page.close();
}
const first = {}; for (const r of report.runs) { first[r.name] ??= r.best; r.same_answers = r.best.every((b, i) => b === first[r.name][i]); delete r.best; }
await browser.close(); server.close(); writeFileSync(out, JSON.stringify(report, null, 1));
