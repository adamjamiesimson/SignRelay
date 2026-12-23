// PLAYWRIGHT names the installed package and CHROME the browser, when they are not the defaults.
// A real browser with the camera replaced by synthetic moving hands. Everything else is the shipped page.
import { createRequire } from "node:module";
import { join } from "node:path";
import { build } from "esbuild";

export async function openPage(origin, shots) {
  const { chromium } = createRequire(import.meta.url)(process.env.PLAYWRIGHT || "playwright");
  const fixture = await build({ entryPoints: ["tests/fixtures/adapt-clips.ts"], bundle: true, format: "iife", globalName: "__clips", write: false });
  const browser = await chromium.launch({ executablePath: process.env.CHROME || undefined, args: ["--use-fake-device-for-media-stream", "--use-fake-ui-for-media-stream"] });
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
  return { browser, context, page, problems, requests, shot, perform };
}
