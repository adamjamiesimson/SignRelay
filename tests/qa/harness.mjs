// Shared harness for the independent QA suite (docs/qa/INDEPENDENT_AUDIT.md).
// Drives the built export in out/ with the project's own Chrome launcher.
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { chmodSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { createServer as createHttpServer } from "node:http";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { startChrome } from "../../scripts/diagnostics/chrome-session.mjs";

export { assert };
export const instruments = readFileSync(new URL("./page-instruments.js", import.meta.url), "utf8");
export const pause = ms => new Promise(resolve => setTimeout(resolve, ms));

/** Wait for a state, never for a duration. `reason` becomes the failure message. */
export async function until(check, reason, ms = 15000) {
  const deadline = Date.now() + ms; let last;
  do { try { last = await check(); if (last) return last; } catch (error) { last = error; } await pause(40); } while (Date.now() < deadline);
  throw new assert.AssertionError({ message: `${reason} (waited ${ms} ms; last: ${last instanceof Error ? last.message : JSON.stringify(last)})` });
}

const freePort = () => new Promise((resolve, reject) => {
  const probe = createServer(); probe.once("error", reject);
  probe.listen(0, "127.0.0.1", () => { const { port } = probe.address(); probe.close(() => resolve(port)); });
});

/** The project's own static server on a free port. */
export async function serve(port) {
  port ??= await freePort();
  const child = spawn(process.execPath, ["scripts/serve-export.mjs", "--host", "127.0.0.1", "--port", String(port)], { stdio: "ignore" });
  const origin = `http://127.0.0.1:${port}`;
  await until(async () => (await fetch(origin)).ok, "The static server did not start. Is there a build in out/?");
  return { origin, port, stop: () => new Promise(resolve => { if (child.exitCode !== null || child.signalCode !== null) { resolve(); return; } child.once("exit", resolve); child.kill(); }) };
}

/**
 * A relay in front of a server, for slow, failing and changed files. Unlike the
 * browser's own emulation it also applies to workers. Change `rules` at any time:
 * { match: RegExp, status?, delayMs?, bytesPerSecond?, cutAfter?, body?, script? } (script: added to the start of HTML pages)
 */
export async function startRelay(server) {
  const port = await freePort(), rules = [], log = [];
  const http = createHttpServer(async (request, response) => {
    const rule = rules.find(({ match }) => match.test(request.url)) ?? {};
    const entry = { url: request.url, at: Date.now(), bytes: 0 }; log.push(entry);
    try {
      if (rule.delayMs) await pause(rule.delayMs);
      if (rule.status) { response.writeHead(rule.status, { "Cache-Control": "no-store" }); response.end(); return; }
      const known = !rule.script && !rule.body && request.headers["if-none-match"];
      const upstream = await fetch(server.origin + request.url, { headers: known ? { "If-None-Match": known } : {} }), original = rule.body ? Buffer.from(rule.body) : Buffer.from(await upstream.arrayBuffer());
      // With a script, for browsers driven through WebDriver. WebKit also applies upgrade-insecure-requests
      // to 127.0.0.1, where there is no https (QA-020), so the page would load without any scripts.
      const adapt = text => text.replace(/;?\s*upgrade-insecure-requests/, "");
      const bytes = rule.script && upstream.headers.get("content-type")?.includes("text/html") ? Buffer.from(adapt(original.toString()).replace("<head>", () => `<head><script>${rule.script}</script>`)) : original;
      const headers = Object.fromEntries([...upstream.headers].filter(([name]) => !["connection", "keep-alive", "transfer-encoding", "content-length"].includes(name)).map(([name, value]) => [name, rule.script ? adapt(value) : value]));
      if (upstream.status === 304) { response.writeHead(304, headers); response.end(); return; } // the browser may use its copy
      response.writeHead(upstream.status, { ...headers, "Content-Length": bytes.length });
      if (!rule.bytesPerSecond && !rule.cutAfter) { response.end(bytes); entry.bytes = bytes.length; return; }
      const chunk = Math.max(1024, Math.ceil((rule.bytesPerSecond ?? 1e9) / 20));
      for (let at = 0; at < bytes.length && !response.destroyed; at += chunk) {
        if (rule.cutAfter && at >= rule.cutAfter) { response.destroy(); return; }
        response.write(bytes.subarray(at, at + chunk)); entry.bytes = Math.min(bytes.length, at + chunk);
        if (rule.bytesPerSecond) await pause(50);
      }
      response.end();
    } catch { response.destroy(); }
  });
  await new Promise(resolve => http.listen(port, "127.0.0.1", resolve));
  return { origin: `http://127.0.0.1:${port}`, port, rules, log, stop: async () => { http.closeAllConnections(); await new Promise(resolve => http.close(resolve)); await server.stop(); } };
}

/** Chrome limited to some of this computer's cores, and its process id for memory readings. */
function launcher(executable, cores) {
  const folder = mkdtempSync(join(tmpdir(), "signrelay-qa-")), file = join(folder, "chrome"), pid = join(folder, "pid");
  writeFileSync(file, `#!/bin/sh\necho $$ > '${pid}'\nexec ${cores ? `taskset -c 0-${cores - 1} ` : ""}'${executable}' "$@"\n`); chmodSync(file, 0o755);
  return { file, pid: () => Number(readFileSync(pid, "utf8")), remove: () => rmSync(folder, { recursive: true, force: true }) };
}
/** Memory of a process and everything it started, in MB, shared pages counted once (Linux only). */
export function memoryMb(root) {
  const parents = new Map(readdirSync("/proc").filter(name => /^\d+$/.test(name)).flatMap(name => { try { return [[Number(name), Number(readFileSync(`/proc/${name}/stat`, "utf8").split(") ").at(-1).split(" ")[1])]]; } catch { return []; } }));
  let total = 0;
  for (const id of parents.keys()) { let at = id; while (at > 1 && at !== root) at = parents.get(at) ?? 0; if (at !== root) continue;
    try { total += Number(readFileSync(`/proc/${id}/smaps_rollup`, "utf8").match(/^Pss:\s+(\d+)/m)[1]); } catch { /* it has gone */ } }
  return Math.round(total / 1024);
}

/**
 * @param {object} options
 * @param {"controlled"|"real"} [options.recognition] controlled: the check decides what the worker says
 * @param {"controlled"|"real"} [options.tracking]
 * @param {"simulated"|"native"|"missing"} [options.speech]
 * @param {boolean} [options.relay] app.server.rules then controls the network
 * @param {number} [options.cores] limit Chrome to this many processor cores (Linux)
 * @param {boolean} [options.firstRun] leave the introduction due, as for a new visitor
 */
export async function openApp(executable, options = {}) {
  const { chromeArgs = [], path = "/", init = "", relay = false, cores, ...page } = { recognition: "controlled", tracking: "controlled", speech: "simulated", firstRun: false, ...options };
  const server = relay ? await startRelay(await serve()) : await serve();
  const chrome = launcher(executable, cores);
  const browser = await startChrome(chrome.file, { extraArgs: chromeArgs }).catch(async error => { await server.stop(); chrome.remove(); throw error; });
  const { evaluate, send } = browser;
  const requests = [];
  browser.onEvent(({ method, params }) => { if (method === "Network.requestWillBeSent") requests.push({ url: params.request.url, method: params.request.method, body: params.request.postData }); });
  await send("Page.addScriptToEvaluateOnNewDocument", { source: instruments.replace("__OPTIONS__", JSON.stringify(page)) + `;${init}` });
  await send("Emulation.setDeviceMetricsOverride", { width: 1280, height: 860, deviceScaleFactor: 1, mobile: false });
  const quoted = JSON.stringify;
  const app = {
    ...browser, browser, server, requests, memoryMb: () => memoryMb(chrome.pid()), origin: server.origin,
    async open(to = path) {
      await send("Page.navigate", { url: server.origin + to });
      await app.hydrated();
    },
    hydrated: () => until(() => evaluate("Object.keys(document.querySelector('[role=radio], .workspace-page, main') ?? {}).some(k => k.startsWith('__reactFiber'))"), "The page did not hydrate", 30000),
    async reload() {
      await evaluate("window.__before = true");
      await send("Page.reload");
      await until(() => evaluate("!window.__before"), "The page did not reload");
      await app.hydrated();
    },
    async wipe() { await send("Storage.clearDataForOrigin", { origin: server.origin, storageTypes: "all" }); },
    /** A visible, enabled button by its text or accessible name. */
    button: name => `[...document.querySelectorAll('button')].find(b => (b.textContent.trim() === ${quoted(name)} || b.getAttribute('aria-label') === ${quoted(name)}) && b.checkVisibility() && !b.disabled)`,
    has: name => evaluate(`!!(${app.button(name)})`),
    async click(name) { await until(() => app.has(name), `No usable button "${name}"`); await evaluate(`(${app.button(name)}).click()`); },
    text: selector => evaluate(`document.querySelector(${quoted(selector)})?.textContent ?? null`),
    sees: pattern => evaluate(`${pattern}.test(document.body.innerText)`),
    async key(key, { code = key, keyCode = { Enter: 13, Escape: 27, Tab: 9, Backspace: 8, Delete: 46, ArrowRight: 39, ArrowLeft: 37, " ": 32 }[key] ?? 0, modifiers = 0, repeat = false } = {}) {
      const text = key === "Enter" ? "\r" : key === " " ? " " : undefined;
      await send("Input.dispatchKeyEvent", { type: "keyDown", key, code, windowsVirtualKeyCode: keyCode, modifiers, autoRepeat: repeat, ...(text ? { text } : {}) });
      await send("Input.dispatchKeyEvent", { type: "keyUp", key, code, windowsVirtualKeyCode: keyCode, modifiers });
    },
    type: text => send("Input.insertText", { text }),
    async start({ language } = {}) {
      await app.open();
      if (language) {
        await evaluate(`localStorage.setItem('signrelay.language.v1', ${quoted(language)})`);
        await app.reload();
      }
      await app.click("Start signing");
      await app.active();
    },
    active: () => until(() => evaluate("document.querySelector('.camera-stage')?.dataset.camera === 'active'"), "The camera did not become active", 60000),
    camera: () => evaluate("document.querySelector('.camera-stage')?.dataset.camera ?? null"),
    words: () => evaluate("[...document.querySelectorAll('.transcript-entry .word, .transcript-entry p')].filter(e => e.tagName !== 'P' || !e.querySelector('.word')).map(e => e.textContent)"),
    /** What the controlled worker reports, without waiting for the page. */
    emit: (text, extra = {}) => evaluate(`window.__qa.emit(${quoted(text)}, ${quoted(extra)})`),
    /** Words that wait for a decision, in the order shown. */
    waiting: () => evaluate("(() => { const list = [...document.querySelectorAll('.relay-words li .relay-word')]; return (list.length ? list : [...document.querySelectorAll('.relay-strip[data-suggestion] .candidate-bar .relay-word')]).map(e => e.textContent); })()"),
    /** A suggestion from the controlled worker, once it is on screen. */
    async suggest(text, extra = {}) {
      await evaluate(`window.__qa.emit(${quoted(text)}, ${quoted(extra)})`);
      await until(() => evaluate(`document.querySelector('.relay-decision .primary')?.getAttribute('aria-label') === ${quoted(`Add to transcript: ${text}`)}`), `The suggestion "${text}" is not on screen`);
    },
    /** Add a word the way its language does today: decide on a suggestion, or accept the worker's confirmation. */
    async add(text) {
      const before = (await app.words()).length;
      const shared = await evaluate("document.querySelector('main').dataset.aslEngine !== 'v3.1'");
      if (shared) await evaluate(`window.__qa.emit(${quoted(text)}, { type: 'confirmed' })`); else await app.suggest(text);
      await until(async () => {
        await evaluate("document.querySelector('.relay-decision .primary')?.click()");
        return (await app.words()).length === before + 1;
      }, `"${text}" was not added`);
    },
    async selectWord(text) {
      await evaluate(`[...document.querySelectorAll('.word')].find(b => b.textContent === ${quoted(text)}).click()`);
      await until(() => app.has(`Remove ${text}`), `Selecting "${text}" shows no actions`);
    },
    autoSpeak: on => evaluate(`(() => { const box = document.querySelector('.speech-controls input'); if (box.checked !== ${on}) box.click(); })()`),
    language: id => evaluate(`(() => { const s = document.querySelector('select[aria-label="Change sign language"]'); s.value = ${quoted(id)}; s.dispatchEvent(new Event('change', { bubbles: true })); })()`),
    heard: () => evaluate("window.__qa.heard"),
    silent: () => until(() => evaluate("!speechSynthesis.speaking && !speechSynthesis.pending"), "Speech did not finish"),
    viewport: (width, height, mobile = width < 900) => send("Emulation.setDeviceMetricsOverride", { width, height, deviceScaleFactor: 1, mobile }),
    async screenshot() { return Buffer.from((await send("Page.captureScreenshot", { format: "png" })).data, "base64"); },
    async close() { await browser.close().catch(() => {}); await server.stop(); chrome.remove(); },
  };
  return app;
}
