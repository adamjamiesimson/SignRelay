// SignRelay Adapt end to end in a real browser: real IndexedDB, real matching worker and
// real V3.1 network. Only the hand tracker is replaced, by synthetic moving hands, so this
// proves the workflow and storage, not recognition of real signing.
//
//   node tests/adapt-browser-smoke.mjs [ORIGIN] [SCREENSHOT_DIR]
// ORIGIN must serve /adapt-lab: `npm run dev`, or an export built with SIGNRELAY_INCLUDE_PRIVATE_CAPTURE=1.
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { join } from "node:path";
import { build } from "esbuild";

const origin = process.argv[2] ?? "http://localhost:3000", shots = process.argv[3];
const { chromium } = createRequire(import.meta.url)("playwright");
const fixture = await build({ entryPoints: ["tests/fixtures/adapt-clips.ts"], bundle: true, format: "iife", globalName: "__clips", write: false });
const browser = await chromium.launch({ args: ["--use-fake-device-for-media-stream", "--use-fake-ui-for-media-stream"] });
const context = await browser.newContext({ viewport: { width: 1280, height: 900 }, deviceScaleFactor: 2, permissions: ["camera"], acceptDownloads: true });
await context.addInitScript({ content: `${fixture.outputFiles[0].text};window.__clips=__clips;` });
await context.addInitScript(() => {
  const NativeWorker = window.Worker;
  let queue = [];
  window.__perform = (sign, seed, options = {}) => { queue = window.__clips.syntheticClip(sign, seed, { rest: 12, ...options }); };
  window.__performing = () => queue.length;
  window.Worker = class extends EventTarget {
    constructor(url, options) { super(); if (!String(url).includes("asl-v3-tracker")) return new NativeWorker(url, options); }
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
    terminate() {}
  };
});
context.setDefaultTimeout(8000);
const page = await context.newPage(), problems = [], requests = [];
page.on("pageerror", error => problems.push(String(error)));
page.on("console", message => { if (message.type() === "error" && !message.text().includes("Unknown CPU vendor")) problems.push(message.text()); });
page.on("request", request => { if (!request.url().startsWith(origin) && !/^(blob|data):/.test(request.url())) requests.push(request.url()); });
const shot = async name => { if (shots) await page.screenshot({ path: join(shots, `${name}.png`) }); };
const perform = async (sign, seed, options) => { await page.evaluate(args => window.__perform(...args), [sign, seed, options]); await page.waitForFunction(() => window.__performing() === 0); await page.waitForTimeout(900); };
const tab = name => page.getByRole("navigation", { name: "Personal signs" }).getByRole("button", { name, exact: true }).click();
const teach = async (label, sign, seeds, kind) => {
  await page.getByLabel("Word or name").fill(label);
  if (kind) await page.getByLabel("What is it?").selectOption(kind);
  await page.getByRole("button", { name: "Start recording" }).click();
  for (const seed of seeds) await perform(sign, seed, { frames: 22 + seed % 5, noise: 0.012 });
};

