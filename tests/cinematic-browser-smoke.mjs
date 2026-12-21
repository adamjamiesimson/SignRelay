// Run against the full static export: node tests/cinematic-browser-smoke.mjs CHROME ORIGIN
import assert from "node:assert/strict";
import { setTimeout as delay } from "node:timers/promises";
import { startChrome } from "../scripts/diagnostics/chrome-session.mjs";

const [executable, origin] = process.argv.slice(2);
assert(executable && origin, "Supply Chromium and the SignRelay URL");
const browser = await startChrome(executable, { extraArgs: ["--enable-unsafe-swiftshader"] });
const { evaluate, send } = browser;
const exists = selector => `!!document.querySelector(${JSON.stringify(selector)})`;
async function until(condition, description = condition) {
  let cause;
  for (let i = 0; i < 150; i++) {
    try { if (await evaluate(condition)) return; } catch (error) { cause = error; }
    await delay(100);
  }
  throw new Error(description, { cause });
}
const click = selector => evaluate(`document.querySelector(${JSON.stringify(selector)}).click()`);
async function button(name) {
  const find = `[...document.querySelectorAll("button")].find(b => b.textContent.trim() === ${JSON.stringify(name)} && !b.disabled)`;
  await until(`!!${find}`, `Missing button ${name}`);
  return evaluate(`${find}.click()`);
}
const start = async () => {
  await until("Object.keys(document.querySelector('.hero-actions button') ?? {}).some(k => k.startsWith('__reactFiber'))");
  await button("Start signing");
};
const metrics = (width, height, mobile = false) => send("Emulation.setDeviceMetricsOverride", { width, height, mobile, deviceScaleFactor: 1 });
const key = async (name, code) => {
  const data = { key: name, code: name, windowsVirtualKeyCode: code };
  await send("Input.dispatchKeyEvent", { ...data, type: "keyDown" });
  await send("Input.dispatchKeyEvent", { ...data, type: "keyUp" });
};
const ready = () => until("document.querySelector('.cine-hand')?.dataset.graphics === 'ready'", "Particle WebGL was not ready");
const onboarding = () => evaluate("JSON.parse(localStorage.getItem('signrelay.onboarding.v1'))?.status ?? null");
const navigate = (hash = "") => { const url = new URL(origin); url.hash = hash; return send("Page.navigate", { url: url.href }); };

