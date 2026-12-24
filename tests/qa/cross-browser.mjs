// The main journeys in Firefox and WebKit, through the standard WebDriver protocol.
//   node tests/qa/cross-browser.mjs firefox <geckodriver> <firefox> [--only regex] [--out dir]
//   node tests/qa/cross-browser.mjs webkit <WebKitWebDriver> <MiniBrowser> [--only regex] [--out dir]
// Both need a display: put "xvfb-run -a" in front on a server, and for Firefox
// without a graphics card LIBGL_ALWAYS_SOFTWARE=1.
// WebKit here is WebKitGTK on Linux. It shares its engine with Safari, not its
// camera, voices or permissions, so it does not stand in for an iPhone or a Mac.
import { spawn } from "node:child_process";
import { mkdirSync, writeFileSync } from "node:fs";
import { createServer } from "node:net";
import { join } from "node:path";
import { assert, instruments, pause, serve, startRelay, until } from "./harness.mjs";

const [kind, driver, binary, ...rest] = process.argv.slice(2), only = rest.includes("--only") ? new RegExp(rest[rest.indexOf("--only") + 1]) : /./;
if (!["firefox", "webkit"].includes(kind) || !driver || !binary) throw new Error("Usage: node tests/qa/cross-browser.mjs firefox|webkit <driver> <browser> [--out dir]");
const out = rest[rest.indexOf("--out") + 1] && rest.includes("--out") ? rest[rest.indexOf("--out") + 1] : `outputs/qa/${kind}`;
mkdirSync(out, { recursive: true });
const freePort = () => new Promise(resolve => { const s = createServer(); s.listen(0, "127.0.0.1", () => { const { port } = s.address(); s.close(() => resolve(port)); }); });

const port = await freePort(), service = spawn(driver, [`--port=${port}`], { stdio: "ignore" });
const call = async (method, path, body) => {
  const response = await fetch(`http://127.0.0.1:${port}${path}`, { method, headers: { "Content-Type": "application/json" }, body: body && JSON.stringify(body), signal: AbortSignal.timeout(60000) });
  const { value } = await response.json();
  if (!response.ok) throw new Error(`${value?.error}: ${value?.message}`.slice(0, 400));
  return value;
};
const capabilities = kind === "firefox"
  ? { browserName: "firefox", "moz:firefoxOptions": { binary, args: [], prefs: { "webgl.force-enabled": true, "media.navigator.streams.fake": true, "media.navigator.permission.disabled": true, "datareporting.policy.dataSubmissionEnabled": false } } }
  : { "webkitgtk:browserOptions": { binary, args: ["--automation", "--enable-mock-capture-devices=true", "--enable-media-stream=true", "--enable-webgl=true"] } };
// WebKitGTK has no WebGL in workers, which Safari 17 and later do have. Its hand
// tracking can't run, so the interface is checked with a controlled tracker.
const tracking = kind === "webkit" ? "controlled" : "real";
const relay = await startRelay(await serve()), options = { firstRun: false, speech: "simulated" };
const rule = { match: /./ }; relay.rules.push(rule);
const instrument = extra => { rule.script = instruments.replace("__OPTIONS__", JSON.stringify({ recognition: "controlled", tracking, ...options, ...extra })); };

let id, info;
const evaluate = expression => call("POST", `/session/${id}/execute/sync`, { script: `return (${expression})`, args: [] });
const click = async name => {
  const button = `[...document.querySelectorAll('button')].find(b => (b.textContent.trim() === ${JSON.stringify(name)} || b.getAttribute('aria-label') === ${JSON.stringify(name)}) && b.getClientRects().length && !b.disabled)`;
  await until(() => evaluate(`!!(${button})`), `No usable button "${name}"`); await evaluate(`(${button}).click()`);
};
const press = async key => { const value = { Enter: "\uE007", Escape: "\uE00C", Tab: "\uE004", Backspace: "\uE003" }[key] ?? key;
  await call("POST", `/session/${id}/actions`, { actions: [{ type: "key", id: "keys", actions: [...value].flatMap(v => [{ type: "keyDown", value: v }, { type: "keyUp", value: v }]) }] }); };
