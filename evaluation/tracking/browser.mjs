/**
 * Runs the SHIPPED tracker worker in Chromium on exactly known pixels.
 *
 *   node evaluation/tracking/browser.mjs CLIPS_DIR CLIPS.json OUT.json [lockstep|realtime] [CONDITION...]
 *
 * lockstep  every frame waits for the previous result, so nothing is dropped: isolates WASM, options and tracker state.
 * realtime  frames arrive at 30 fps through AslV3Tracker, as from a camera: adds scheduling and dropped frames. Needs an
 *           otherwise idle computer. Also saves the landmarks of every sign the app's segmenter hands to recognition.
 *
 * TRACKER=PATH replaces the tracker worker with another build. CLIPS_DIR holds NAME.mkv (30 fps, 720 px tall). Build workers first: npm run build:worker.
 */
import { spawn } from "node:child_process";
import { readFileSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import { createRequire } from "node:module";
import { extname, join, normalize } from "node:path";
import { build } from "esbuild";

const { chromium } = createRequire(import.meta.url)("playwright");
const [dir, list, out, mode = "lockstep", ...wanted] = process.argv.slice(2);
/** Size of the frame the tracker receives. The recording is fitted inside it, as a camera would frame the same person. */
export const CONDITIONS = {
  portrait: null, "4:3 640x480": [640, 480], "16:9 1280x720": [1280, 720], "16:9 960x540": [960, 540],
};
const names = wanted.length ? wanted : Object.keys(CONDITIONS);
const clips = JSON.parse(readFileSync(list, "utf8")).slice(0, +(process.env.LIMIT ?? 1e9));
const run = (command, args) => new Promise((resolve, reject) => {
  const child = spawn(command, args), chunks = [];
  child.stdout.on("data", chunk => chunks.push(chunk)); child.on("error", reject);
  child.on("close", code => code ? reject(new Error(`${command} exited ${code}`)) : resolve(Buffer.concat(chunks)));
});
const sizes = new Map();
async function pixels(name, condition, fps) {
  const path = join(dir, name);
  if (!sizes.has(name)) sizes.set(name, String(await run("ffprobe", ["-v", "error", "-select_streams", "v", "-show_entries", "stream=width,height", "-of", "csv=p=0", path])).trim().split(",").map(Number));
  const [w, h] = sizes.get(name), scale = 480 / Math.max(w, h);
  const [W, H] = CONDITIONS[condition] ?? [Math.round(w * scale / 2) * 2, Math.round(h * scale / 2) * 2];
  const vf = CONDITIONS[condition] ? `fps=${fps},scale=${W}:${H}:force_original_aspect_ratio=decrease:flags=area,pad=${W}:${H}:(ow-iw)/2:(oh-ih)/2:color=0x808080` : `fps=${fps},scale=${W}:${H}:flags=area`;
  return { W, H, data: await run("ffmpeg", ["-v", "error", "-threads", "1", "-i", path, "-vf", vf, "-f", "rawvideo", "-pix_fmt", "rgba", "-"]) };
}
const bundle = await build({ stdin: { contents: `export { AslV3Tracker } from "./lib/asl-v3-tracker"; export { AslV31Segmenter } from "./lib/asl-v31-segmenter";`, resolveDir: process.cwd(), loader: "ts" },
  bundle: true, format: "esm", write: false, platform: "browser" });
const types = { ".js": "text/javascript", ".mjs": "text/javascript", ".wasm": "application/wasm", ".html": "text/html" };
const server = createServer(async (request, response) => {
  const url = new URL(request.url, "http://localhost");
  try {
    if (url.pathname === "/") { response.writeHead(200, { "content-type": "text/html" }); return response.end("<!doctype html><title>tracking</title>"); }
    if (url.pathname === "/tracking.mjs") { response.writeHead(200, { "content-type": "text/javascript" }); return response.end(bundle.outputFiles[0].contents); }
    if (url.pathname === "/frames") {
      const { W, H, data } = await pixels(url.searchParams.get("clip"), url.searchParams.get("condition"), url.searchParams.get("fps"));
      response.writeHead(200, { "x-width": W, "x-height": H }); return response.end(data);
    }
    // TRACKER=PATH measures another build of the tracker worker, such as one with docs/adapt/handoff/landscape-tracking.patch applied.
    const file = process.env.TRACKER && url.pathname === "/workers/asl-v3-tracker.worker.js" ? process.env.TRACKER : join("public", normalize(url.pathname));
    response.writeHead(200, { "content-type": types[extname(file)] ?? "application/octet-stream" }); response.end(await readFile(file));
  } catch { response.writeHead(404); response.end(); }
}).listen(0, "127.0.0.1");
await new Promise(resolve => server.once("listening", resolve));

const lanes = mode === "lockstep" ? +(process.env.LANES ?? 3) : 1;
const jobs = names.flatMap(condition => { const size = Math.ceil(clips.length / lanes); return Array.from({ length: lanes }, (_, i) => ({ condition, part: clips.slice(i * size, (i + 1) * size) })); }).filter(job => job.part.length);
const results = [];
async function lane() {
  const browser = await chromium.launch({ args: ["--enable-unsafe-swiftshader"] });
  for (let job; (job = jobs.shift());) {
    const page = await browser.newPage();
    if (process.env.DEBUG) page.on("console", message => console.error("console:", message.text()));
    page.on("pageerror", error => console.error("page:", error.message));
    await page.goto(`http://127.0.0.1:${server.address().port}/`);
    await page.addScriptTag({ content: `${lockstep}\n${realtime}` });
    results.push(...await page.evaluate(({ job, mode }) => mode === "lockstep" ? lockstep(job) : realtime(job), { job, mode }));
    await page.close();
  }
  await browser.close();
}
await Promise.all(Array.from({ length: lanes }, lane));
server.close();
const byClip = new Map(clips.map(clip => [clip.file, { ...clip, hands: {}, extra: {} }]));
for (const { file, condition, hands, ...extra } of results) { byClip.get(file).hands[condition] = hands; byClip.get(file).extra[condition] = extra; }
writeFileSync(out, JSON.stringify([...byClip.values()]));
for (const condition of names) {
  const lists = [...byClip.values()].map(clip => clip.hands[condition].map(count => count > 0));
  const mean = values => values.reduce((a, b) => a + b, 0) / values.length;
  console.log(condition.padEnd(20), "clips", lists.length, "frames with a hand", (100 * mean(lists.map(list => mean(list.map(Number))))).toFixed(1) + "%", "clips with < 3 hand frames", (100 * mean(lists.map(list => +(list.filter(Boolean).length < 3)))).toFixed(1) + "%");
}

// ---------- In the page ----------
/** One worker for all clips, with 1.5 s between them. The worker is never told a clip ended, exactly as in the app. */
async function lockstep({ condition, part }) {
  const worker = new Worker("/workers/asl-v3-tracker.worker.js");
  const reply = message => new Promise((resolve, reject) => {
    worker.onmessage = ({ data }) => data.type === "error" ? reject(new Error(data.message)) : resolve(data);
    worker.postMessage(message, message.image ? [message.image] : []);
  });
  await reply({ type: "init", delegate: "CPU" });
  const results = []; let clock = 1000, id = 0;
  for (const { file } of part) {
    const response = await fetch(`/frames?${new URLSearchParams({ clip: file.replace(/\.mp4$/, ".mkv"), condition, fps: 15 })}`);
    const width = +response.headers.get("x-width"), height = +response.headers.get("x-height"), bytes = new Uint8ClampedArray(await response.arrayBuffer());
    const size = width * height * 4, blank = new Uint8ClampedArray(size).fill(128).map((v, i) => i % 4 === 3 ? 255 : v), hands = [], wrists = [];
    for (let i = 0; i < 5; i++) { await reply({ type: "frame", id: ++id, image: await createImageBitmap(new ImageData(blank, width, height)), width, height, timestamp: clock }); clock += 300; }
    for (let i = 0; i * size < bytes.length; i++) {
      const image = await createImageBitmap(new ImageData(bytes.slice(i * size, (i + 1) * size), width, height));
      const { frame } = await reply({ type: "frame", id: ++id, image, width, height, timestamp: clock });
      clock += 1000 / 15; hands.push(frame.hands.length);
      wrists.push(frame.hands.map(hand => [hand.handedness, +(hand.landmarks[0].x * width).toFixed(1), +(hand.landmarks[0].y * height).toFixed(1)]));
    }
    results.push({ file, condition, hands, wrists });
  }
  worker.terminate();
  return results;
}

/** Frames drawn on a canvas and played through a real <video> element at 30 fps into AslV3Tracker and the app's segmenter. */
async function realtime({ condition, part }) {
  const base64 = frames => { const all = new Uint8Array(frames.length * frames[0].byteLength); frames.forEach((frame, i) => all.set(new Uint8Array(frame.buffer, frame.byteOffset, frame.byteLength), i * frame.byteLength)); let text = ""; for (const byte of all) text += String.fromCharCode(byte); return btoa(text); };
  const { AslV3Tracker, AslV31Segmenter } = await import("/tracking.mjs");
  const video = document.createElement("video"), canvas = document.createElement("canvas"); video.muted = true;
  const context = canvas.getContext("2d"), results = [];
  let sink = null; const errors = [];
  const tracker = await AslV3Tracker.create({ onFrame: (frame, ms) => sink?.(frame, ms), onError: error => errors.push(error.message) });
  await new Promise(resolve => setTimeout(resolve, 2500)); // pose helper
  for (const { file } of part) {
    const response = await fetch(`/frames?${new URLSearchParams({ clip: file.replace(/\.mp4$/, ".mkv"), condition, fps: 30 })}`);
    const width = +response.headers.get("x-width"), height = +response.headers.get("x-height"), bytes = new Uint8ClampedArray(await response.arrayBuffer());
    const size = width * height * 4, count = bytes.length / size;
    if (canvas.width !== width || canvas.height !== height || !video.srcObject) { canvas.width = width; canvas.height = height; video.srcObject = canvas.captureStream(30); void video.play(); } // resolves only once something is drawn
    context.fillStyle = "#808080"; context.fillRect(0, 0, width, height);
    const segmenter = new AslV31Segmenter(), hands = [], times = [], tracking = []; let started = Infinity; const signs = [];
    sink = (frame, ms) => {
      const { clip } = segmenter.observe(frame.timestamp, frame.aslV3Features);
      if (clip) signs.push({ frames: clip.length, data: base64(clip) });
      if (frame.timestamp >= started && frame.timestamp < started + count * 1000 / 30) { hands.push(frame.hands.length); times.push(Math.round(frame.timestamp - started)); tracking.push(ms); }
    };
    let loop = true; const step = () => { if (!loop) return; tracker.schedule(video, performance.now()); requestAnimationFrame(step); }; step();
    await new Promise(resolve => setTimeout(resolve, 1500));
    started = performance.now();
    await new Promise(resolve => { let last = -1; const draw = () => {
      const i = Math.floor((performance.now() - started) / (1000 / 30));
      if (i >= count) return resolve();
      if (i !== last) { context.putImageData(new ImageData(bytes.subarray(i * size, (i + 1) * size), width, height), 0, 0); last = i; }
      requestAnimationFrame(draw);
    }; draw(); });
    context.fillRect(0, 0, width, height);
    await new Promise(resolve => setTimeout(resolve, 900));
    loop = false; sink = null;
    results.push({ file, condition, hands, times, signs, sourceFrames: count, medianTrackingMs: tracking.sort((a, b) => a - b)[tracking.length >> 1], mode: tracker.trackingMode, errors: errors.splice(0) });
  }
  tracker.close();
  return results;
}
