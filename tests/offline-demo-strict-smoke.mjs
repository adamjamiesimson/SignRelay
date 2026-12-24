// Strict offline demo check. Three layers:
//  1. enforcement: Chrome goes through a local deny-all proxy, so nothing leaves;
//  2. attribution: every request from the page and from every worker it starts
//     (auto-attached over DevTools) must be loopback, data: or blob:;
//  3. the proxy log may contain only hosts that idle headless Chrome contacts on
//     about:blank by itself (sign-in, GCM, connectivity). Any other host fails. Runs the ASL demo path end to end with
// a synthetic fake camera (no hands); it proves offline operation, not accuracy.
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { createServer } from "node:http";
import { startChrome } from "../scripts/diagnostics/chrome-session.mjs";
import { ASL_V31_ASSET_PINS, ASL_V31_MODEL_FILE, ASL_V31_TRACKER_FILE } from "../lib/asl-v31-assets.mjs";

const executable = process.argv[2];
// --self-test plants an outbound fetch in the page and in a worker and passes only if both are caught.
const selfTest = process.argv.includes("--self-test");
if (!executable) throw new Error("Usage: node tests/offline-demo-strict-smoke.mjs <chrome> (after npm run demo:prepare)");
const port = 18400 + Math.floor(Math.random() * 400), origin = `http://127.0.0.1:${port}`;
const pause = ms => new Promise(resolve => setTimeout(resolve, ms));
async function until(check, reason, attempts = 600) {
  for (let i = 0; i < attempts; i++) { if (await check()) return; await pause(100); }
  throw new Error(reason);
}
const loopback = url => { try { const { protocol, hostname } = new URL(url); return ["data:", "blob:", "about:", "chrome:", "devtools:"].includes(protocol) || ["127.0.0.1", "localhost", "[::1]"].includes(hostname); } catch { return false; } };

// Browser-initiated services only. Page and worker requests are still captured
// over CDP, and the deny-all proxy still refuses every outbound tunnel.
export const QUIET_CHROME = ["--disable-background-networking", "--disable-component-update", "--disable-sync", "--disable-default-apps", "--no-pings",
  "--disable-domain-reliability", "--disable-client-side-phishing-detection", "--disable-breakpad", "--no-default-browser-check",
  "--disable-features=AutofillServerCommunication,OptimizationHints,OptimizationGuideModelDownloading,MediaRouter,Translate,NetworkTimeServiceQuerying,SafeBrowsing,InterestFeedContentSuggestions,CertificateTransparencyComponentUpdater,SignInProfileCreation,AccountConsistency"];
// Tunnels the browser process itself opens, which the deny-all proxy refuses.
// Measured with an about:blank tab only: the first three on Chromium 141
// headless; www.gstatic.com and update.googleapis.com on the CI runner's
// branded Google Chrome even with QUIET_CHROME. This list never excuses a page
// or worker request: those are checked separately over CDP, and the self-test
// plants a page request to one of these hosts to prove it is still caught.
export const BROWSER_INTERNAL_HOSTS = new Set(["www.google.com:443", "accounts.google.com:443", "android.clients.google.com:443",
  "www.gstatic.com:443", "update.googleapis.com:443"]);
// Chromium 156 also sends its component-update check over HTTP when a
// deny proxy refuses TLS. Reproduced on about:blank. CDP page/worker traffic
// is checked independently, including the self-test below.
const browserInternal = line => BROWSER_INTERNAL_HOSTS.has(line.replace(/^CONNECT /, ""))
  || /^POST http:\/\/update\.googleapis\.com\/service\/update2\/json(?:\?|$)/.test(line);