try {
  await metrics(1440, 900);
  await send("Page.addScriptToEvaluateOnNewDocument", { source: `
    Object.defineProperty(navigator, "hardwareConcurrency", { value: 6 });
    Object.defineProperty(navigator, "deviceMemory", { value: 4 });
    navigator.mediaDevices.getUserMedia = async () => {
      window.cameraRequests++;
      throw new DOMException("Denied during browser smoke", "NotAllowedError");
    };
    if (!localStorage.getItem("signrelay.analytics-consent.v1")) localStorage.setItem("signrelay.analytics-consent.v1", JSON.stringify({ choice: "rejected", savedAt: Date.now() }));
    window.cameraRequests = window.particleFrames = window.particleDisposals = 0;
    Object.defineProperty(navigator, "clipboard", { value: { writeText: async text => { window.copiedExample = text; } } });
    window.speechSynthesis.speak = utterance => { window.spokenExample = utterance.text; };
    const draw = WebGLRenderingContext.prototype.drawArrays;
    const destroy = WebGLRenderingContext.prototype.deleteBuffer;
    WebGLRenderingContext.prototype.drawArrays = function(...args) {
      if (this.canvas.classList.contains("cine-hand-canvas")) {
        window.particleFrames++;
      }
      return draw.apply(this, args);
    };
    WebGLRenderingContext.prototype.deleteBuffer = function(...args) {
      if (this.canvas.classList.contains("cine-hand-canvas")) window.particleDisposals++;
      return destroy.apply(this, args);
    };
  ` });
  await navigate();
  await ready();
  assert.equal(await evaluate("document.querySelectorAll('.cine-carousel,.cine-reveal,.tour-product').length"), 0);
  await evaluate(`window.testGL = document.querySelector(".cine-hand-canvas").getContext("webgl").getExtension("WEBGL_lose_context"); window.testGL.loseContext()`);
  await until("!document.querySelector('.cine-hand').dataset.graphics", "Context loss left the canvas active");
  await delay(350);
  await evaluate("window.testGL.restoreContext()");
  await ready();
  const freed = await evaluate("window.particleDisposals");
  await start();
  await until(`${exists(".live-workspace")} && window.particleDisposals > ${freed}`, "Direct entry must release the hand scene");
  await until("document.activeElement.hasAttribute('data-camera-start')");
  assert.equal(await evaluate("window.cameraRequests"), 0);
  assert.equal(await onboarding(), null);
  await button("Change language");
  await click(".cine-picker summary");
  await until(exists(".cine-picker input"));
  await evaluate("document.querySelector('.cine-picker input').focus()");
  await send("Input.insertText", { text: "British" });
  await until("document.querySelectorAll('.cine-picker [role=radio]').length === 1");
  await click(".cine-picker [role=radio]");
  await until("localStorage.getItem('signrelay.language.v1') === 'bsl'");
  await button("Try an example");
  await until(exists(".practice-word"));
  assert.equal(await evaluate("document.querySelectorAll('.practice-page img, .practice-page canvas, .practice-page video').length"), 0);
  await button("Add to transcript");
  await until("document.activeElement.textContent.trim() === 'Speak'");
  await button("Edit");
  await until(exists(".practice-word input"));
  await key("End", 35);
  await send("Input.insertText", { text: " there" });
  await button("Save edit");
  await button("Copy");
  await until("window.copiedExample === 'Hello there'");
  await button("Speak");
  await until("window.spokenExample === window.copiedExample");
  await button("Remove");
  await until("document.querySelector('.practice-word [role=status]').textContent === 'Word removed.'");
  assert.equal(await evaluate("localStorage.getItem('signrelay.history.v1')"), null);
  await button("Open BSL translator");
  await until(exists(".live-workspace"));
  assert.equal(await onboarding(), "completed");
  assert.equal(await evaluate("document.querySelector('.workspace-language-select select').value"), "bsl");
  assert.equal(await evaluate("document.querySelectorAll('.transcript-entry').length"), 0);
  assert.equal(await evaluate("window.cameraRequests"), 0);
  await button("Start camera");
  await until("document.body.textContent.includes('Camera permission was denied')");
  assert.equal(await evaluate("window.cameraRequests"), 1);
  await evaluate("localStorage.removeItem('signrelay.onboarding.v1')");
  await button("Try an example");
  await until("document.activeElement.id === 'practice-title'");
  await key("Escape", 27);
  await until(exists(".live-workspace"));
  assert.equal(await onboarding(), "dismissed");
  await send("Page.reload");
  await start();
  await until(exists(".live-workspace"));
  assert.equal(await evaluate("document.querySelector('.workspace-language-select select').value"), "bsl");
  await evaluate(`(() => { const clear = [...document.querySelectorAll("button")].find(b => b.textContent.trim() === "Clear local data"); clear.closest("details").open = true; })()`);
  await button("Clear local data");
  await until("!localStorage.getItem('signrelay.onboarding.v1') && !localStorage.getItem('signrelay.language.v1')");
  await send("Page.reload");
  await start();
  await until(exists(".live-workspace"));
  for (const [width, height] of [[1920,1080], [1440,900], [1280,720], [768,1024], [390,844], [360,800]]) {
    await metrics(width, height, width < 800);
    await evaluate("document.fonts.ready.then(() => true)");
    assert.equal(await evaluate("document.documentElement.scrollWidth <= innerWidth"), true, "Workspace overflow at " + width);
    await button("Try an example");
    await until(exists(".practice-page"));
    await button("Add to transcript");
    await until(exists(".practice-actions"));
    assert.equal(await evaluate("document.documentElement.scrollWidth <= innerWidth"), true, "Practice overflow at " + width);
    await button("Close example");
    await until(exists(".live-workspace"));
    assert.equal(await evaluate("window.cameraRequests"), 0);
  }
  await send("Emulation.setEmulatedMedia", { features: [{ name: "prefers-reduced-motion", value: "reduce" }] });
  await button("Change language");
  await until(exists(".cine-home[data-motion=off]"));
  assert.equal(await evaluate("document.querySelectorAll('.cine-hand-canvas').length"), 0);
  await button("Try an example");
  await until(exists(".practice-word"));
  assert.equal(await evaluate("getComputedStyle(document.querySelector('.practice-word strong')).animationName"), "none");
  await button("Close example");
  await until(exists(".live-workspace"));
  await send("Emulation.setEmulatedMedia", { features: [{ name: "prefers-reduced-motion", value: "no-preference" }] });
  await send("Page.addScriptToEvaluateOnNewDocument", { source: `
    const get = HTMLCanvasElement.prototype.getContext;
    HTMLCanvasElement.prototype.getContext = function(type, ...args) {
      return type.startsWith("webgl") ? null : get.call(this, type, ...args);
    };
  ` });
  await send("Page.reload");
  await until(exists(".cine-home"));
  await until(exists(".cine-hand-canvas"));
  assert.equal(await evaluate("getComputedStyle(document.querySelector('.cine-hand-poster')).opacity"), "1");
  console.log("Direct entry, optional example, camera denial, language, responsive layouts and WebGL fallbacks passed.");
} finally {
  await browser.close().catch(error => { if (process.platform !== "win32" || error.code !== "EBUSY") throw error; });
}