const open = async (path = "/") => { await call("POST", `/session/${id}/url`, { url: relay.origin + path });
  await until(() => evaluate("Object.keys(document.querySelector('[role=radio], .workspace-page, main') ?? {}).some(k => k.startsWith('__reactFiber'))"), "The page did not hydrate", 30000); };
const words = () => evaluate("[...document.querySelectorAll('.transcript-entry .word')].map(e => e.textContent)");
const camera = () => evaluate("document.querySelector('.camera-stage')?.dataset.camera ?? null");
const start = async () => { await open(); await evaluate("sessionStorage.clear()"); await open(); await click("Start signing");
  await until(async () => ["active", "error", "denied"].includes(await camera()), "The camera never settled", 60000);
  assert.equal(await camera(), "active", (await evaluate("document.querySelector('.camera-stage').innerText")).replace(/\s+/g, " ")); };
const suggest = async text => { await evaluate(`void window.__qa.emit(${JSON.stringify(text)})`); await until(() => evaluate(`document.querySelector('.relay-decision .primary')?.getAttribute('aria-label') === ${JSON.stringify(`Add to transcript: ${text}`)}`), `"${text}" is not on screen`); };
const add = async text => { await suggest(text); await click(`Add to transcript: ${text}`); await until(async () => (await words()).at(-1) === text, `"${text}" was not added`); };
const size = (width, height) => call("POST", `/session/${id}/window/rect`, { width, height });

