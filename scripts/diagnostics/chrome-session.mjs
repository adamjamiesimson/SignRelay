import { spawn } from "node:child_process";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { TASKS_WASM_PATH } from "../../lib/vision-runtime.mjs";
const delay = ms => new Promise(resolve => setTimeout(resolve, ms));
export async function startChrome(executable, { forwardAssets = false, proxy = process.env.HTTPS_PROXY, extraArgs = [], dismissOnboarding = false } = {}) {
  const profile = await mkdtemp(join(tmpdir(), "signrelay-diagnostic-"));
  const args = ["--headless=new", "--no-sandbox", "--disable-dev-shm-usage", "--no-first-run",
    "--disable-background-networking", `--user-data-dir=${profile}`, "--remote-debugging-port=0",
    "--autoplay-policy=no-user-gesture-required", "--use-fake-ui-for-media-stream", "--use-fake-device-for-media-stream",
    // Machines without a GPU, such as CI runners: newer Chrome no longer falls
    // back to software WebGL by itself, and hand tracking then fails per frame.
    "--enable-unsafe-swiftshader"];
  args.push(...extraArgs);
  if (proxy) args.push(`--proxy-server=${proxy}`, "--proxy-bypass-list=<-loopback>;localhost;127.0.0.1");
  const browser = spawn(executable, [...args, "about:blank"], { stdio: ["ignore", "ignore", "pipe"] });
  let stderr = ""; browser.stderr.setEncoding("utf8"); browser.stderr.on("data", chunk => { stderr += chunk; });
  let socket;
  const pending = new Map();
  const close = async () => {
    // Commands sent to a worker that has gone are never answered. Their timers would keep this process running for minutes.
    for (const { timer } of pending.values()) clearTimeout(timer);
    if (process.platform === "win32" && socket?.readyState === WebSocket.OPEN) {
      // Allow child processes to unlock the temporary profile before removing it.
      socket.send(JSON.stringify({ id: 99999999, method: "Browser.close" }));
      for (let i = 0; i < 80 && browser.exitCode === null; i++) await delay(100);
    }
    socket?.close();
    browser.kill();
    await rm(profile, { recursive: true, force: true, maxRetries: process.platform === "win32" ? 14 : 3 });
  };
  try {
    let tabs, last = "not tried";
    // Chrome picks a free port and writes it to this file, so it can't clash with a test's own server.
    // Up to 90 s: a busy CI runner once needed more than 30 s for a cold start. A Chrome that quits still fails at once.
    for (let i = 0; i < 450; i++) {
      if (browser.exitCode !== null) throw new Error("Chrome could not start");
      try {
        const port = (await readFile(join(profile, "DevToolsActivePort"), "utf8")).split("\n")[0];
        tabs = await (await fetch(`http://127.0.0.1:${port}/json/list`)).json();
        if (tabs.some(tab => tab.type === "page")) break;
        last = `port ${port} has no page: ${JSON.stringify(tabs.map(tab => tab.type))}`;
      } catch (error) { last = String(error.cause ?? error); }
      await delay(200);
    }
    if (!tabs?.some(tab => tab.type === "page")) {
      const log = stderr.split("\n").filter(line => !line.includes("/dbus/") && !line.includes(":dbus/")).join("\n");
      throw new Error(`Chrome CDP was not available. Last try: ${last}. Chrome's log without D-Bus lines: ${log.slice(0, 2000)}`);
    }
    socket = new WebSocket(tabs.find(tab => tab.type === "page").webSocketDebuggerUrl);
    await new Promise((resolve, reject) => { socket.onopen = resolve; socket.onerror = reject; });
    let id = 0; const errors = [];
    const assetCache = new Map(), requestUrls = new Map(), listeners = new Set();
    socket.onmessage = ({ data }) => {
      const message = JSON.parse(data);
      if (message.id) {
        const task = pending.get(message.id); pending.delete(message.id);
        if (!task) return; clearTimeout(task.timer);
        if (message.error) task.reject(new Error(JSON.stringify(message.error))); else task.resolve(message.result);
      }
      // Only the forwardAssets mode enables interception here; callers that
      // enable Fetch themselves handle their own paused requests.
      if (forwardAssets && message.method === "Fetch.requestPaused") {
        const { requestId, request } = message.params;
        void (async () => {
          // Optional CI proxy compatibility. Fetch only the fixed public runtime
          // assets with Node's normal TLS verification. Never intercept media,
          // page data, credentials, or requests to arbitrary destinations.
          const allowed = request.url.startsWith(`${TASKS_WASM_PATH}/`)
            || request.url.startsWith("https://storage.googleapis.com/mediapipe-models/");
          if (!allowed || request.method !== "GET") { await send("Fetch.continueRequest", { requestId }); return; }
          let asset = assetCache.get(request.url);
          if (!asset) {
            asset = (async () => {
              const response = await fetch(request.url, { signal: AbortSignal.timeout(90000) });
              if (!response.ok || response.headers.get("content-type")?.includes("text/html")) throw new Error("Runtime asset download failed");
              return { bytes: Buffer.from(await response.arrayBuffer()), type: response.headers.get("content-type") ?? "application/octet-stream" };
            })();
            assetCache.set(request.url, asset);
          }
          const { bytes, type } = await asset;
          await send("Fetch.fulfillRequest", { requestId, responseCode: 200, body: bytes.toString("base64"),
            responseHeaders: [{ name: "Content-Type", value: type }, { name: "Access-Control-Allow-Origin", value: "*" }] });
        })().catch(async error => { errors.push(String(error)); await send("Fetch.failRequest", { requestId, errorReason: "Failed" }).catch(() => {}); });
      }
      if (message.method === "Network.requestWillBeSent") requestUrls.set(message.params.requestId, message.params.request.url);
      if (message.method === "Network.loadingFailed") errors.push({ error: message.params.errorText, url: requestUrls.get(message.params.requestId) });
      if (message.method === "Runtime.exceptionThrown") errors.push(message.params.exceptionDetails.exception?.description ?? message.params.exceptionDetails.text);
      for (const listener of listeners) listener(message);
    };
    const send = (method, params = {}, sessionId) => new Promise((resolve, reject) => {
      const key = ++id; const timer = setTimeout(() => { pending.delete(key); reject(new Error(`${method} timed out`)); }, 180000);
      pending.set(key, { resolve, reject, timer }); socket.send(JSON.stringify({ id: key, method, params, sessionId }));
    });
    const evaluate = async expression => {
      const value = await send("Runtime.evaluate", { expression, returnByValue: true, awaitPromise: true });
      if (value.exceptionDetails) throw new Error(value.exceptionDetails.exception?.description ?? value.exceptionDetails.text);
      return value.result?.value;
    };
    await send("Page.enable");
    if (dismissOnboarding) await send("Page.addScriptToEvaluateOnNewDocument", {
      source: `try { localStorage.setItem("signrelay.introduction.v1", JSON.stringify({status:"completed", at:Date.now()})); } catch {}`,
    });
    await send("Runtime.enable");
    await send("Network.enable");
    if (forwardAssets) await send("Fetch.enable", { patterns: [
      { urlPattern: `${TASKS_WASM_PATH}/*` },
      { urlPattern: "https://storage.googleapis.com/mediapipe-models/*" },
    ] });
    return { send, evaluate, errors, close, onEvent: handler => { listeners.add(handler); return () => listeners.delete(handler); } };
  } catch (error) { await close(); throw error; }
}