try {
  await page.goto(`${origin}/adapt-lab`);
  await page.getByText("Matching with the ASL V3.1 embedding.").waitFor({ timeout: 90_000 });
  await shot("1-start");
  await page.getByRole("button", { name: "Start camera" }).click();
  await page.getByText(/Bring your hands into view/).waitFor({ timeout: 30_000 });

  // Teach two signs.
  await teach("Adam", "circle", [1, 2, 3], "name");
  await page.getByRole("status").filter({ hasText: /takes|Record it once more|You can save/ }).waitFor(); // advice from the takes themselves
  await shot("2-teaching");
  await page.getByRole("button", { name: "Save 3 examples" }).click();
  await page.getByRole("heading", { name: "Adam is saved" }).waitFor();
  await perform("circle", 21, { frames: 24, noise: 0.012 });
  await page.getByText(/of 1 recognised/).waitFor();
  await shot("3-test");
  await page.getByRole("button", { name: "Teach another sign" }).click();
  await teach("Break please", "slide", [11, 12, 13], "gesture");
  await page.getByRole("button", { name: /^Save \d examples?$/ }).click();
  await page.getByRole("heading", { name: "Break please is saved" }).waitFor();

  // Correct a result. Learning from it needs the setting and a tick for this example.
  await tab("Try");
  await perform("circle", 31, { frames: 24, noise: 0.012 });
  await page.getByRole("button", { name: /Correct it|Tell SignRelay what it was/ }).click();
  assert.equal(await page.getByLabel(/Also learn from this example/).count(), 0, "learning must be off by default");
  await page.getByRole("button", { name: "Cancel" }).click();
  await tab("Settings");
  await page.getByLabel(/Let me add corrections as examples/).click();
  await page.getByText("You can now choose to learn from a correction.").waitFor(); // saved
  await tab("Try");
  await perform("circle", 32, { frames: 26, noise: 0.012 });
  await page.getByRole("button", { name: /Correct it|Tell SignRelay what it was/ }).click();
  await page.getByLabel("What did you sign?").fill("adam");
  await page.getByLabel(/Also learn from this example/).check();
  await shot("4-correct");
  await page.getByRole("button", { name: "Correct and learn" }).click();
  await page.getByText(/added to your personal signs/).or(page.getByRole("button", { name: "Learn it anyway" })).waitFor();
  if (await page.getByRole("button", { name: "Learn it anyway" }).count()) await page.getByRole("button", { name: "Learn it anyway" }).click();
  await page.getByText(/added to your personal signs/).waitFor();
  await tab("My signs");
  await page.getByText("Name sign · 4 examples").waitFor();
  await page.getByRole("button", { name: /^Undo last learning/ }).click();
  await page.getByText("Name sign · 3 examples").waitFor();

  // Everything survives a reload.
  await page.reload();
  await tab("My signs");
  await page.getByRole("button", { name: /^Adam/ }).click();
  await shot("5-vocabulary");
  await page.getByRole("button", { name: "Delete example 1 of Adam" }).click();
  await page.getByText("Name sign · 2 examples").waitFor();

  // Encrypted backup, complete deletion, restore.
  await tab("Settings");
  await page.getByPlaceholder("Passphrase (optional)").fill("correct horse");
  const [download] = await Promise.all([page.waitForEvent("download"), page.getByRole("button", { name: "Download backup" }).click()]);
  const path = await download.path();
  await shot("6-settings");
  page.on("dialog", dialog => dialog.accept());
  await page.getByRole("button", { name: "Delete all personal data" }).click();
  await page.getByText("All personal learning data was deleted.").waitFor();
  await page.locator('input[type="file"]').setInputFiles(path);
  await page.getByPlaceholder("Backup passphrase").fill("wrong");
  await page.getByRole("button", { name: "Add to my signs" }).click();
  await page.getByText(/passphrase/i).last().waitFor();
  await page.getByPlaceholder("Backup passphrase").fill("correct horse");
  await page.getByRole("button", { name: "Add to my signs" }).click();
  await page.getByText(/Imported 5 examples: 2 new signs/).waitFor();
  // Switched off: no matching worker and no model, also after a reload. Signs are kept.
  await page.getByLabel(/personal/i).and(page.getByRole("checkbox")).first().click(); // changes once it is saved
  await page.getByText("Personal matching is off. Turn it on in Settings.").waitFor();
  const loaded = []; page.on("request", request => { if (/adapt\.worker|asl-v31|ort-wasm/.test(request.url())) loaded.push(request.url()); });
  await page.reload();
  await page.getByText("Personal matching is off. Turn it on in Settings.").waitFor(); await page.waitForTimeout(1500);
  assert.deepEqual(loaded, [], "nothing is loaded while personal recognition is off");
  await tab("Settings");
  await page.getByLabel(/personal/i).and(page.getByRole("checkbox")).first().click();
  await page.getByText("Matching with the ASL V3.1 embedding.").waitFor({ timeout: 60_000 });
  await tab("My signs");
  await page.getByRole("button", { name: /^Adam/ }).waitFor();
  // Another language starts empty.
  await page.locator("header select").selectOption("bsl");
  await tab("My signs");
  await page.getByText("No personal signs yet").waitFor();

  await page.setViewportSize({ width: 390, height: 844 });
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), "no sideways scrolling on a phone");
  await shot("7-phone");
  assert.deepEqual(requests, [], "nothing may leave the site");
  assert.deepEqual(problems, [], "no page errors");
  console.log("Adapt browser smoke passed: teach, test, correct, undo, reload, delete, encrypted backup, restore, off and on, language separation.");
} catch (error) {
  await shot("failure"); console.error(problems.slice(0, 5)); throw error;
} finally { await browser.close(); }
