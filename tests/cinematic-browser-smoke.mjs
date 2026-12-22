// Run against the full static export: node tests/cinematic-browser-smoke.mjs CHROME ORIGIN
import assert from "node:assert/strict";
import { setTimeout as delay } from "node:timers/promises";
import { startChrome } from "../scripts/diagnostics/chrome-session.mjs";

const [executable, origin] = process.argv.slice(2);
assert(executable && origin, "Supply Chromium and the SignRelay URL");
const browser = await startChrome(executable, { extraArgs: ["--enable-unsafe-swiftshader"] });
const { evaluate, send } = browser;
const shell = chapter => `.tutorial-shell[data-chapter="${chapter}"]`;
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
const next = async chapter => { await click(".tutorial-actions .cine-primary"); await until(exists(shell(chapter))); };
const jump = async chapter => { await click(`.tutorial-progress li:nth-child(${chapter}) button`); await until(exists(shell(chapter))); };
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
async function point(selector, x = 0.5, y = 0.5) {
  return evaluate(`(() => {
    const element = document.querySelector(${JSON.stringify(selector)});
    element.scrollIntoView({ behavior: "instant", block: "center" });
    const b = element.getBoundingClientRect();
    return { x: Math.round(b.left + b.width * ${x}), y: Math.round(b.top + b.height * ${y}) };
  })()`);
}
const ready = () => until("document.querySelector('.cine-hand')?.dataset.graphics === 'ready'", "Particle WebGL was not ready");
const onboarding = () => evaluate("JSON.parse(localStorage.getItem('signrelay.onboarding.v2'))?.status ?? null");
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
    window.cameraRequests = window.particleFrames = window.particleDisposals = window.exactLandmarks = 0;
    Object.defineProperty(navigator, "clipboard", { value: { writeText: async text => { window.copiedExample = text; } } });
    window.speechSynthesis.speak = utterance => { window.spokenExample = utterance.text; };
    const draw = WebGLRenderingContext.prototype.drawArrays;
    const destroy = WebGLRenderingContext.prototype.deleteBuffer;
    WebGLRenderingContext.prototype.drawArrays = function(...args) {
      if (this.canvas.classList.contains("cine-hand-canvas")) {
        window.particleFrames++;
        if (args[2] === 21) window.exactLandmarks++;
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
  let freed = await evaluate("window.particleDisposals");
  await start();
  await until(`${exists(shell(1))} && window.particleDisposals > ${freed}`, "First-time entry did not release hero resources");
  await until("document.querySelector('.tutorial-shell').dataset.introduction === 'playing'", "Entry path reveal missing");
  await ready();
  await send("Input.dispatchMouseEvent", { type: "mouseMoved", ...await point(".cine-hand", 0.61, 0.46) });
  assert.equal(await evaluate("document.querySelector('.tutorial-progress li:last-child button').disabled"), true);
  await key("ArrowRight", 39);
  assert.ok(await evaluate(exists(shell(1))));
  await button("Show 21 landmarks");
  await until("document.querySelector('.cine-hand').dataset.landmarkView === 'true' && window.exactLandmarks > 0", "The particle hand did not resolve into 21 points");
  freed = await evaluate("window.particleDisposals");
  await next(2);
  await until(`window.particleDisposals > ${freed} && !document.querySelector(".cine-hand-canvas")`, "Leaving the hand scene retained WebGL buffers");
  await click(".tutorial-actions .button");
  await until(exists(shell(1)));
  assert.equal(await evaluate("document.activeElement.id"), "tutorial-title");
  await key("ArrowRight", 39);
  await until(exists(shell(2)));
  await evaluate("document.querySelector('.cine-carousel').focus()");
  await key("ArrowRight", 39);
  const current = () => evaluate("document.querySelector('.cine-carousel-controls p').textContent");
  assert.doesNotMatch(await current(), /American Sign Language/);
  const beforeDrag = await current();
  await delay(500);
  const drag = await point(".cine-carousel-viewport", 0.68);
  assert.ok(await evaluate(`!!document.elementFromPoint(${drag.x}, ${drag.y})?.closest(".cine-carousel-viewport")`), "Carousel pointer target is obscured");
  await send("Input.dispatchMouseEvent", { type: "mousePressed", ...drag, button: "left", clickCount: 1 });
  await until("document.querySelector('.cine-carousel').dataset.dragging === 'true'", "Carousel did not capture the pointer");
  await send("Input.dispatchMouseEvent", { type: "mouseMoved", x: drag.x - 70, y: drag.y, button: "left", buttons: 1 });
  await send("Input.dispatchMouseEvent", { type: "mouseMoved", x: drag.x - 155, y: drag.y, button: "left", buttons: 1 });
  await send("Input.dispatchMouseEvent", { type: "mouseReleased", x: drag.x - 155, y: drag.y, button: "left", clickCount: 1 });
  await until(`document.querySelector(".cine-carousel-controls p").textContent !== ${JSON.stringify(beforeDrag)}`, "Mouse drag did not rotate the selector");
  await button("Signer-taught");
  assert.match(await current(), /Signer-taught/);
  await click(".tour-language summary");
  await until(exists(".tour-language input"));
  await evaluate("document.querySelector('.tour-language input').focus()");
  await send("Input.insertText", { text: "British" });
  await until("document.querySelectorAll('.tour-language [role=radio]').length === 1", "Search did not limit results");
  await click(".tour-language [role=radio]");
  await until("document.querySelector('.tour-note strong').textContent === 'British Sign Language'");
  await next(3);
  assert.equal(await evaluate("localStorage.getItem('signrelay.language.v1')"), "bsl");
  await until(`(() => {
    const canvas = document.querySelector(".cine-reveal-canvas");
    const overlay = document.querySelector(".cine-reveal-overlay");
    return canvas?.width > 300 && overlay?.complete && overlay.naturalWidth > 0;
  })()`, "Tracking reveal assets did not initialize");
  await delay(450);
  const reveal = await point(".cine-reveal-canvas", 0.37, 0.48);
  assert.ok(await evaluate(`document.elementFromPoint(${reveal.x}, ${reveal.y})?.matches(".cine-reveal-canvas")`), "Tracking pointer target is obscured");
  const fluidActive = "document.querySelector('.cine-reveal-canvas')?.dataset.fluid === 'active'";
  for (let i = 0; i < 35 && !(await evaluate(fluidActive)); i++) {
    const x = reveal.x + (i % 10) * 10;
    await send("Input.dispatchMouseEvent", { type: "mouseMoved", x, y: reveal.y });
    await delay(75);
  }
  await until(fluidActive, "Pointer did not activate the fluid reveal");
  await button("Light up the path");
  await until("document.querySelector('#tracking-plate').dataset.tracking === 'true' && !document.querySelector('.cine-reveal-canvas')");
  await next(4);
  await button("Add to transcript");
  await until(exists(".tour-demo-actions"));
  assert.equal(await evaluate("document.querySelector('.cine-device-screen').dataset.stage"), "4");
  await button("Edit");
  await evaluate("document.querySelector('.tour-demo-toolbar input').focus()");
  await key("End", 35);
  await send("Input.insertText", { text: " Welcome!" });
  await button("Save edit");
  await button("Copy");
  await until("window.copiedExample === 'Hello. Welcome!'");
  await button("Speak");
  await until("window.spokenExample === window.copiedExample");
  await button("Remove");
  await until("document.querySelector('.tour-demo-status').textContent === 'Word removed.'");
  await next(5);
  await until(exists(".personal-example input"));
  await button("Simulate recording");
  await until("document.querySelector('.tour-recorder').dataset.recorderStep === '2'");
  assert.equal(await evaluate("localStorage.getItem('signrelay.history.v1')"), null);
  assert.equal(await evaluate("window.cameraRequests"), 0);
  await next(6);
  assert.match(await evaluate("document.querySelector('.tour-finale').innerText"), /British Sign Language/);
  await button("Open translator");
  await until(exists(".workspace-page"));
  assert.equal(await onboarding(), "completed");
  assert.equal(await evaluate("document.querySelector('.workspace-title p').textContent"), "British Sign Language");
  assert.equal(await evaluate("window.cameraRequests"), 0);
  const idleFrames = await evaluate("window.particleFrames");
  await delay(250);
  assert.equal(await evaluate("window.particleFrames"), idleFrames, "A decorative render loop survived in the translator");
  await button("Start camera");
  await until("document.body.textContent.includes('Camera permission was denied')");
  assert.equal(await evaluate("window.cameraRequests"), 1);

  await button("Take a tour");
  await until(exists(shell(1)));
  assert.equal(await evaluate("window.cameraRequests"), 1);
  await send("Page.reload");
  await start();
  await until(exists(".workspace-page"));
  assert.equal(await evaluate("document.querySelector('.workspace-title p').textContent"), "British Sign Language");
  assert.equal(await evaluate("window.cameraRequests"), 0);
  await evaluate("document.querySelector('.workspace-page summary:last-of-type')?.scrollIntoView()");
  await evaluate(`(() => { const clear = [...document.querySelectorAll("button")].find(b => b.textContent.trim() === "Clear local data"); clear.closest("details").open = true; })()`);
  await button("Clear local data");
  await until("!localStorage.getItem('signrelay.onboarding.v2') && !localStorage.getItem('signrelay.language.v1')");
  await send("Page.reload");
  await start();
  await until(exists(shell(1)));

  await navigate("translator");
  await until(exists(shell(1)));
  assert.equal(await onboarding(), null);
  await button("Show 21 landmarks");
  await next(2);
  await next(3);
  await button("Light up the path");
  await next(4);
  await button("Add to transcript");
  await next(5);
  await button("Simulate recording");
  await next(6);

  for (const [width, height] of [[1920, 1080], [1440, 900], [1280, 720], [768, 1024], [390, 844], [360, 800]]) {
    await metrics(width, height, width < 800);
    for (let chapter = 1; chapter <= 6; chapter++) {
      await jump(chapter);
      assert.equal(await evaluate("document.documentElement.scrollWidth <= innerWidth"), true, `${width}×${height}, chapter ${chapter} overflows`);
      assert.equal(await evaluate("document.querySelectorAll('.tutorial-scene').length"), 1);
      assert.equal(await evaluate("document.querySelector('[aria-current=step]')?.getAttribute('aria-label')?.includes('Chapter " + chapter + " of 6')"), true);
      if (chapter === 4) { await button("Add to transcript"); await until(exists(".tour-demo-actions")); }
      if (width <= 390 && (chapter === 2 || chapter === 4)) {
        const control = chapter === 2 ? ".tour-language summary" : ".tour-demo-toolbar button";
        await evaluate("document.fonts.ready.then(() => true)");
        assert.ok(await evaluate(`document.querySelector(${JSON.stringify(control)}).getBoundingClientRect().bottom <= document.querySelector(".tutorial-actions").getBoundingClientRect().top`),
          `The chapter ${chapter} practice control falls below the footer at ${width}×${height}`);
      }
    }
  }
  await metrics(390, 844, true);
  await send("Emulation.setTouchEmulationEnabled", { enabled: true });
  await jump(2);
  await delay(500);
  const beforeTouch = await current();
  const touch = await point(".cine-carousel-viewport", 0.73);
  await send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [touch] });
  await send("Input.dispatchTouchEvent", { type: "touchMove", touchPoints: [{ x: touch.x - 70, y: touch.y }] });
  await send("Input.dispatchTouchEvent", { type: "touchMove", touchPoints: [{ x: touch.x - 155, y: touch.y }] });
  await send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
  await until(`document.querySelector(".cine-carousel-controls p").textContent !== ${JSON.stringify(beforeTouch)}`, "Touch did not rotate the carousel");
  await send("Emulation.setEmulatedMedia", { features: [{ name: "prefers-reduced-motion", value: "reduce" }] });
  await jump(1);
  await until("document.querySelector('.tutorial-shell').dataset.motion === 'off'");
  await button("Show 21 landmarks");
  assert.equal(await evaluate("document.querySelectorAll('.cine-hand-canvas').length"), 0);
  await jump(3);
  await button("Light up the path");
  await until("document.querySelector('#tracking-plate').dataset.tracking === 'true'");
  assert.equal(await evaluate("document.querySelectorAll('.tutorial-shell canvas').length"), 0);
  await send("Emulation.setEmulatedMedia", { features: [{ name: "prefers-reduced-motion", value: "no-preference" }] });
  await send("Page.addScriptToEvaluateOnNewDocument", { source: `
    const get = HTMLCanvasElement.prototype.getContext;
    HTMLCanvasElement.prototype.getContext = function(type, ...args) {
      return type.startsWith("webgl") ? null : get.call(this, type, ...args);
    };
  ` });
  await send("Page.reload");
  await start();
  await until(exists(shell(1)));
  await until(exists(".cine-hand-canvas"));
  assert.equal(await evaluate("getComputedStyle(document.querySelector('.cine-hand-poster')).opacity"), "1");
  console.log("Cinematic onboarding passed: six chapters and viewports, gesture controls, persistence and reset, camera denial, reduced motion and WebGL recovery and cleanup.");
} finally {
  await browser.close().catch(error => { if (process.platform !== "win32" || error.code !== "EBUSY") throw error; });
}