const checks = {
  "every page opens without errors": async () => {
    for (const path of ["/", "/privacy", "/languages", "/about", "/research", "/terms"]) {
      const response = await fetch(relay.origin + path); if (!response.ok) continue;
      await open(path); await pause(150); assert.deepEqual(await evaluate("window.__qa.errors"), [], path);
    }
  },
  "the introduction works without a camera": async () => {
    instrument({ firstRun: true }); await open(); await evaluate("localStorage.clear()"); await open(); await click("Start signing");
    await until(() => evaluate("!!document.querySelector('[data-guide]')"), "No introduction"); assert.equal(await evaluate("window.__qa.tracks.length"), 0);
  },
  "the camera starts and hands are tracked, or the page says why not": async () => {
    instrument({ tracking: "real" });
    await open(); await click("Start signing"); await until(async () => /active|error/.test(await camera()), "The camera neither starts nor says why not", 60000);
    if (await camera() === "error") return { message: (await evaluate("document.querySelector('.camera-stage').innerText")).replace(/\s+/g, " ") };
    await pause(6000);
    const seen = await evaluate("({ frames: window.__qa.frameTimes.length, tracking: window.__qa.trackingMs.slice(-20).sort((a, b) => a - b)[10], delegate: window.__qa.delegate, errors: window.__qa.errors })");
    assert.equal(await camera(), "active", JSON.stringify(seen)); assert.deepEqual(seen.errors, []); assert.ok(seen.frames > 10, JSON.stringify(seen));
    return seen;
  },
  "a suggestion is added with a click and with Enter, and dismissed with Escape": async () => {
    await start(); await add("Hello"); await suggest("World"); await press("Enter");
    await until(async () => (await words()).length === 2, "Enter did not add the word");
    await suggest("Wrong"); await press("Escape"); await until(() => evaluate("!document.querySelector('.relay-decision')"), "Escape did not dismiss the word");
    assert.deepEqual(await words(), ["Hello", "World"]);
  },
  "edit, remove, undo and reload keep the right words": async () => {
    await start(); for (const text of ["One", "Two", "Three"]) await add(text);
    await evaluate("[...document.querySelectorAll('.word')][1].click()"); await click("Remove Two"); assert.deepEqual(await words(), ["One", "Three"]);
    await click("Undo"); assert.deepEqual(await words(), ["One", "Two", "Three"]);
    await evaluate("[...document.querySelectorAll('.word')][2].click()"); await click("Edit Three"); await press("!"); await press("Enter");
    await until(async () => (await words()).length === 3 && (await words())[2].includes("!"), "The edit was lost");
    const kept = await words(); await open(); await click("Start signing"); await until(async () => (await words()).length === 3, "The transcript is gone after a reload"); assert.deepEqual(await words(), kept);
  },
  "a removed word is not spoken": async () => {
    await start(); await evaluate("document.querySelector('.speech-controls input').click()"); await evaluate("void (window.__qa.wordMs = 1500)");
    await add("One"); await add("Wrong"); await evaluate("[...document.querySelectorAll('.word')][1].click()"); await click("Remove Wrong"); await pause(2200);
    assert.deepEqual(await evaluate("window.__qa.heard"), ["One"]);
  },
  "speech exists, or its absence is explained": async () => {
    instrument({ speech: "native" }); await start(); await add("Hello"); await click("Speak"); await pause(1500);
    const seen = await evaluate("({ api: typeof speechSynthesis, voices: window.speechSynthesis?.getVoices().length ?? null, message: document.querySelector('.transcript-message').textContent, speaking: window.speechSynthesis?.speaking ?? null })");
    assert.ok(seen.speaking || seen.message, JSON.stringify(seen)); return seen;
  },
  "pausing releases the camera, and it starts again": async () => {
    await start(); await click("Pause camera"); assert.equal(await evaluate("window.__qa.liveTracks()"), 0);
    await click("Start camera"); await until(async () => await camera() === "active", "The camera did not restart", 60000); assert.equal(await evaluate("window.__qa.liveTracks()"), 1);
  },
  "the recognition model loads and runs": async () => {
    instrument({ recognition: "real" }); await open("/?perf"); await click("Start signing");
    const state = () => evaluate("document.querySelector('[data-perf-stages]')?.textContent.match(/Model (ready|failed|loading|not-started)[^·]*/)?.[0].trim() ?? document.querySelector('.camera-stage')?.innerText");
    await until(async () => /ready|failed/.test(await state() ?? ""), "The model never became ready", 60000); assert.match(await state(), /ready/);
  },
  "nothing overflows sideways between a phone and a large screen": async () => {
    await start(); await add("Hello"); const seen = {};
    for (const [w, h] of [[500, 800], [768, 1024], [1024, 768], [1366, 768], [1920, 1080]]) {
      await size(w, h); await pause(250);
      const [inner, extra] = await evaluate("[innerWidth, document.documentElement.scrollWidth - innerWidth]"); seen[`${w}×${h}`] = extra; assert.ok(extra <= 0, `${w}×${h}: ${extra}px wider than ${inner}`);
      writeFileSync(join(out, `${w}x${h}.png`), Buffer.from(await call("GET", `/session/${id}/screenshot`), "base64"));
    }
  },
};

