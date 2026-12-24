// SignRelay without a connection. scripts/service-worker.mjs fills in BUILD and writes this to out/sw.js.
//
// Online, the server always decides: pages come from the network, and a stored model is used only after the server has
// confirmed that it is still the current one. So a new or rolled-back release is never held up by this file.
// Offline, everything comes from one build: its pages and scripts were stored together, and a model is used only when its
// fingerprint is the one that build was made with.
//
// Only this site's own published files are stored here, never video, landmarks, words or anything else about a person.
const BUILD = __BUILD__; // { version, shell: [path], assets: { path: [sha256, bytes] } }
const APP = `signrelay-app-${BUILD.version}`, FILES = "signrelay-files", MARK = "x-signrelay-sha256";
const PAGE_WAIT_MS = 5000, CONFIRM_WAIT_MS = 3000;
const shell = new Set(BUILD.shell);

const sha256 = async bytes => Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256", bytes)), byte => byte.toString(16).padStart(2, "0")).join("");
const within = (ms, promise) => new Promise((resolve, reject) => { const timer = setTimeout(() => reject(new Error("The server took too long")), ms); promise.then(resolve, reject).finally(() => clearTimeout(timer)); });
const unavailable = () => new Response("Not available without a connection", { status: 504, statusText: "Not on this device" });

/** Counts "Remove downloads". What was on its way when that was chosen is not stored after it. */
let removals = 0;
async function storeApp() {
  const before = removals, app = await caches.open(APP);
  try {
    // All or nothing: a half-stored page must never be shown.
    await Promise.all(BUILD.shell.map(async path => {
      const response = await fetch(path, { cache: "no-cache" });
      if (!response.ok || response.redirected) throw new Error(`${path} could not be stored`);
      await app.put(path, response);
    }));
    if (removals !== before) throw new Error("Removed in the meantime");
  } catch (error) { await caches.delete(APP); throw error; }
}
// `caches.open` would create an empty cache, which then looks like stored files.
const stored = (name, path) => caches.match(path, { cacheName: name });
const hasApp = async () => !!await stored(APP, "/");

self.addEventListener("install", event => {
  event.waitUntil((async () => {
    await storeApp();
    await self.skipWaiting();
  })());
});

self.addEventListener("activate", event => {
  event.waitUntil((async () => {
    // A page that is still open may load a late script from the build before this one.
    const builds = (await caches.keys()).filter(name => name.startsWith("signrelay-app-") && name !== APP);
    for (const name of builds.slice(0, -1)) await caches.delete(name);
    if (await caches.has(FILES)) {
      const files = await caches.open(FILES);
      for (const request of await files.keys()) {
        const kept = await files.match(request), wanted = BUILD.assets[new URL(request.url).pathname];
        if (wanted?.[0] !== kept?.headers.get(MARK)) await files.delete(request);
      }
    }
    await self.clients.claim();
  })());
});

const pathOf = url => url.pathname.replace(/\.html$/, "").replace(/^\/index$/, "/").replace(/(.)\/$/, "$1");

self.addEventListener("fetch", event => {
  const { request } = event, url = new URL(request.url);
  // A download that carries on where it was interrupted goes straight to the server.
  if (request.method !== "GET" || url.origin !== self.location.origin || request.headers.has("range")) return;
  if (request.mode === "navigate") event.respondWith(page(request, pathOf(url)));
  else if (BUILD.assets[url.pathname]) event.respondWith(file(event, url.pathname));
  else if (url.pathname.startsWith("/_next/static/")) event.respondWith(caches.match(url.pathname).then(stored => stored ?? fetch(request)));
  else if (shell.has(url.pathname)) event.respondWith(fetch(request).catch(async () => await fromApp(url.pathname) ?? unavailable()));
});

const fromApp = path => stored(APP, path);

async function page(request, path) {
  try {
    const response = await within(PAGE_WAIT_MS, fetch(request));
    if (response.status < 500) return response;
    return await fromApp(path) ?? response;
  } catch {
    return await fromApp(path) ?? Response.error();
  }
}

async function file(event, path) {
  const before = removals, kept = await stored(FILES, path);
  if (!kept) {
    const response = await fetch(event.request);
    if (response.status === 200) event.waitUntil(store(path, response.clone(), before).catch(() => {}));
    return response;
  }
  const tag = kept.headers.get("etag");
  try {
    const response = await within(CONFIRM_WAIT_MS, fetch(path, tag ? { headers: { "If-None-Match": tag } } : { cache: "no-cache" }));
    if (response.status === 200) { event.waitUntil(store(path, response.clone(), before).catch(() => {})); return response; }
    if (response.status === 304) return kept;
  } catch { /* No connection, or a very slow one. */ }
  return kept.headers.get(MARK) === BUILD.assets[path][0] ? kept : unavailable();
}

/** Keep a complete file of this build. Anything else, such as a newer model than this build knows, is left alone. */
async function store(path, response, before) {
  const bytes = await response.arrayBuffer(), [wanted] = BUILD.assets[path];
  if (await sha256(bytes) !== wanted || removals !== before) return false;
  const headers = { [MARK]: wanted, "Content-Type": response.headers.get("content-type") ?? "application/octet-stream", "Content-Length": String(bytes.byteLength) };
  // Hosts mark the compressed copy of a file in its tag, and answer 304 to that same tag.
  if (response.headers.get("etag")) headers.ETag = response.headers.get("etag");
  await (await caches.open(FILES)).put(path, new Response(bytes, { headers })); // rejects when the device has no room
  if (removals !== before) { await caches.delete(FILES); return false; }
  return true;
}

async function inventory() {
  const found = {};
  if (await caches.has(FILES)) {
    const files = await caches.open(FILES);
    for (const request of await files.keys()) {
      const path = new URL(request.url).pathname, response = await files.match(request);
      if (response?.headers.get(MARK) === BUILD.assets[path]?.[0]) found[path] = BUILD.assets[path][1];
    }
  }
  return { version: BUILD.version, app: await hasApp(), files: Object.fromEntries(Object.entries(BUILD.assets).map(([path, [, bytes]]) => [path, bytes])), stored: found };
}

self.addEventListener("message", event => {
  const reply = event.ports[0], { type, paths } = event.data ?? {};
  if (type === "inventory") event.waitUntil(inventory().then(answer => reply?.postMessage(answer), () => reply?.postMessage(null)));
  if (type === "remove") {
    removals++;
    event.waitUntil(caches.keys().then(names => Promise.all(names.filter(name => name.startsWith("signrelay-")).map(name => caches.delete(name)))).then(() => reply?.postMessage(true), () => reply?.postMessage(null)));
  }
  // Files a language was started with before this worker was in charge. The browser usually still has them.
  if (type === "keep") event.waitUntil((async () => {
    const before = removals, { app, stored: found } = await inventory();
    if (!app) await storeApp().catch(() => {}); // after "Remove downloads"
    for (const path of paths.filter(path => BUILD.assets[path] && !found[path])) {
      if (removals !== before) break;
      try { const response = await fetch(path, { cache: "force-cache" }); if (response.status === 200) await store(path, response, before); } catch { break; }
    }
    reply?.postMessage(await inventory());
  })());
});
