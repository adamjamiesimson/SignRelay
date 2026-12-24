// What a visit downloads, when, and when recognition really works.
//   node scripts/diagnostics/startup-audit.mjs <chrome> [--root out] [--mbps 10] [--latency 40] [--language asl]
//        [--visits first,return,offline] [--camera reel.y4m] [--cores n] [--json file]
// One connection of --mbps is shared by everything, as on a real line (0: no limit). Files are sent Brotli-compressed,
// as Firebase Hosting sends them. Recognition counts as ready when its worker reports a loaded, warmed-up model (?perf).
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync, chmodSync } from "node:fs";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { extname, join, resolve } from "node:path";
import { promisify } from "node:util";
import { brotliCompress, constants } from "node:zlib";
import { startChrome } from "./chrome-session.mjs";
import { baseHeaders } from "../security-policy.mjs";

const args = process.argv.slice(2), executable = args[0];
const option = (name, fallback) => { const at = args.indexOf(`--${name}`); return at < 0 ? fallback : args[at + 1]; };
if (!executable || executable.startsWith("--")) throw new Error("Usage: node scripts/diagnostics/startup-audit.mjs <chrome> [options]");
const root = resolve(option("root", "out")), mbps = Number(option("mbps", 10)), latency = Number(option("latency", 40));
const visits = option("visits", "first,return").split(","), language = option("language", "asl"), camera = option("camera"), cores = option("cores");
const pause = ms => new Promise(done => setTimeout(done, ms));
const types = { ".html": "text/html; charset=utf-8", ".js": "text/javascript", ".mjs": "text/javascript", ".css": "text/css", ".json": "application/json", ".wasm": "application/wasm", ".svg": "image/svg+xml", ".woff2": "font/woff2", ".webp": "image/webp", ".png": "image/png" };

// Compressing 24 MB at the level of a content network takes a while, so results are kept between runs.
const kept = join(tmpdir(), "signrelay-startup-audit"); mkdirSync(kept, { recursive: true });
const compress = promisify(brotliCompress), ready = new Map();
function file(path) {
  if (!ready.has(path)) ready.set(path, (async () => {
    const raw = readFileSync(path), hash = createHash("sha256").update(raw).digest("hex"), cached = join(kept, `${hash}.br`);
    if (/\.(woff2|webp|png|jpg)$/.test(path)) return { raw, body: raw, hash, encoded: false };
    if (!existsSync(cached)) writeFileSync(cached, await compress(raw, { params: { [constants.BROTLI_PARAM_QUALITY]: 11, [constants.BROTLI_PARAM_LGWIN]: 22, [constants.BROTLI_PARAM_SIZE_HINT]: raw.length } }));
    return { raw, body: readFileSync(cached), hash, encoded: true };
  })());
  return ready.get(path);
}
const log = []; let epoch = 0, line = Promise.resolve();
/** Every response takes its turn on one line, 16 KB at a time. */
const turn = bytes => { const mine = line.then(() => mbps ? pauseUntil(bytes * 8 / (mbps * 1000)) : undefined); line = mine; return mine; };
let free = 0;
async function pauseUntil(ms) { const now = performance.now(); free = Math.max(free, now) + ms; if (free - now > 4) await pause(free - now); }
const server = createServer(async (request, response) => {
  const path = decodeURIComponent(new URL(request.url, "http://x").pathname), entry = { path, at: Date.now() - epoch, wire: 0, raw: 0, status: 0, end: null }; log.push(entry);
  let target = join(root, path === "/" ? "index.html" : path);
  if (!existsSync(target) || statSync(target).isDirectory()) target = existsSync(`${target}.html`) ? `${target}.html` : join(target, "index.html");
  await pause(latency);
  for (const { key, value } of baseHeaders) response.setHeader(key, value.replace(/;?\s*upgrade-insecure-requests/, ""));
  response.setHeader("Cache-Control", path.startsWith("/_next/static/") ? "public,max-age=31536000,immutable" : "public,max-age=0,must-revalidate");
  if (!target.startsWith(root) || !existsSync(target)) { entry.status = 404; response.writeHead(404); response.end(); entry.end = Date.now() - epoch; return; }
  const { raw, body, hash, encoded } = await file(target), etag = `"${hash.slice(0, 32)}"`;
  response.setHeader("ETag", etag); response.setHeader("Vary", "Accept-Encoding"); response.setHeader("Content-Type", types[extname(target)] ?? "application/octet-stream");
  if (request.headers["if-none-match"] === etag) { entry.status = 304; response.writeHead(304); response.end(); entry.end = Date.now() - epoch; return; }
  if (encoded) response.setHeader("Content-Encoding", "br");
  response.setHeader("Content-Length", body.length); entry.status = 200; entry.raw = raw.length; response.writeHead(200);
  for (let at = 0; at < body.length && !response.destroyed; at += 16384) { const part = body.subarray(at, at + 16384); await turn(part.length); response.write(part); entry.wire += part.length; }
  response.end(); entry.end = Date.now() - epoch;
});
const large = ["workers/ort-wasm-simd-threaded.jsep.wasm", "workers/ort-wasm-simd-threaded.wasm", "vision/wasm/vision_wasm_internal.wasm", "vision/models/hand_landmarker.task", "vision/models/pose_landmarker_lite.task", "vision/models/face_landmarker.task",
  ...(language === "asl" ? ["models/asl-v31/model.onnx", "models/asl-v31/model-int8.onnx"] : ["vision/models/gesture_recognizer.task"])];