Object.assign(checks, {
  "ending the session deletes the words, and they do not come back": async () => {
    await start(); await add("Secret"); await click("End session"); await evaluate("[...document.querySelectorAll('dialog[open] button')].find(b => b.textContent === 'End session').click()");
    await until(() => evaluate("/Session ended/.test(document.body.innerText)"), "No confirmation"); assert.equal(await evaluate("window.__qa.liveTracks()"), 0);
    assert.equal(await evaluate("[...Object.values(localStorage), ...Object.values(sessionStorage)].join().includes('Secret')"), false);
    await open(); await click("Start signing"); await until(async () => await camera() === "active", "The camera did not start", 60000); assert.deepEqual(await words(), []);
  },
  "a private session stores no words": async () => {
    await start(); await click("Settings"); await click("Start a private session"); await click("Close settings"); await add("Whisper"); await pause(300);
    assert.equal(await evaluate("[...Object.values(localStorage), ...Object.values(sessionStorage)].join().includes('Whisper')"), false);
  },
  "another camera can be chosen where there are two": async () => {
    await start(); await add("Hello"); await pause(500);
    const list = "document.querySelector('.select-field select')", using = () => evaluate("document.querySelector('video').srcObject?.getVideoTracks()[0]?.label ?? null");
    if (!await evaluate(`!!${list}`)) return { cameras: await evaluate("window.__cameras ?? 'one, so there is nothing to choose'") };
    const first = await using(); await evaluate(`void (() => { const s = ${list}; s.value = [...s.options].find(o => o.value !== s.value).value; s.dispatchEvent(new Event('change', { bubbles: true })); })()`);
    await until(async () => { const now = await using(); return now && now !== first; }, "The camera did not change"); await pause(500);
    assert.equal(await evaluate("window.__qa.liveTracks()"), 1); assert.equal(await camera(), "active"); assert.deepEqual(await words(), ["Hello"]); return { from: first, to: await using() };
  },
  "the camera starts and stops twenty times": async () => { // QA-027: one crash was once seen while tracking started.
    instrument({ tracking: "real" }); await open(); await click("Start signing"); const frames = [];
    for (let i = 0; i < 20; i++) {
      await until(async () => await camera() === "active", `Start ${i + 1} failed`, 58000);
      const before = await evaluate("window.__qa.frameTimes.length"); await until(async () => await evaluate("window.__qa.frameTimes.length") > before + 2, `No hand tracking after start ${i + 1}`, 30000); frames.push(i);
      await click("Pause camera"); await click("Start camera");
    }
    assert.deepEqual(await evaluate("window.__qa.errors"), []); return { starts: frames.length };
  },
  // Last: it stops the server.
  "a return visit without a connection opens the translator": async () => {
    instrument({ recognition: "real" }); await open("/?perf"); if (!await evaluate("'serviceWorker' in navigator")) return { service_worker: "not available in this browser build" };
    await click("Start signing"); await until(async () => await camera() === "active", "The camera did not start", 60000);
    await until(() => evaluate("[...document.querySelectorAll('#settings-offline + p')].some(p => /ASL/.test(p.textContent))"), "Never ready offline", 58000);
    await relay.stop(); stopped = true; await open("/?perf"); await click("Start signing"); await until(async () => await camera() === "active", "The camera did not start offline", 60000);
    await until(() => evaluate("/Model ready/.test(document.querySelector('[data-perf-stages]')?.textContent ?? '')"), "The model did not start offline", 58000);
  },
});
let stopped = false;

const results = [];
try {
  await until(() => call("GET", "/status").then(() => true), "The driver did not start");
  for (const [title, run] of Object.entries(checks)) {
    if (!only.test(title)) continue;
    let error, evidence; const began = Date.now();
    try {
      instrument();
      const session = await call("POST", "/session", { capabilities: { alwaysMatch: capabilities } }); id = session.sessionId; info ??= `${session.capabilities.browserName} ${session.capabilities.browserVersion}`;
      await size(1280, 860); evidence = await run();
    } catch (failure) { error = failure; if (id) await call("GET", `/session/${id}/screenshot`).then(png => writeFileSync(join(out, `${title.slice(0, 40).replace(/\W+/g, "-")}.png`), Buffer.from(png, "base64"))).catch(() => {}); }
    if (id) await call("DELETE", `/session/${id}`).catch(() => {}); id = undefined;
    results.push({ browser: info, title, status: error ? "FAIL" : "pass", error: error?.message.slice(0, 600), evidence });
    console.log(`${error ? "✗" : "✓"} ${info ?? kind}: ${title} (${((Date.now() - began) / 1000).toFixed(1)} s)${error ? `\n    ${error.message.split("\n").slice(0, 4).join(" ")}` : evidence ? `\n    ${JSON.stringify(evidence)}` : ""}`);
  }
} finally { service.kill(); if (!stopped) await relay.stop(); }
writeFileSync(join(out, "results.json"), JSON.stringify(results, null, 2) + "\n");
process.exitCode = results.some(({ status }) => status === "FAIL") ? 1 : 0;
