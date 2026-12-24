// The integrated translator end to end in a real browser: introduction already seen, then suggestions, personal learning
// and the experiment settings together. IndexedDB, the recognition and matching workers and the V3.1 network are real.
// The hand tracker is replaced by synthetic moving hands, and some suggestions are written by the test, so this proves
// the workflow, storage and worker lifecycle, not recognition of real signing.
//
//   node tests/integrated-journey-smoke.mjs [ORIGIN] [SCREENSHOT_DIR]
// ORIGIN must serve an export built with NEXT_PUBLIC_SIGNRELAY_EXPERIMENTS=1. CHROME and PLAYWRIGHT (a package name)
// override the browser and the driver. CAMERA_FILE replaces the fake camera picture in the screenshots.
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { build } from "esbuild";

const origin = process.argv[2] ?? "http://localhost:4173", shots = process.argv[3];
const { chromium } = createRequire(import.meta.url)(process.env.PLAYWRIGHT ?? "playwright");
const fixture = await build({ entryPoints: ["tests/fixtures/adapt-clips.ts"], bundle: true, format: "iife", globalName: "__clips", write: false });
// A normal profile, because a private one is too small to cache the 13.7 MB network and would download it again each time.
const profile = await mkdtemp(join(tmpdir(), "signrelay-journey-"));
const context = await chromium.launchPersistentContext(profile, { executablePath: process.env.CHROME || undefined, args: ["--use-fake-device-for-media-stream", "--use-fake-ui-for-media-stream", ...(process.env.CAMERA_FILE ? [`--use-file-for-fake-video-capture=${process.env.CAMERA_FILE}`] : [])], viewport: { width: 1440, height: 900 }, deviceScaleFactor: 2, permissions: ["camera"], acceptDownloads: true });
await context.addInitScript({ content: `${fixture.outputFiles[0].text};window.__clips=__clips;` });
await context.addInitScript(() => {
  if (!localStorage.getItem("signrelay.introduction.v1")) localStorage.setItem("signrelay.introduction.v1", '{"status":"completed"}');
  const NativeWorker = window.Worker, name = url => String(url).split("/").pop().split("?")[0];
  let queue = [];
  window.__workers = []; window.__spoken = [];
  window.__live = () => window.__workers.filter(worker => !worker.closed).map(worker => worker.name).filter(item => !item.includes("tracker")).sort();
  window.__perform = (sign, seed, options = {}) => { queue = window.__clips.syntheticClip(sign, seed, { rest: 12, ...options }); };
  window.__performing = () => queue.length;
  /** Speak for the recognition worker, in its current session. */
  window.__suggest = (...words) => {
    const worker = window.__workers.filter(item => !item.closed && item.name.startsWith("recognition")).at(-1);
    for (const text of words) worker.onmessage({ data: { type: "suggestion", session: worker.session, text, gloss: text.toUpperCase(), confidence: 0.9, timestamp: Date.now(), source: "model",
      candidates: [{ label: text.toUpperCase(), confidence: 0.9 }, { label: "THANK-YOU", confidence: 0.05 }] } });
  };
  class Observed extends NativeWorker {
    constructor(url, options) { super(url, options); this.name = name(url); this.closed = false; window.__workers.push(this); }
    postMessage(message, transfer) {
      if (message?.session !== undefined) this.session = message.session;
      if (message?.type === "templates") this.config = { ...message, templates: message.templates.length };
      super.postMessage(message, transfer);
    }
    terminate() { this.closed = true; super.terminate(); }
  }
  class Tracker extends EventTarget {
    constructor() { super(); this.name = "tracker"; window.__workers.push(this); }
    postMessage(message) {
      const reply = data => setTimeout(() => this.onmessage?.({ data }), 0);
      if (message.type === "init") reply({ type: "ready", delegate: "CPU" });
      if (message.type === "frame") {
        message.image.close();
        if (message.externalPose !== undefined && message.role === "pose") return;
        const features = queue.shift() ?? new Float32Array(258).fill(NaN);
        reply({ type: "frame", id: message.id, trackingMs: 1, frame: { timestamp: message.timestamp, hands: [], face: [], pose: [], aslV3Features: features } });
      }
    }
    terminate() { this.closed = true; }
  }
  window.Worker = new Proxy(NativeWorker, { construct: (_, [url, options]) => String(url).includes("asl-v3-tracker") ? new Tracker() : new Observed(url, options) });
  window.SpeechSynthesisUtterance = class { constructor(text) { this.text = text; } };
  Object.defineProperty(window, "speechSynthesis", { configurable: true, value: { speak: item => window.__spoken.push(item.text), cancel() {} } });
});
context.setDefaultTimeout(10_000);
const page = context.pages()[0] ?? await context.newPage(), problems = [], outside = [], models = [];
page.on("pageerror", error => problems.push(String(error)));
page.on("console", message => { if (message.type() === "error" && !message.text().includes("Unknown CPU vendor")) problems.push(message.text()); });
page.on("request", request => { if (!request.url().startsWith(origin) && !/^(blob|data):/.test(request.url())) outside.push(request.url()); });
page.on("requestfinished", async request => {
  if (!/\/models\/asl-v31\/.*\.onnx$/.test(request.url())) return;
  const sizes = await request.sizes().catch(() => null);
  models.push({ file: request.url().split("/").pop(), bytes: sizes?.responseBodySize ?? 0 });
});
// With AXE=path/to/axe.min.js every step below is also checked against WCAG 2.x A and AA, in both colour schemes.
const axe = process.env.AXE ? await readFile(process.env.AXE, "utf8") : null, violations = [];
const accessible = async name => {
  for (const colorScheme of ["dark", "light"]) {
    await page.emulateMedia({ colorScheme, reducedMotion: "reduce" });
    await page.waitForTimeout(250);
    const found = await page.evaluate(async source => {
      if (!window.axe) (0, eval)(source);
      return (await window.axe.run(document, { runOnly: ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"] })).violations.map(item => `${item.id}: ${item.nodes[0].target} ${item.nodes[0].failureSummary}`);
    }, axe);
    violations.push(...found.map(item => `${name} (${colorScheme}) ${item}`));
  }
};
const shot = async name => { if (axe && name !== "failure") await accessible(name); if (shots) { await page.waitForTimeout(500); await page.screenshot({ path: join(shots, `${name}.png`) }); } };
const button = (name, exact = false) => page.getByRole("button", { name, exact });
const perform = async (sign, seed, options) => { await page.evaluate(args => window.__perform(...args), [sign, seed, { frames: 24, noise: 0.012, ...options }]); await page.waitForFunction(() => window.__performing() === 0); await page.waitForTimeout(900); };
const transcript = () => page.locator(".transcript-entry .word").allTextContents();
const live = () => page.evaluate(() => window.__live());
const engine = () => page.evaluate(() => { const { aslTuning, aslContinuous, templates } = window.__workers.filter(item => !item.closed && item.name.startsWith("recognition")).at(-1)?.config ?? {}; return { aslTuning, aslContinuous, templates }; });
const choose = async name => { await button("Settings").first().click(); await page.getByRole("radio", { name: new RegExp(`^${name}`) }).check(); await button("Close settings").click(); };
const start = async () => { await page.locator("main button", { hasText: /^Start signing/ }).first().click(); await page.locator('.camera-stage[data-camera="active"]').waitFor({ timeout: 30_000 }); };
const until = async (check, text) => { for (let i = 0; i < 100; i++) { if (await check()) return; await page.waitForTimeout(100); } throw new Error(text); };

try {
  await page.goto(origin);
  await start();
  assert.equal((await live()).filter(name => name === "recognition.worker.js").length, 1, "exactly one recogniser runs");
  assert.deepEqual(await engine(), { aslTuning: undefined, aslContinuous: undefined, templates: 0 }, "Standard sends no experiment to the engine");

  // ---- Suggestions wait in signing order ----
  await page.evaluate(() => window.__suggest("My", "Name", "Name", "Late"));
  assert.equal(await page.locator(".candidate-bar strong").textContent(), "My", "a new suggestion replaced the one being reviewed");
  await shot("1-queue");
  await button("Review Late").click();
  await page.locator(".relay-decision .primary").click();
  assert.deepEqual(await transcript(), ["Late"]);
  await page.locator(".relay-decision .primary").dblclick();
  assert.deepEqual(await transcript(), ["My", "Late"], "a double press must add one word, in its signed place");
  await page.getByRole("button", { name: "Not this" }).click();
  await button("Change Name").click();
  await page.evaluate(() => window.__suggest("Ignored"));
  await shot("2-correct");
  await page.getByLabel("What did you sign?").fill("Nome");
  await page.keyboard.press("Enter");
  assert.deepEqual(await transcript(), ["My", "Nome", "Late"]);
  assert.equal(await page.locator(".relay-decision").count(), 0, "hands on the keyboard must not produce suggestions");
  assert.deepEqual(await page.evaluate(() => window.__spoken), [], "nothing is spoken unless asked");
  await page.locator(".speech-controls input").check();
  await page.evaluate(() => window.__suggest("One", "Two"));
  assert.deepEqual(await page.evaluate(() => window.__spoken), [], "a suggestion was spoken before it was confirmed");
  await button("Add all 2").click();
  assert.deepEqual(await page.evaluate(() => window.__spoken), ["One Two"]);
  await page.locator(".speech-controls input").uncheck();
  // Late and hidden answers.
  await page.evaluate(() => { const worker = window.__workers.filter(item => !item.closed && item.name.startsWith("recognition")).at(-1);
    worker.onmessage({ data: { type: "suggestion", session: worker.session - 1, text: "Stale", gloss: "STALE", confidence: 1, timestamp: Date.now(), source: "model" } }); });
  assert.equal(await page.locator(".relay-decision").count(), 0, "a result from an earlier session was offered");
  await page.evaluate(() => { window.__suggest("Seen"); Object.defineProperty(document, "hidden", { configurable: true, value: true }); document.dispatchEvent(new Event("visibilitychange")); });
  await page.evaluate(() => { delete document.hidden; document.dispatchEvent(new Event("visibilitychange")); });
  assert.equal(await page.locator(".relay-decision").count(), 0, "a word waited while the tab was in the background");
  await button("Save & clear").click();

  // ---- The engine experiments, each with one worker ----
  await choose("Improved recognition");
  assert.deepEqual(await engine(), { aslTuning: "improved", aslContinuous: undefined, templates: 0 });
  await choose("Signing without pauses");
  assert.deepEqual(await engine(), { aslTuning: "improved", aslContinuous: true, templates: 0 });
  await button("Settings").first().click(); await shot("3-settings"); await button("Close settings").click();

  // ---- Personal learning: teach, test, use ----
  await choose("Learn my signs");
  await until(async () => JSON.stringify(await live()) === '["adapt.worker.js"]', "the general ASL recogniser kept running beside personal recognition");
  await page.getByRole("tab", { name: /My signs/ }).click();
  await page.locator(".signs-panel").getByText("Loading recognition").waitFor({ state: "detached", timeout: 60_000 });
  await shot("4-my-signs");
  const teach = async (label, sign, seeds, kind) => {
    await page.getByLabel("Word or name").fill(label);
    if (kind) await page.getByLabel("What is it?").selectOption(kind);
    await button("Start recording").click();
    for (const seed of seeds) await perform(sign, seed, { frames: 22 + seed % 5 });
    await button(/^Save \d examples?$/).click();
    await page.getByRole("heading", { name: `${label} is saved` }).waitFor();
  };
  await button("Teach a sign").click();
  await teach("Adam", "circle", [1, 2, 3], "name");
  await perform("circle", 21);
  await page.getByText(/of 1 recognised/).waitFor();
  await shot("5-taught");
  assert.equal(await page.locator(".relay-decision").count(), 0, "a test take was offered for the transcript");
  await button("Teach another sign").click();
  await teach("Break please", "slide", [11, 12, 13], "gesture");
  await button("Done", true).click();
  await page.getByText("2 of 25 signs").waitFor();
  await perform("circle", 31);
  await page.locator(".relay-decision").waitFor();
  assert.equal(await page.locator(".candidate-bar strong").first().textContent(), "Adam");
  await shot("6-learned");
  await button("Add to transcript: Adam").first().click();
  assert.deepEqual(await transcript(), ["Adam"]);
  assert.deepEqual(await live(), ["adapt.worker.js"], "one worker answers");

  // ---- Correct a result, learn from it only when asked, undo it ----
  await perform("slide", 33);
  await page.locator(".relay-decision").waitFor();
  await page.locator(".relay-decision .icon-button").click();
  assert.equal(await page.getByLabel(/Learn this movement too/).count(), 0, "learning from corrections must be off by default");
  await button("Cancel", true).click();
  await page.getByRole("tab", { name: /My signs/ }).click();
  await page.getByText("Learning, backup and deletion").click();
  await page.getByLabel(/Let me add corrections as examples/).click();
  await page.getByText("You can now choose to learn from a correction.").waitFor();
  await page.locator(".relay-decision .icon-button").click();
  await page.getByLabel("What did you sign?").fill("Break please");
  await page.getByLabel(/Learn this movement too/).check();
  await shot("7-learn-correction");
  await page.keyboard.press("Tab"); await page.locator(".relay-correct button[type=submit]").click();
  await page.locator(".relay-note", { hasText: /Learned this movement|not learned/ }).waitFor();
  await shot("8-learned-correction");
  if (await button("Learn it anyway").count()) { await button("Learn it anyway").click(); await page.locator(".relay-note", { hasText: "Learned this movement" }).waitFor(); }
  assert.deepEqual(await transcript(), ["Adam", "Break please"]);
  await button("Undo learning").click();
  await page.getByText("Undone. Nothing was learned").waitFor();

  // ---- Backup, then a later visit ----
  await page.getByRole("tab", { name: /My signs/ }).click();
  const [download] = await Promise.all([page.waitForEvent("download"), button("Download backup").click()]);
  const backup = await download.path();
  await page.reload();
  await start();
  await until(async () => JSON.stringify(await live()) === '["adapt.worker.js"]', "personal recognition was not remembered");
  await page.getByRole("tab", { name: /My signs.*2/ }).waitFor();
  await page.waitForTimeout(1500);
  await perform("circle", 41);
  await page.locator(".relay-decision").waitFor();
  assert.equal(await page.locator(".candidate-bar strong").first().textContent(), "Adam", "a learned sign was not recognised in a later visit");
  await page.keyboard.press("Escape");

  // ---- Reset and restore ----
  await page.getByRole("tab", { name: /My signs/ }).click();
  await page.getByText("Learning, backup and deletion").click();
  page.on("dialog", dialog => void dialog.accept());
  await button("Reset this profile").click();
  await page.getByText("0 of 25 signs").waitFor();
  await page.getByLabel("Restore from a file").setInputFiles(backup);
  await button("Add to my signs").click();
  await page.getByText("2 of 25 signs").waitFor();

  // ---- Back to Standard, then clear everything ----
  await choose("Standard");
  await until(async () => { const names = await live(); return names.includes("recognition.worker.js") && !names.includes("adapt.worker.js"); }, "Standard did not replace personal recognition");
  assert.deepEqual(await engine(), { aslTuning: undefined, aslContinuous: undefined, templates: 0 });
  await choose("Learn my signs");
  await page.getByText("2 of 25 signs").waitFor();
  await button("Settings").first().click();
  await button("Clear local data").click();
  await page.locator(".sheet-status").waitFor();
  assert.match(await page.locator(".sheet-status").textContent(), /were cleared/);
  assert.equal(await page.getByRole("radio", { name: /^Standard/ }).isChecked(), true);
  const left = await page.evaluate(async () => ({ keys: Object.keys(localStorage).filter(key => key.startsWith("signrelay")), records: await new Promise((resolve, reject) => {
    const open = indexedDB.open("signrelay-adapt");
    open.onerror = () => reject(open.error);
    open.onsuccess = () => {
      const names = [...open.result.objectStoreNames].filter(name => ["signs", "examples", "events"].includes(name));
      if (!names.length) { open.result.close(); resolve(0); return; }
      const transaction = open.result.transaction(names), counts = names.map(name => transaction.objectStore(name).count());
      transaction.oncomplete = () => { open.result.close(); resolve(counts.reduce((sum, item) => sum + item.result, 0)); };
    };
  }) }));
  assert.deepEqual(left.keys, []);
  assert.equal(left.records, 0, "personal signs survived Clear local data");

  assert.deepEqual(problems, []);
  assert.deepEqual(violations, []);
  assert.deepEqual(outside, [], "a request left this site");
  const downloaded = models.filter(item => item.bytes > 0).map(item => item.file).sort();
  assert.equal(new Set(downloaded).size, downloaded.length, `a model was downloaded twice: ${downloaded}`);
  console.log(JSON.stringify({ passed: true, model_downloads: downloaded, model_reads: models.length, axe: axe ? "no violations" : "not run" }));
} catch (error) {
  await shot("failure");
  console.error(JSON.stringify({ problems, workers: await live().catch(() => null), strip: await page.locator(".relay-strip").innerText().catch(() => null), models }));
  throw error;
} finally { await context.close(); await rm(profile, { recursive: true, force: true }); }
