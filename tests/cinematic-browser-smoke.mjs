// Run against a served static export: node tests/cinematic-browser-smoke.mjs /path/to/chrome http://127.0.0.1:3000
import assert from "node:assert/strict";
import { setTimeout as delay } from "node:timers/promises";
import { startChrome } from "../scripts/diagnostics/chrome-session.mjs";

const [executable, origin] = process.argv.slice(2);
assert(executable && origin, "Supply the Chromium executable and SignRelay origin");
const browser = await startChrome(executable, { dismissOnboarding: true, extraArgs: ["--enable-unsafe-swiftshader"] });
const { evaluate, send } = browser;
async function until(condition, description) {
  let cause;
  for (let i = 0; i < 120; i++) {
    try {
      if (await evaluate(condition)) return;
    } catch (error) {
      cause = error;
    }
    await delay(100);
  }
  throw new Error(description, { cause });
}
const click = selector => evaluate(`document.querySelector(${JSON.stringify(selector)}).click()`);
const scroll = selector => evaluate(`document.querySelector(${JSON.stringify(selector)}).scrollIntoView({behavior:"instant", block:"center"})`);

try {
  await send("Emulation.setDeviceMetricsOverride", { width: 1280, height: 800, mobile: false, deviceScaleFactor: 1 });
  await send("Page.addScriptToEvaluateOnNewDocument", { source: `
    Object.defineProperty(navigator, "hardwareConcurrency", { value: 6 });
    Object.defineProperty(navigator, "deviceMemory", { value: 4 });
    navigator.mediaDevices.getUserMedia = () => new Promise(() => {});
    window.particleFrames = 0;
    window.particleDisposals = 0;
    const draw = WebGLRenderingContext.prototype.drawArrays;
    const destroy = WebGLRenderingContext.prototype.deleteBuffer;
    WebGLRenderingContext.prototype.drawArrays = function(...args) {
      if (this.canvas.classList.contains("cine-hand-canvas")) window.particleFrames++;
      return draw.apply(this,args);
    };
    WebGLRenderingContext.prototype.deleteBuffer = function(...args) {
      if (this.canvas.classList.contains("cine-hand-canvas")) window.particleDisposals++;
      return destroy.apply(this,args);
    };
  ` });
  await send("Page.navigate", { url: origin });
  await until("document.querySelector('.cine-hand')?.dataset.graphics === 'ready'", "The particle scene did not initialize");
  assert.equal(await evaluate("sessionStorage.getItem('signrelay.home-intro.v1')"), "seen");

  await evaluate(`window.testGL = document.querySelector(".cine-hand-canvas").getContext("webgl").getExtension("WEBGL_lose_context");
    window.testGL.loseContext();`);
  await until("!document.querySelector('.cine-hand').dataset.graphics", "Context loss did not revert to the poster");
  await delay(350);
  await evaluate("window.testGL.restoreContext()");
  await until("document.querySelector('.cine-hand').dataset.graphics === 'ready'", "Context restoration did not rebuild the scene");

  await evaluate(`(() => {
    const track = document.querySelector(".cine-product-steps").getBoundingClientRect();
    window.scrollTo({ top: scrollY + track.top + track.height * .78 - innerHeight * .6, behavior: "instant" });
  })()`);
  await until("document.querySelector('.cine-device-screen').dataset.stage === '3'", "Scrolling did not advance the device sequence");
  await click(".cine-product-steps li:last-child button");
  await until("document.querySelector('.cine-device-screen').dataset.stage === '4'", "The device stage button did not update the preview");

  await scroll("#sign-demo");
  await until("!!document.querySelector('.cine-reveal-canvas')", "Tracking reveal did not load near the viewport");
  await delay(250);
  const point = await evaluate(`(() => {
    const box = document.querySelector(".cine-reveal-canvas").getBoundingClientRect();
    return {x:Math.round(box.left+box.width*.37),y:Math.round(box.top+box.height*.48)};
  })()`);
  await send("Input.dispatchMouseEvent", { type: "mouseMoved", ...point });
  await until("document.querySelector('.cine-reveal-canvas')?.dataset.fluid === 'active'", "Pointer did not activate the fluid view");
  await click(".cine-reveal figcaption button");
  assert.equal(await evaluate("document.querySelector('#tracking-plate').dataset.tracking"), "true");
  assert.equal(await evaluate("document.querySelectorAll('.cine-reveal-canvas').length"), 0);

  await scroll(".cine-carousel");
  await evaluate("document.querySelector('.cine-carousel').focus({preventScroll:true})");
  await send("Input.dispatchKeyEvent", { type: "keyDown", key: "ArrowRight", code: "ArrowRight", windowsVirtualKeyCode: 39 });
  await send("Input.dispatchKeyEvent", { type: "keyUp", key: "ArrowRight", code: "ArrowRight", windowsVirtualKeyCode: 39 });
  await until("document.querySelector('.cine-carousel-controls p').textContent.includes('British Sign Language')", "Carousel keyboard navigation did not select the next workspace");
  const drag = await evaluate(`(() => {
    const box = document.querySelector(".cine-carousel-viewport").getBoundingClientRect();
    return { x: Math.round(box.left + box.width * .63), y: Math.round(box.top + box.height * .5) };
  })()`);
  await send("Input.dispatchMouseEvent", { type: "mousePressed", ...drag, button: "left", clickCount: 1 });
  await send("Input.dispatchMouseEvent", { type: "mouseMoved", x: drag.x - 170, y: drag.y, button: "left", buttons: 1 });
  await send("Input.dispatchMouseEvent", { type: "mouseReleased", x: drag.x - 170, y: drag.y, button: "left", clickCount: 1 });
  await until("!document.querySelector('.cine-carousel-controls p').textContent.includes('British Sign Language')", "Carousel drag did not rotate the cylinder");
  await click(".cine-language-switch button:nth-child(2)");
  await until("document.querySelector('.cine-carousel-controls p').textContent.includes('Signer-taught')", "Signer-taught group absent");
  assert.equal(await evaluate("document.documentElement.scrollWidth <= innerWidth"), true);
  const before = await evaluate("window.particleFrames");
  await delay(250);
  assert.equal(await evaluate("window.particleFrames"), before, "Offscreen particle rendering continued");
  await scroll(".cine-hero");
  await until("document.querySelector('.cine-hand').dataset.graphics === 'ready'", "Particle scene did not remount");
  await click(".cine-motion");
  await until("document.querySelector('.cine-home').dataset.motion === 'off'", "The motion preference did not update");
  assert.equal(await evaluate("document.querySelectorAll('.cine-hand-canvas,.cine-reveal-canvas').length"), 0);
  assert.equal(await evaluate("document.querySelector('.cine-motion').getAttribute('aria-pressed')"), "true");
  await click(".cine-motion");
  await until("document.querySelector('.cine-hand').dataset.graphics === 'ready'", "Particle scene did not resume");
  const freed = await evaluate("window.particleDisposals");
  const frames = await evaluate("window.particleFrames");
  await click(".hero-actions button");
  await until("!!document.querySelector('.workspace-page')", "Translator did not open");
  await until("!document.querySelector('.cine-home') && window.particleDisposals > " + freed, "The translator retained homepage GPU resources");
  await delay(220);
  assert.ok(await evaluate("window.particleFrames - " + frames + " < 4"), "Homepage draw loop continued in the workspace");

  await send("Emulation.setDeviceMetricsOverride", { width: 390, height: 844, mobile: true, deviceScaleFactor: 1 });
  await send("Emulation.setTouchEmulationEnabled", { enabled: true });
  await send("Emulation.setEmulatedMedia", { features: [{ name: "prefers-reduced-motion", value: "reduce" }] });
  await send("Page.navigate", { url: new URL("/?static-home-check", origin).href });
  await until("!!document.querySelector('.cine-home')", "Reduced-motion homepage absent");
  await delay(400);
  assert.equal(await evaluate("document.querySelector('.cine-home').dataset.motion"), "off");
  assert.equal(await evaluate("document.querySelectorAll('.cine-home canvas').length"), 0);
  assert.equal(await evaluate("document.querySelector('.cine-home').hasAttribute('data-introduction')"), false);
  await click(".cine-reveal figcaption button");
  await until("document.querySelector('#tracking-plate').dataset.tracking === 'true'", "Static landmark control did not work");
  await send("Emulation.setEmulatedMedia", { features: [{ name: "prefers-reduced-motion", value: "no-preference" }] });
  await send("Page.addScriptToEvaluateOnNewDocument", { source: `
    const get = HTMLCanvasElement.prototype.getContext;
    HTMLCanvasElement.prototype.getContext = function(type, ...args) {
      return type.startsWith("webgl") ? null : get.call(this, type, ...args);
    };
  ` });
  await send("Page.navigate", { url: new URL("/?no-webgl-check", origin).href });
  await until("!!document.querySelector('.cine-hand-canvas')", "WebGL fallback did not request a canvas");
  assert.equal(await evaluate("getComputedStyle(document.querySelector('.cine-hand-poster')).opacity"), "1");
  assert.equal(await evaluate("document.querySelector('.cine-home').hasAttribute('data-introduction')"), false);
  await scroll(".cine-carousel-viewport");
  const touch = await evaluate(`(() => {
    const box = document.querySelector(".cine-carousel-viewport").getBoundingClientRect();
    return { x: Math.round(box.left + box.width * .75), y: Math.round(box.top + box.height * .5) };
  })()`);
  await send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [touch] });
  await send("Input.dispatchTouchEvent", { type: "touchMove", touchPoints: [{ x: touch.x - 120, y: touch.y }] });
  await send("Input.dispatchTouchEvent", { type: "touchMove", touchPoints: [{ x: touch.x - 168, y: touch.y }] });
  await send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
  await until("!document.querySelector('.cine-carousel-controls p').textContent.includes('American Sign Language')", "Mobile touch did not rotate the cylinder");
  assert.ok(await evaluate("document.documentElement.scrollWidth <= innerWidth"));
  console.log("Cinematic browser smoke passed: WebGL restore and fallback, fluid, device stages, drag, touch, keyboard and workspace cleanup.");
} finally {
  await browser.close().catch(error => { if (process.platform !== "win32" || error.code !== "EBUSY") throw error; });
}
