/**
 * The shipped Adapt worker in Chromium on restricted processors.   node evaluation/adapt/device.mjs OUT.json
 *
 * The browser is pinned to one core and stopped for part of every 20 ms, so it gets the whole core, 1/2, 1/4 or 1/8 of it.
 * Busy competitors are not enough: Linux favours short bursts of work. This imitates slow devices. It is NOT a phone test. Embeddings and landmarks are synthetic: only time and
 * memory are measured here, and neither depends on what the numbers mean. Build workers first.
 */
import { readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { readFile } from "node:fs/promises";
import { createRequire } from "node:module";
import { extname, join, normalize } from "node:path";

const { chromium } = createRequire(import.meta.url)("playwright");
const quick = process.argv.includes("--quick"), core = process.env.CORE ?? "3";
const types = { ".js": "text/javascript", ".mjs": "text/javascript", ".wasm": "application/wasm" };
const server = createServer(async (request, response) => {
  const path = new URL(request.url, "http://localhost").pathname;
  if (path === "/") { response.writeHead(200, { "content-type": "text/html" }); return response.end("<!doctype html><title>device</title>"); }
  try { const body = await readFile(join("public", normalize(path))); response.writeHead(200, { "content-type": types[extname(path)] ?? "application/octet-stream" }); response.end(body); }
  catch { response.writeHead(404); response.end(); }
}).listen(0, "127.0.0.1");
await new Promise(resolve => server.once("listening", resolve));

/** Runs in the page. */
async function measure({ sizes, turns, model }) {
  const clip = (seed, frames = 30) => Array.from({ length: frames }, (_, t) => {
    const f = new Float32Array(86 * 3).fill(NaN), put = (p, x, y) => { f[p * 3] = x; f[p * 3 + 1] = y; f[p * 3 + 2] = 0; };
    put(42, .5, .27); put(49, .6, .45); put(50, .4, .45);
    if (t > 2 && t < frames - 3) for (let j = 0; j < 21; j++) put(21 + j, .5 + Math.cos(t / 5 + seed) * .08 + (j % 5) * .01, .5 + Math.sin(t / 5 + seed) * .08 - Math.floor(j / 5) * .02);
    return f;
  });
  const packed = seed => { const data = new Int16Array(30 * 55 * 3).fill(-32768); clip(seed).forEach((f, t) => { for (let i = 0; i < 165; i++) if (Number.isFinite(f[i])) data[t * 165 + i] = Math.round(f[i] * 8192); }); return { frames: 30, durationMs: 1933, data }; };
  const vector = () => { const v = Float32Array.from({ length: 384 }, () => Math.random() - .5), n = Math.hypot(...v); return v.map(x => x / n); };
  const middle = list => { const s = [...list].sort((a, b) => a - b); return { median: +s[s.length >> 1].toFixed(1), p95: +s[Math.floor(s.length * .95)].toFixed(1) }; };
  const open = () => { const worker = new Worker("/workers/adapt.worker.js", { type: "module" }), waiting = new Map(); let id = 0;
    worker.onmessage = ({ data }) => { const w = waiting.get(data.id); waiting.delete(data.id); if (data.error) w[1](new Error(data.error)); else w[0](data.result); };
    return { worker, call: (type, body) => new Promise((ok, no) => { waiting.set(++id, [ok, no]); worker.postMessage({ type, id, ...body }); }) }; };
  const config = (signs, examples) => ({ language: "asl", enabled: true, signs: Array.from({ length: signs }, (_, i) => ({ id: `s${i}`, profileId: "p", language: "asl", label: `S${i}`, text: `S${i}`, kind: "community", movement: "auto", createdAt: 0, updatedAt: 0 })),
    examples: Array.from({ length: signs * examples }, (_, i) => ({ id: String(i), signId: `s${i % signs}`, createdAt: i, source: "teach", clip: packed(i % 40), legacyRows: null, embedding: { model, values: vector() }, fingerprint: String(i), warnings: [] })) });
  const at = performance.now(), { worker, call } = open(), started = await call("start", { loadNetwork: true }), startMs = Math.round(performance.now() - at), rows = [];
  if (!started.network) throw new Error(started.problem);
  const first = performance.now(); await call("recognise", { clip: clip(0) }); const firstAnswerMs = Math.round(performance.now() - first);
  for (let i = 0; i < 40; i++) await call("recognise", { clip: clip(i) }); // compile everything first, so that it isn't charged to the smallest vocabulary
  for (const [signs, examples] of sizes) {
    const c = config(signs, examples), t0 = performance.now(); await call("configure", { config: c }); const configureMs = Math.round(performance.now() - t0), times = [];
    for (let i = 0; i < turns; i++) { const t = performance.now(); await call("recognise", { clip: clip(i) }); times.push(performance.now() - t); }
    rows.push({ signs, examples, configureMs, answerMs: middle(times) });
  }
  // How long the page itself is blocked while the worker is busy.
  let longest = 0, last = performance.now(); const timer = setInterval(() => { longest = Math.max(longest, performance.now() - last - 10); last = performance.now(); }, 10);
  await Promise.all(Array.from({ length: 10 }, (_, i) => call("recognise", { clip: clip(i) }))); clearInterval(timer); worker.terminate();
  return { startMs, firstAnswerMs, sizes: rows, longestPagePauseMs: Math.round(longest) };
}
/** Long sessions and repeated starts: does memory grow or answering slow down? */
async function endurance({ answers, restarts, model }) {
  void model; const clip = seed => Array.from({ length: 30 }, (_, t) => { const f = new Float32Array(258).fill(NaN); for (let j = 0; j < 21; j++) { f[(21 + j) * 3] = .5 + Math.cos(t / 5 + seed) * .08 + (j % 5) * .01; f[(21 + j) * 3 + 1] = .5 + Math.sin(t / 5) * .08; f[(21 + j) * 3 + 2] = 0; } f[147] = .6; f[148] = .45; f[149] = 0; f[150] = .4; f[151] = .45; f[152] = 0; return f; });
  const open = async () => { const worker = new Worker("/workers/adapt.worker.js", { type: "module" }); let id = 0; const call = (type, body) => new Promise(ok => { worker.onmessage = ({ data }) => ok(data); worker.postMessage({ type, id: ++id, ...body }); }); await call("start", { loadNetwork: true }); return { worker, call }; };
  await window.mark("before"); const one = await open(); await window.mark("one worker"); const times = [];
  for (let i = 0; i < answers; i++) { const t = performance.now(); await one.call("recognise", { clip: clip(i) }); times.push(performance.now() - t); if (i === 50) await window.mark("after 50 answers"); }
  await window.mark(`after ${answers} answers`); one.worker.terminate(); const middle = list => +[...list].sort((a, b) => a - b)[list.length >> 1].toFixed(1);
  for (let i = 0; i < restarts; i++) { const next = await open(); await next.call("recognise", { clip: clip(i) }); next.worker.terminate(); }
  await new Promise(ok => setTimeout(ok, 1500)); await window.mark(`after ${restarts} restarts`);
  return { firstHundredMs: middle(times.slice(0, 100)), lastHundredMs: middle(times.slice(-100)) };
}

const model = /"(asl-v3\.1:[0-9a-f]+)"/.exec(readFileSync("public/workers/adapt.worker.js", "utf8"))?.[1] ?? `asl-v3.1:${/"model\.onnx":\s*\{[^}]*sha256:\s*"([0-9a-f]{12})/.exec(readFileSync("public/workers/adapt.worker.js", "utf8"))?.[1]}`;
const family = pid => { const ids = [pid]; for (let i = 0; i < ids.length; i++) try { ids.push(...readdirSync(`/proc/${ids[i]}/task`).flatMap(task => readFileSync(`/proc/${ids[i]}/task/${task}/children`, "utf8").trim().split(/\s+/).filter(Boolean))); } catch { /* gone */ } return [...new Set(ids)]; };
const rss = pid => { const ids = family(pid);
  return ids.reduce((sum, id) => { try { return sum + +/Pss:\s+(\d+)/.exec(readFileSync(`/proc/${id}/smaps_rollup`, "utf8"))[1] / 1024; } catch { return sum; } }, 0); };
async function withBrowser(share, script, args) {
  // The launcher starts under taskset, so every browser process inherits the one core. Pinning a running browser misses its page processes.
  const launcher = join(tmpdir(), `adapt-device-${process.pid}.sh`); writeFileSync(launcher, `#!/bin/sh\nexec taskset -c ${core} "${chromium.executablePath()}" "$@"\n`, { mode: 0o755 });
  const chrome = await chromium.launchServer({ executablePath: launcher }), browser = await chromium.connect(chrome.wsEndpoint()), all = () => family(chrome.process().pid);
  let running = share < 1;
  try {
    const page = await browser.newPage(), memory = {}; await page.exposeFunction("mark", name => { memory[name] = Math.round(rss(chrome.process().pid)); });
    const loose = all().filter(id => { try { return /Cpus_allowed_list:\s+(\S+)/.exec(readFileSync(`/proc/${id}/status`, "utf8"))[1] !== core; } catch { return false; } });
    if (loose.length) throw new Error(`${loose.length} browser processes are not pinned`);
    await page.goto(`http://127.0.0.1:${server.address().port}/`);
    const signal = name => { for (const id of all()) try { process.kill(+id, name); } catch { /* gone */ } }, wait = ms => new Promise(ok => setTimeout(ok, ms));
    const throttle = (async () => {
      let ran = 0, total = 0;
      while (running) {
        const start = performance.now(); signal("SIGCONT"); await wait(20 * share);
        const stop = performance.now(); signal("SIGSTOP"); await wait(20 * (1 - share));
        ran += stop - start; total += performance.now() - start;
      }
      signal("SIGCONT"); return ran / total;
    })();
    const measured = await page.evaluate(script, { ...args, model }).finally(() => { running = false; }), got = await throttle;
    return { ...(share < 1 ? { shareGiven: +got.toFixed(2) } : {}), ...measured, ...(Object.keys(memory).length ? { memoryMb: memory } : {}) };
  } finally { running = false; await browser.close(); await chrome.close(); rmSync(launcher, { force: true }); }
}

const sizes = quick ? [[20, 3]] : [[20, 3], [100, 5], [250, 5], [500, 5]], result = { model, note: "Synthetic data, restricted desktop processor. Not a phone.", share: {} };
for (const part of quick ? [1, 4] : [1, 2, 4, 8]) { const row = result.share[`1/${part} core`] = await withBrowser(1 / part, measure, { sizes, turns: 40 }); console.log(`1/${part}`, JSON.stringify(row)); }
result.endurance = await withBrowser(1, endurance, { answers: quick ? 60 : 1500, restarts: quick ? 3 : 25 }); console.log(JSON.stringify(result.endurance));
writeFileSync(process.argv[2], JSON.stringify(result, null, 1)); server.close(); process.exit(0);
