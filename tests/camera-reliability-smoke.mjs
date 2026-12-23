// What people meet when the camera misbehaves, on the real tracker with Chromium's fake cameras: refused, missing or busy,
// unplugged and replaced by another one, a hidden tab, and leaving it. Words waiting for review must survive all but the
// hidden tab. Run it in standard and personal recognition, and through a wrapper script for a browser without WebGL or a
// computer with one processor core. Software behaviour only: the fake cameras show no person.
//
//   node tests/camera-reliability-smoke.mjs [ORIGIN] [standard|personal]
// "personal" needs an export built with NEXT_PUBLIC_SIGNRELAY_EXPERIMENTS=1. CHROME and PLAYWRIGHT as in integrated-journey-smoke.
import assert from "node:assert/strict";
import { createRequire } from "node:module";

const origin = process.argv[2] ?? "http://localhost:4173", mode = process.argv[3] ?? "standard";
const { chromium } = createRequire(import.meta.url)(process.env.PLAYWRIGHT ?? "playwright");
const browser = await chromium.launch({ executablePath: process.env.CHROME || undefined, args: ["--use-fake-device-for-media-stream=device-count=2,fps=30", "--use-fake-ui-for-media-stream"] });
const context = await browser.newContext({ viewport: { width: 1280, height: 860 }, permissions: ["camera"] });
await context.addInitScript(mode => {
  localStorage.setItem("signrelay.introduction.v1", '{"status":"completed"}');
  if (mode === "personal") localStorage.setItem("signrelay.recognition.v1", "personal");
  const NativeWorker = window.Worker, media = navigator.mediaDevices, real = media.getUserMedia.bind(media);
  window.__workers = []; window.__frames = 0; window.__fail = null; window.__device = 0;
  window.Worker = class extends NativeWorker {
    constructor(url, options) { super(url, options); this.name = String(url).split("/").pop().split("?")[0]; window.__workers.push(this);
      this.addEventListener("message", ({ data }) => { if (data?.type === "ready" && data.delegate) window.__delegate = data.delegate; if (data?.type === "frame") window.__frames++; if (data?.type === "suggestion" || data?.type === "result") window.__answers = (window.__answers ?? 0) + 1; }); }
    postMessage(message, transfer) { if (message?.session !== undefined) this.session = message.session; super.postMessage(message, transfer); }
    terminate() { this.closed = true; super.terminate(); }
  };
  media.getUserMedia = async constraints => {
    if (window.__fail) throw new DOMException("simulated", window.__fail);
    const cameras = (await media.enumerateDevices()).filter(device => device.kind === "videoinput");
    window.__stream = await real({ ...constraints, video: { ...constraints.video, facingMode: undefined, ...(window.__device ? { deviceId: { exact: cameras[window.__device].deviceId } } : {}) } });
    window.__label = window.__stream.getVideoTracks()[0].label;
    return window.__stream;
  };
}, mode);
context.setDefaultTimeout(20_000);
const page = await context.newPage(), problems = [];
page.on("pageerror", error => problems.push(String(error)));
const active = () => page.locator('.camera-stage[data-camera="active"]').waitFor({ timeout: 60_000 });
const press = async () => page.locator("main button", { hasText: /Start signing|Start camera|Retry camera|Try again/ }).first().click();
const frames = async () => { const from = await page.evaluate(() => window.__frames); await page.waitForFunction(count => window.__frames >= count + 5, from); };
const live = () => page.evaluate(() => window.__workers.filter(worker => !worker.closed).map(worker => worker.name).sort());
const unplug = () => page.evaluate(() => { const [track] = window.__stream.getVideoTracks(); track.stop(); track.dispatchEvent(new Event("ended")); });
const suggest = text => page.evaluate(text => { const worker = window.__workers.filter(item => !item.closed && item.name.startsWith("recognition")).at(-1);
  worker.onmessage({ data: { type: "suggestion", session: worker.session, text, gloss: text.toUpperCase(), confidence: 0.9, timestamp: Date.now(), source: "model" } }); }, text);

try {
  await page.goto(origin);
  for (const [error, message] of [["NotAllowedError", /permission was denied/i], ["NotFoundError", /No camera was found/], ["NotReadableError", /busy or unavailable/]]) {
    await page.evaluate(name => { window.__fail = name; }, error);
    await press();
    await page.getByText(message).first().waitFor();
  }
  await page.evaluate(() => { window.__fail = null; });
  await press(); await active(); await frames();
  const first = await page.evaluate(() => window.__label), workers = await live();
  assert.equal(workers.filter(name => /^(recognition|adapt)\.worker/.test(name)).length, 1, `one recogniser expected: ${workers}`);
  assert.equal(workers.includes("adapt.worker.js"), mode === "personal");

  // Unplugged with a word waiting, then another camera takes over.
  if (mode === "standard") await suggest("Waiting");
  await unplug();
  await page.getByText(/camera was disconnected/).first().waitFor();
  if (mode === "standard") assert.equal(await page.locator(".candidate-bar strong").first().textContent(), "Waiting", "an unplugged camera lost a word");
  await page.evaluate(() => { window.__device = 1; });
  await press(); await active(); await frames();
  assert.notEqual(await page.evaluate(() => window.__label), first, "the second camera was not used");
  if (mode === "standard") assert.equal(await page.locator(".candidate-bar strong").first().textContent(), "Waiting");
  assert.deepEqual(await live(), workers, "restarting the camera left workers behind");

  // Hidden tab: nothing is analysed or offered, then it carries on.
  await page.evaluate(() => { Object.defineProperty(document, "hidden", { configurable: true, value: true }); document.dispatchEvent(new Event("visibilitychange")); });
  await page.waitForTimeout(700);
  const hidden = await page.evaluate(() => window.__frames); await page.waitForTimeout(700);
  assert(await page.evaluate(() => window.__frames) - hidden <= 1, "a hidden tab was still analysed");
  assert.equal(await page.locator(".relay-decision").count(), 0);
  await page.evaluate(() => { delete document.hidden; document.dispatchEvent(new Event("visibilitychange")); });
  if (!(await page.locator('.camera-stage[data-camera="active"]').count())) await press();
  await active(); await frames();

  const from = await page.evaluate(() => [window.__frames, performance.now()]); await page.waitForTimeout(4000);
  const rate = await page.evaluate(([count, at]) => (window.__frames - count) * 1000 / (performance.now() - at), from);
  await page.getByRole("button", { name: "Pause camera" }).click();
  await page.waitForFunction(() => window.__stream.getTracks().every(track => track.readyState === "ended"));
  assert.deepEqual(problems, []);
  console.log(JSON.stringify({ passed: true, mode, workers, delegate: await page.evaluate(() => window.__delegate), tracked_messages_per_second: Math.round(rate * 10) / 10 }));
} catch (error) {
  console.error(JSON.stringify({ problems, stage: await page.locator("main").innerText().catch(() => null) })); throw error;
} finally { await browser.close(); }
