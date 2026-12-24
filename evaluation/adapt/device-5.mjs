/**
 * What each configuration costs in Chromium, on one processor core and on a quarter of one.   node evaluation/adapt/device-5.mjs OUT.json [--quick]
 * Same method as device.mjs: the browser is pinned to one core and stopped for part of every 20 ms. This imitates a slow device. It is NOT a phone test.
 * Hands are synthetic. Only time, memory and bytes are measured. Run npm run build:worker first, and nothing else beside it.
 */
import { readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { readFile } from "node:fs/promises";
import { createServer } from "node:http";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { extname, join, normalize } from "node:path";
import { gzipSync } from "node:zlib";

const { chromium } = createRequire(import.meta.url)("playwright"), quick = process.argv.includes("--quick"), core = process.env.CORE ?? "3";
const types = { ".js": "text/javascript", ".mjs": "text/javascript", ".wasm": "application/wasm" }, served = new Map();
const server = createServer(async (request, response) => {
  const path = new URL(request.url, "http://localhost").pathname;
  if (path === "/") { response.writeHead(200, { "content-type": "text/html" }); return response.end("<!doctype html><title>device</title>"); }
  try { const body = await readFile(join("public", normalize(path))); served.set(path, [body.length, gzipSync(body).length]); response.writeHead(200, { "content-type": types[extname(path)] ?? "application/octet-stream" }); response.end(body); }
  catch { response.writeHead(404); response.end(); }
}).listen(0, "127.0.0.1");
await new Promise(resolve => server.once("listening", resolve));

/** Runs in the page. */
async function measure({ configuration, sizes, turns }) {
  const clip = (seed, frames = 30) => Array.from({ length: frames }, (_, t) => {
    const f = new Float32Array(258).fill(NaN), put = (p, x, y) => { f[p * 3] = x; f[p * 3 + 1] = y; f[p * 3 + 2] = 0; };
    put(42, .5, .27); put(49, .6, .45); put(50, .4, .45);
    if (t > 2 && t < frames - 3) for (let j = 0; j < 21; j++) put(21 + j, .5 + Math.cos(t / 5 + seed) * .08 + (j % 5) * .01, .5 + Math.sin(t / 5 + seed) * .08 - Math.floor(j / 5) * .02);
    return f;
  });
  const packed = seed => { const data = new Int16Array(30 * 165).fill(-32768); clip(seed).forEach((f, t) => { for (let i = 0; i < 165; i++) if (Number.isFinite(f[i])) data[t * 165 + i] = Math.round(f[i] * 8192); }); return { frames: 30, durationMs: 1933, data }; };
  const middle = list => { const s = [...list].sort((a, b) => a - b); return { median: +s[s.length >> 1].toFixed(1), p95: +s[Math.floor(s.length * .95)].toFixed(1) }; };
  const worker = new Worker("/workers/adapt.worker.js", { type: "module" }), waiting = new Map(); let id = 0;
  worker.onmessage = ({ data }) => { const w = waiting.get(data.id); waiting.delete(data.id); if (data.error) w[1](new Error(data.error)); else w[0](data.result); };
  const call = (type, body = {}) => new Promise((ok, no) => { waiting.set(++id, [ok, no]); worker.postMessage({ type, id, ...body }); });
  const config = (signs, examples, from) => ({ language: "asl", enabled: true, signs: Array.from({ length: signs }, (_, i) => ({ id: `s${from}-${i}`, profileId: "p", language: "asl", label: `S${from}X${i}`, text: `S${i}`, kind: "community", movement: "auto", createdAt: 0, updatedAt: 0 })),
    examples: Array.from({ length: signs * examples }, (_, i) => ({ id: `${from}-${i}`, signId: `s${from}-${i % signs}`, createdAt: i, source: "teach", clip: packed(i / 7 + from), legacyRows: null, embedding: null, fingerprint: String(i), warnings: [] })) });
  await window.mark("before"); let at = performance.now(); const started = await call("start", { loadNetwork: true, configuration }); if (!started.network) throw new Error(started.problem);
  const out = { startMs: Math.round(performance.now() - at) }; at = performance.now(); await call("recognise", { clip: clip(0) }); out.firstAnswerMs = Math.round(performance.now() - at); await window.mark("started");
  out.sizes = [];
  for (const [n, [signs, examples]] of sizes.entries()) {
    at = performance.now(); let { state, upgrade } = await call("configure", { config: config(signs, examples, n) }); const row = { signs, examples };
    if (upgrade) { const t = performance.now(); ({ state } = await call("upgrade")); out.loadedWhenTaughtMs = Math.round(performance.now() - t); }
    while (state.pending) ({ state } = await call("backfill", { count: 8 }));
    row.moveMs = Math.round(performance.now() - at); row.msPerRecording = +(row.moveMs / signs / examples).toFixed(1); const times = [];
    for (let i = 0; i < turns; i++) { const t = performance.now(); await call("recognise", { clip: clip(i) }); times.push(performance.now() - t); }
    out.sizes.push({ ...row, answerMs: middle(times), model: state.name });
  }
  await window.mark("with signs"); worker.terminate(); return out;
}
const family = pid => { const ids = [pid]; for (let i = 0; i < ids.length; i++) try { ids.push(...readdirSync(`/proc/${ids[i]}/task`).flatMap(task => readFileSync(`/proc/${ids[i]}/task/${task}/children`, "utf8").trim().split(/\s+/).filter(Boolean))); } catch { /* gone */ } return [...new Set(ids)]; };
const pss = pid => family(pid).reduce((sum, id) => { try { return sum + +/Pss:\s+(\d+)/.exec(readFileSync(`/proc/${id}/smaps_rollup`, "utf8"))[1] / 1024; } catch { return sum; } }, 0);
async function run(share, args) {
  const launcher = join(tmpdir(), `adapt-device5-${process.pid}.sh`); writeFileSync(launcher, `#!/bin/sh\nexec taskset -c ${core} "${chromium.executablePath()}" "$@"\n`, { mode: 0o755 });
  const chrome = await chromium.launchServer({ executablePath: launcher }), browser = await chromium.connect(chrome.wsEndpoint()), pid = chrome.process().pid; let running = share < 1;
  try {
    const page = await browser.newPage(), memoryMb = {}; await page.exposeFunction("mark", name => { memoryMb[name] = Math.round(pss(pid)); }); await page.goto(`http://127.0.0.1:${server.address().port}/`);
    const signal = name => { for (const id of family(pid)) try { process.kill(+id, name); } catch { /* gone */ } }, wait = ms => new Promise(ok => setTimeout(ok, ms));
    const throttle = (async () => { let ran = 0, total = 0; while (running) { const start = performance.now(); signal("SIGCONT"); await wait(20 * share); const stop = performance.now(); signal("SIGSTOP"); await wait(20 * (1 - share)); ran += stop - start; total += performance.now() - start; } signal("SIGCONT"); return ran / total; })();
    const measured = await page.evaluate(measure, args).finally(() => { running = false; }), got = await throttle; return { ...(share < 1 ? { shareGiven: +got.toFixed(2) } : {}), ...measured, memoryMb };
  } finally { running = false; await browser.close(); await chrome.close(); rmSync(launcher, { force: true }); }
}
const result = { note: "Synthetic hands, restricted desktop processor. Not a phone.", configurations: {} };
for (const configuration of ["v31-adapt31", "v4l-adapt5", "v31-v4l-adapt5"]) {
  served.clear(); const row = result.configurations[configuration] = {};
  row["1 core"] = await run(1, { configuration, sizes: quick ? [[20, 3]] : [[20, 3], [100, 3], [250, 5]], turns: 40 });
  row.downloads = Object.fromEntries([...served].filter(([path]) => /models|adapt\.worker|ort-/.test(path)).map(([path, [bytes, gzip]]) => [path, { mb: +(bytes / 1e6).toFixed(2), gzipMb: +(gzip / 1e6).toFixed(2) }]));
  row["1/4 core"] = await run(.25, { configuration, sizes: [[20, 3]], turns: quick ? 10 : 30 }); console.log(configuration, JSON.stringify(row));
}
writeFileSync(process.argv[2], JSON.stringify(result, null, 1)); server.close(); process.exit(0);