const outbound = [];
const deny = createServer((request, response) => { outbound.push(`${request.method} ${request.url}`); response.writeHead(403); response.end(); });
// Chrome may reset a refused tunnel; a reset socket is expected, not a test failure.
deny.on("connect", (request, socket) => { socket.on("error", () => {}); outbound.push(`CONNECT ${request.url}`); socket.end("HTTP/1.1 403 Forbidden\r\n\r\n"); });
deny.on("clientError", (_error, socket) => socket.destroy());
await new Promise(resolve => deny.listen(0, "127.0.0.1", resolve));
const server = spawn(process.execPath, ["scripts/serve-export.mjs", "--host", "127.0.0.1", "--port", String(port)], { stdio: "ignore" });
let browser;
try {
  await until(async () => { try { return (await fetch(origin)).ok; } catch { return false; } }, "No static server");
  const manifest = await (await fetch(`${origin}/runtime-manifest.json`)).json();
  assert.equal(manifest.profile, "asl-demo", "Serve the ASL demo export (npm run demo:prepare)");
  assert.equal(manifest.asl_engine?.version, "engine-v3.1", "Serve the V3.1 demo export");
  assert.equal(manifest.asl_engine?.model_sha256, ASL_V31_ASSET_PINS[ASL_V31_MODEL_FILE].sha256);
  // Chrome's own background services (sync, autofill, component updates, time
  // queries) are switched off so the proxy log measures only what SignRelay does.
  browser = await startChrome(executable, { dismissOnboarding: true,  proxy: `http://127.0.0.1:${deny.address().port}`, extraArgs: QUIET_CHROME });
  const pageRequests = [], workers = [], instrumentationErrors = [], detached = new Set();
  browser.onEvent(message => {
    if (message.method === "Target.detachedFromTarget") detached.add(message.params.sessionId);
    if (message.method === "Network.requestWillBeSent") pageRequests.push(message.params.request.url);
    if (message.method === "Target.attachedToTarget") {
      const { sessionId, targetInfo } = message.params;
      workers.push(targetInfo.url);
      // A service worker answers only once it runs. What it requests before it is observed still meets the deny-all proxy.
      if (targetInfo.type === "service_worker") void browser.send("Runtime.runIfWaitingForDebugger", {}, sessionId).catch(() => {});
      void (async () => {
        try {
          await browser.send("Network.enable", {}, sessionId);
          await browser.send("Network.setCacheDisabled", { cacheDisabled: true }, sessionId);
          // CDP auto-attach covers direct children. Repeat for nested workers.
          await browser.send("Target.setAutoAttach", { autoAttach: true, waitForDebuggerOnStart: true, flatten: true }, sessionId);
        } catch (error) {
          // The worker is still held before its first line here. If the page closed it in that state
          // (pausing the camera right after the pose helper started), it ran nothing and requested nothing.
          for (let i = 0; i < 20 && !detached.has(sessionId); i++) await pause(50);
          if (!detached.has(sessionId)) instrumentationErrors.push(`${targetInfo.url}: ${error}`);
        }
        finally { await browser.send("Runtime.runIfWaitingForDebugger", {}, sessionId).catch(() => {}); }
      })();
    }
  });
  await browser.send("Target.setAutoAttach", { autoAttach: true, waitForDebuggerOnStart: true, flatten: true });
  await browser.send("Network.setCacheDisabled", { cacheDisabled: true });
  const evaluate = browser.evaluate;
  const click = text => evaluate(`(() => { const b=[...document.querySelectorAll('button')].find(b=>b.textContent.trim()===${JSON.stringify(text)}); if(!b||b.disabled) throw new Error('Missing button '+${JSON.stringify(text)}); b.click(); })()`);
  await browser.send("Page.addScriptToEvaluateOnNewDocument", { source: `(() => { window.__qaTracks = [];
    const get = navigator.mediaDevices.getUserMedia.bind(navigator.mediaDevices);
    navigator.mediaDevices.getUserMedia = async options => { const stream = await get(options); window.__qaTracks.push(...stream.getTracks()); return stream; }; })();` });
  // The export's CSP would already stop a planted fetch; the self-test bypasses it
  // so the leak reaches the network layer, as it would after a CSP regression.
  if (selfTest) await browser.send("Page.setBypassCSP", { enabled: true });
  await browser.send("Page.navigate", { url: `${origin}/?perf` });
  const hydrated = () => evaluate("Object.keys(document.querySelector('[role=radio]') ?? {}).some(k=>k.startsWith('__reactFiber'))");
  const active = () => evaluate("document.querySelector('.status-badge')?.textContent === 'Active'");
  const tracksEnded = () => evaluate("window.__qaTracks.length > 0 && window.__qaTracks.every(t => t.readyState === 'ended')");
  await until(hydrated, "Welcome screen did not hydrate");
  assert.equal(await evaluate("window.isSecureContext"), true, "Loopback must be a secure context for camera access");
  const visited = ["/"];
  let offlineReady = false;
  await click("Start signing");
  await until(active, "ASL vision did not start offline");
  // Long enough for one full 5 s throughput window after the first readout tick.
  await pause(6500);
  const perf = await evaluate("document.querySelector('[data-perf]')?.textContent");
  const throughputWarning = await evaluate("document.querySelector('[data-perf-warning]')?.textContent ?? null");
  const status = await evaluate("document.querySelector('.recognition-state')?.textContent.trim()");
  const statusKey = await evaluate("document.querySelector('.recognition-state')?.dataset.status");
  await click("Pause camera");
  await until(tracksEnded, "Camera tracks were not released");
  await until(() => evaluate("navigator.serviceWorker.ready.then(({ active }) => !!active)"), "The service worker never took over");
  offlineReady = true;
  if (!selfTest) {
    const requestsBefore = pageRequests.length;
    await browser.send("Page.reload", { ignoreCache: true });
    await until(hydrated, "Welcome screen did not hydrate after reload");
    await click("Start signing");
    await until(active, "ASL vision did not restart offline after uncached reload");
    const restarted = pageRequests.slice(requestsBefore);
    assert.ok(restarted.some(url => url.includes("/vision/models/hand_landmarker.task")), "Reload did not request a fresh local hand model");
    assert.ok(restarted.some(url => url.includes("/workers/recognition.worker.js")), "Reload did not request a fresh recognition worker");
    await click("Pause camera");
    await until(tracksEnded, "Reloaded camera tracks were not released");
  }
  for (const path of ["/languages", "/models", "/privacy"]) {
    await browser.send("Page.navigate", { url: `${origin}${path}` });
    await until(() => evaluate(`location.pathname === ${JSON.stringify(path)} && document.readyState === 'complete'`), `${path} did not load`);
    visited.push(path);
  }
  if (selfTest) await evaluate(`(() => { fetch('https://example.org/signrelay-self-test').catch(() => {});
    fetch('https://www.gstatic.com/signrelay-self-test').catch(() => {});
    new Worker(URL.createObjectURL(new Blob(["fetch('https://cdn.jsdelivr.net/npm/signrelay-self-test').catch(() => {})"], { type: "text/javascript" }))); })()`);
  await pause(1500);
  assert.deepEqual(instrumentationErrors, [], "A worker's network requests could not be observed");
  const leaked = pageRequests.filter(url => !loopback(url));
  if (selfTest) {
    assert.ok(leaked.includes("https://example.org/signrelay-self-test"), "Self-test: page leak was not detected");
    assert.ok(leaked.includes("https://cdn.jsdelivr.net/npm/signrelay-self-test"), "Self-test: worker leak was not detected");
    assert.ok(leaked.includes("https://www.gstatic.com/signrelay-self-test"), "Self-test: a page request to a browser-internal host was excused");
    assert.ok(outbound.some(line => line.includes("example.org")), "Self-test: the deny proxy did not see the page leak");
    console.log(JSON.stringify({ self_test: "passed", detected: leaked, refused_by_proxy: outbound.filter(line => !browserInternal(line)) }));
    process.exitCode = 0;
  } else {
  assert.deepEqual(leaked, [], `The page requested non-loopback URLs: ${leaked.join(", ")}`);
  const unexplained = outbound.filter(line => !browserInternal(line));
  assert.deepEqual(unexplained, [], `Outbound connections were attempted: ${unexplained.join(", ")}`);
  assert.ok(workers.some(url => url.includes("recognition.worker.js")), "The recognition worker was not observed, so its requests were not checked");
  assert.ok(workers.some(url => url.includes(ASL_V31_TRACKER_FILE)), "The V3.1 tracker was not observed, so its requests were not checked");
  assert.ok(workers.some(url => url.endsWith("/sw.js")), "The service worker was not observed");
  assert.match(perf ?? "", /assets self-hosted/, "The ?perf readout must confirm self-hosted assets");
  assert.match(perf ?? "", /recognition running, 0 recoveries · hand tracked in 0% of frames/, "Recognition restarted, or the readout lost its worker and tracking fields");
  assert.equal(status, "Ready");
  assert.equal(statusKey, "waiting-for-hands");
  console.log(JSON.stringify({ passed: true, profile: manifest.profile, asl_engine: manifest.asl_engine, recognition_worker_sha256: manifest.recognition_worker_sha256,
    pages: visited, page_and_worker_requests: pageRequests.length, workers_observed: [...new Set(workers.map(url => new URL(url).pathname))],
    non_loopback_requests: 0, service_worker: offlineReady, uncached_restart: "passed", refused_browser_internal: [...new Set(outbound)], perf_readout: perf,
    // Headless frame rates say nothing about the demo laptop; recorded, not asserted.
    throughput_warning: throughputWarning,
    environment: "headless Chromium behind a deny-all proxy, synthetic fake camera (no hands); proves offline operation only" }));
  }
} catch (error) {
  console.error(JSON.stringify({ outbound, errors: browser?.errors?.slice(-10) }));
  throw error;
} finally { await browser?.close(); server.kill(); deny.close(); }