await Promise.all(large.map(name => join(root, name)).filter(existsSync).map(file)); // so that compressing is not timed
await new Promise(done => server.listen(Number(option("port", 0)), "127.0.0.1", done));
const origin = `http://127.0.0.1:${server.address().port}`;

const folder = mkdtempSync(join(tmpdir(), "signrelay-startup-")); let chrome = executable;
if (cores) { chrome = join(folder, "chrome"); writeFileSync(chrome, `#!/bin/sh\nexec taskset -c 0-${cores - 1} '${executable}' "$@"\n`); chmodSync(chrome, 0o755); }
const browser = await startChrome(chrome, { extraArgs: [...(camera ? [`--use-file-for-fake-video-capture=${resolve(camera)}`] : [])] });
const { evaluate, send } = browser;
const until = async (check, ms, what) => { const end = Date.now() + ms; for (;;) { try { if (await evaluate(check)) return; } catch { /* navigating */ } if (Date.now() > end) throw new Error(`${what} did not happen within ${ms / 1000} s: ${await evaluate("document.body.innerText.slice(0, 300)")}`); await pause(50); } };
const seed = `if (location.protocol.startsWith('http')) { localStorage.setItem('signrelay.introduction.v1', JSON.stringify({ status: 'completed' })); localStorage.setItem('signrelay.language.v1', '${language}'); }
new PerformanceObserver(l => { window.__lcp = l.getEntries().at(-1).startTime; }).observe({ type: 'largest-contentful-paint', buffered: true });
window.__ready = 0; { const Real = window.Worker; window.Worker = class extends Real { constructor(...a) { super(...a); this.addEventListener('message', ({ data }) => { if (!window.__ready && data?.diagnostics?.model === 'ready') window.__ready = Date.now(); }); } }; }
window.__said = 0; new MutationObserver(() => { if (!window.__said && document.querySelector('.relay-decision .primary')) window.__said = Date.now(); }).observe(document, { childList: true, subtree: true });`;
await send("Page.addScriptToEvaluateOnNewDocument", { source: seed });
const kind = path => path.startsWith("/_next/") || /\.(html|svg|ico|woff2|webp|png)$/.test(path) || !extname(path) ? "page" : "recognition";
const mb = bytes => Number((bytes / 1e6).toFixed(2));
const results = {};
let stopped = false;
for (const visit of visits) {
  if (visit === "offline" && !stopped) { server.closeAllConnections(); await new Promise(done => server.close(done)); stopped = true; }
  log.length = 0; free = 0; epoch = Date.now();
  await send("Page.navigate", { url: `${origin}/?perf` });
  await until("Object.keys(document.querySelector('[role=radio]') ?? {}).some(k => k.startsWith('__reactFiber'))", 60000, "Hydration");
  const interactive = Date.now() - epoch, lcp = await evaluate("Math.round(window.__lcp ?? 0)");
  await pause(300);
  const clicked = Date.now() - epoch;
  await evaluate("[...document.querySelectorAll('button')].find(b => b.textContent.trim() === 'Start signing').click()");
  await until("document.querySelector('.camera-stage')?.dataset.camera === 'active'", 180000, "The camera view"); const cameraAt = Date.now() - epoch;
  await until(language === "asl" ? "window.__ready > 0"
    : "!['preparing', 'starting'].includes(document.querySelector('.recognition-state')?.dataset.status)", 240000, "A loaded model"); const readyAt = (await evaluate("window.__ready") || Date.now()) - epoch;
  let firstWord = null;
  if (camera) { try { await until("window.__said > 0", 40000, "A suggestion"); firstWord = await evaluate("window.__said") - epoch; } catch { firstWord = null; } }
  const needed = log.filter(r => r.at <= readyAt && (r.end !== null && r.end <= readyAt + 50)), before = needed.reduce((n, r) => n + r.wire, 0);
  await pause(mbps ? Number(option("settle", 25)) * 1000 : 4000);
  const sum = (list, key) => mb(list.reduce((n, r) => n + r[key], 0)), names = log.filter(r => r.status === 200).map(r => r.path);
  results[visit] = { interactive_ms: interactive, largest_paint_ms: lcp, start_pressed_ms: clicked, camera_ready_after_start_ms: cameraAt - clicked, recognition_ready_after_start_ms: readyAt - clicked, first_suggestion_after_start_ms: firstWord && firstWord - clicked,
    wire_mb_until_ready: mb(before), raw_mb_until_ready: sum(needed, "raw"), wire_mb_page: sum(log.filter(r => kind(r.path) === "page"), "wire"), wire_mb_in_total: sum(log, "wire"), raw_mb_in_total: sum(log, "raw"), requests: log.length, downloaded_twice: names.filter((n, i) => names.indexOf(n) !== i),
    files: log.filter(r => r.wire > 60000 || r.status === 404).map(r => ({ path: r.path, status: r.status, start_ms: r.at - clicked, end_ms: r.end === null ? null : r.end - clicked, wire_mb: mb(r.wire), raw_mb: mb(r.raw), needed_for_ready: needed.includes(r) })) };
  const { files, ...summary } = results[visit]; console.log(visit, JSON.stringify(summary)); console.table(files);
  await evaluate("[...document.querySelectorAll('button')].find(b => b.textContent.trim() === 'Pause camera')?.click()");
}
await browser.close(); if (!stopped) { server.closeAllConnections(); server.close(); } rmSync(folder, { recursive: true, force: true });
if (option("json")) writeFileSync(option("json"), `${JSON.stringify({ mbps, latency, language, cores: cores ?? null, results }, null, 2)}\n`);
