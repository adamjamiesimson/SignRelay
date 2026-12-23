// First-run introduction: it comes first, never starts a camera by itself,
// resumes, can be finished without a camera, keeps examples apart from real
// words and never reports a sign as read when it was not. Recognition messages
// are controlled; tracking uses Chromium's fake camera.
//   node tests/introduction-browser-smoke.mjs /path/to/chrome
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { startChrome } from "../scripts/diagnostics/chrome-session.mjs";

const executable = process.argv[2];
if (!executable) throw new Error("Usage: node tests/introduction-browser-smoke.mjs <chrome>");
const port = 18000 + Math.floor(Math.random() * 1000), origin = `http://127.0.0.1:${port}`;
const server = spawn(process.execPath, ["scripts/serve-export.mjs", "--port", String(port)], { stdio: "ignore" });
const pause = ms => new Promise(resolve => setTimeout(resolve, ms));
async function until(check, description, attempts = 100) {
  for (let i = 0; i < attempts; i++) { if (await check()) return; await pause(100); }
  throw new Error(description);
}
const checks = [];
let browser;
try {
  browser = await startChrome(executable, { proxy: null });
  const { evaluate, send } = browser;
  await send("Page.addScriptToEvaluateOnNewDocument", { source: `(() => {
    if (!navigator.mediaDevices) return; // about:blank
    window.__cameraRequests = 0; window.__spoken = [];
    const media = navigator.mediaDevices, native = media.getUserMedia.bind(media);
    media.getUserMedia = options => { window.__cameraRequests++;
      return window.__deny ? Promise.reject(new DOMException('Denied', 'NotAllowedError')) : native(options); };
    window.SpeechSynthesisUtterance = class { constructor(text) { this.text = text; } };
    Object.defineProperty(window, 'speechSynthesis', { configurable: true, value: { speak: u => window.__spoken.push(u.text), cancel() {} } });
    const Native = window.Worker; window.__workers = [];
    window.Worker = class { constructor(url, options) {
        if (!String(url).includes('recognition.worker.js')) return new Native(url, options);
        window.__workers.push(this); }
      postMessage(message) { this.session = message.session;
        if (message.type === 'frame') this.onmessage?.({ data: { type: 'analysis', session: this.session, frameId: message.frameId, state: 'listening', candidate: null, confidence: 0, bufferSize: 0 } }); }
      terminate() { this.closed = true; } };
    window.__suggest = text => { const worker = window.__workers.filter(w => !w.closed).at(-1);
      worker.onmessage({ data: { type: 'suggestion', session: worker.session, text, gloss: text.toUpperCase(), confidence: .9, timestamp: Date.now(), source: 'model' } }); };
  })();` });
  await until(async () => fetch(origin).then(r => r.ok).catch(() => false), "Server unavailable");
  const click = text => evaluate(`(() => { const b=[...document.querySelectorAll('button')].find(b=>b.getClientRects().length && [b.getAttribute('aria-label'), b.textContent.trim()].includes(${JSON.stringify(text)})); if(!b||b.disabled) throw new Error('Missing button '+${JSON.stringify(text)}); b.click(); })()`);
  const step = () => evaluate("document.querySelector('.guide')?.dataset.step ?? null");
  const reach = name => until(async () => await step() === name, `Introduction did not reach ${name}`, 300);
  const guideText = () => evaluate("document.querySelector('.guide')?.innerText ?? ''");
  const words = () => evaluate("[...document.querySelectorAll('.transcript-entry p')].map(p => p.textContent)");
  const requests = () => evaluate("window.__cameraRequests");
  const record = () => evaluate("JSON.parse(localStorage.getItem('signrelay.introduction.v1'))");
  const choose = value => evaluate(`document.querySelector('.guide input[value=${value}]').click()`);
  const press = async (key, keyCode) => { for (const type of ["keyDown", "keyUp"]) await send("Input.dispatchKeyEvent", { type, key, code: key, windowsVirtualKeyCode: keyCode, ...(key === "Enter" && type === "keyDown" ? { text: "\r" } : {}) }); };
  const open = async () => {
    await send("Page.navigate", { url: "about:blank" });
    await send("Page.navigate", { url: origin });
    await until(() => evaluate("Object.keys(document.querySelector('[role=radio]') ?? {}).some(k=>k.startsWith('__reactFiber'))"), "Home did not hydrate");
    await pause(100);
    await click("Start signing");
  };

  // First run, forwards and backwards. Nothing touches the camera.
  await open(); await reach("intro");
  await click("Begin"); await reach("purpose");
  assert.equal(await evaluate("[...document.querySelectorAll('.guide-actions .primary')][0].disabled"), true, "A purpose must be chosen first");
  await click("Back"); await reach("intro");
  await click("Begin"); await reach("purpose"); await choose("speak");
  await until(() => evaluate("!document.querySelector('.guide-actions .primary').disabled"), "Choosing a purpose did not enable Continue");
  await click("Continue"); await reach("language");
  assert.equal(await evaluate("document.activeElement?.id"), "guide-title", "Focus must follow to the new step");
  await click("Continue with ASL"); await reach("camera");
  assert.equal(await requests(), 0, "The introduction asked for the camera without an action");
  checks.push("first run starts with the introduction; back works; no camera without an action");

  // Interruption: leaving keeps the place.
  await click("Do this later");
  assert.equal(await evaluate("!!document.querySelector('.hero')"), true, "Leaving must return to the start page");
  await open(); await reach("camera");
  assert.match(await guideText(), /Your place was kept/);
  assert.equal(await requests(), 0);
  checks.push("leaves at any time and resumes after a reload");

  // Denied permission explains itself and is not a dead end.
  await evaluate("window.__deny = true"); await click("Turn on camera");
  await until(async () => /permission was denied/i.test(await guideText()), "Denied permission was not explained");
  assert.equal(await step(), "camera");
  await click("Continue without camera"); await reach("practice");
  checks.push("denied camera explains recovery and offers a way on");

  // Without a camera the word is an example, called one, and added the same way.
  assert.match(await evaluate("document.querySelector('.recognition-state').textContent"), /Example/);
  assert.match(await evaluate("document.querySelector('.demo-stage').innerText"), /Demonstration/);
  await evaluate("document.activeElement?.blur()"); await press("Enter", 13);
  await until(async () => (await words()).length === 0 && /example, not something read from you/.test(await guideText()), "The example was not labelled after adding");
  await click("Continue"); await reach("transcript");
  assert.deepEqual(await words(), ["Yes"]);
  assert.match(await evaluate("document.querySelector('.transcript-entry').textContent"), /example/);
  await click("Continue"); await reach("voice"); await click("Speak");
  assert.equal(await evaluate("window.__spoken.at(-1)"), "Yes");
  await click("Continue"); await reach("signs"); await click("Continue");
  await until(async () => await step() === null, "The introduction did not finish");
  assert.deepEqual(await words(), [], "Example words must leave with the introduction");
  assert.equal((await record()).status, "completed");
  assert.equal(await evaluate("localStorage.getItem('signrelay.history.v1')"), null, "Example words must never be saved");
  assert.equal(await evaluate("JSON.parse(localStorage.getItem('signrelay.settings.v1')).autoSpeak"), true, "The chosen purpose was not applied");
  checks.push("finishes without a camera; examples are labelled, removed and never saved");

  // Afterwards Start goes straight to signing.
  await open();
  await until(async () => await requests() === 1, "A returning visitor should go straight to the camera");
  assert.equal(await step(), null);
  await until(() => evaluate("document.querySelector('.status-badge')?.textContent === 'Active'"), "Camera did not start", 400);
  await evaluate("window.__suggest('Water')");
  await until(() => evaluate("document.querySelector('.candidate-bar .relay-word')?.textContent === 'Water'"), "Suggestion missing");
  assert.deepEqual(await words(), [], "A suggestion is not a word yet");
  await press("Escape", 27);
  await until(() => evaluate("!document.querySelector('.candidate-bar .relay-word')"), "Escape did not dismiss the suggestion");
  await evaluate("window.__suggest('Water')");
  await until(() => evaluate("!!document.querySelector('.candidate-bar .relay-word')"), "Suggestion missing");
  await press("Enter", 13);
  await until(async () => (await words()).join() === "Water", "Enter did not add the suggestion");
  checks.push("finished once, remembered; Enter adds and Escape dismisses a suggestion");

  // Replay with the camera already on, using real words and controlled suggestions.
  await click("Replay the introduction"); await reach("intro");
  await click("Begin"); await reach("purpose"); await choose("read"); await pause(100); await click("Continue"); await reach("language");
  await click("Continue with ASL"); await reach("position");
  assert.match(await guideText(), /Continue anyway/, "A missing person must not block the introduction");
  await click("Continue anyway"); await reach("hands");
  assert.match(await guideText(), /Looking for a hand/, "No hand is visible, so none may be reported");
  await click("Continue anyway"); await reach("practice");
  assert.doesNotMatch(await guideText(), /read from your own hands/);
  await evaluate("window.__suggest('Book')");
  await until(async () => /It suggests Book\. If that is wrong/.test(await guideText()), "A wrong suggestion was not described honestly");
  await click("Not this");
  await evaluate("window.__suggest('Yes')");
  await until(async () => /It suggests Yes\. If that is what you signed/.test(await guideText()), "A matching suggestion must still be a question");
  assert.deepEqual(await words(), [], "Nothing may be added before the person decides");
  await click("Add");
  await until(async () => /read from your own hands, and you added it/.test(await guideText()), "Success was not reported after adding");
  await click("Continue"); await reach("transcript");
  assert.deepEqual(await words(), ["Water", "Yes"], "Replaying must keep the existing transcript");
  await click("Close introduction");
  await until(async () => await step() === null, "Replay did not close");
  assert.deepEqual(await words(), ["Water", "Yes"]);
  assert.equal((await record()).status, "completed", "Closing a replay must not make the introduction due again");
  checks.push("replay keeps the transcript; suggestions stay questions until added; nothing is faked");

  // Reduced motion: the drawing is still and nothing animates.
  await send("Emulation.setEmulatedMedia", { features: [{ name: "prefers-reduced-motion", value: "reduce" }] });
  await evaluate("localStorage.removeItem('signrelay.introduction.v1')");
  await open(); await reach("intro"); await pause(500);
  assert.equal(await evaluate("document.getAnimations().filter(a => a.playState === 'running').length"), 0);
  const picture = () => evaluate("document.querySelector('.signing-hand').toDataURL()");
  const before = await picture(); await pause(700);
  assert.equal(await picture(), before, "The drawn hand moves although motion is reduced");
  checks.push("reduced motion shows a still drawing");
  assert.deepEqual(browser.errors, []);
  console.log(JSON.stringify({ passed: true, checks }));
} catch (error) {
  if (browser) console.error(JSON.stringify({ errors: browser.errors, page: await browser.evaluate("document.body.innerText.slice(0, 1500)").catch(() => null) }));
  throw error;
} finally { await browser?.close(); server.kill(); }
