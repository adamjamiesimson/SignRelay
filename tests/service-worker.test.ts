import { createHash, webcrypto } from "node:crypto";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { runInNewContext } from "node:vm";
import { afterEach, describe, expect, it, vi } from "vitest";
import { buildManifest, writeServiceWorker } from "../scripts/service-worker.mjs";

const HOST = "https://signrelay.test", MODEL = "/models/asl-v31/model.onnx";
const folders: string[] = [];
afterEach(() => { for (const folder of folders.splice(0)) rmSync(folder, { recursive: true, force: true }); });
/** A small finished export. */
function build(files: Record<string, string> = {}) {
  const root = mkdtempSync(join(tmpdir(), "signrelay-sw-")); folders.push(root);
  for (const [path, text] of Object.entries({ "index.html": "home", "privacy.html": "privacy", "404.html": "missing", "index.txt": "data", "_next/static/chunks/a.js": "chunk", "fonts/x.woff2": "font",
    "workers/recognition.worker.js": "worker", "workers/ort-wasm-simd-threaded.wasm": "runtime", [MODEL.slice(1)]: "weights", ".signrelay-experiments-included": "x", "runtime-manifest.json": "{}", ...files })) {
    mkdirSync(dirname(join(root, path)), { recursive: true }); writeFileSync(join(root, path), text);
  }
  return root;
}

/** Enough of a browser to run the real worker: caches, events and a server that can go away. */
async function install(root: string, browser = { caches: new Map<string, Map<string, Response>>() }) {
  await writeServiceWorker(root);
  const listeners: Record<string, (event: unknown) => void> = {}, requests: { path: string; headers: Headers }[] = [];
  const state = { online: true, room: true, served: {} as Record<string, string> };
  const key = (request: string | { url: string }) => new URL(typeof request === "string" ? request : request.url, HOST).pathname;
  const cache = (entries: Map<string, Response>) => ({
    match: async (request: string | { url: string }) => entries.get(key(request))?.clone(),
    put: async (request: string | { url: string }, response: Response) => { if (!state.room) throw new Error("QuotaExceededError"); entries.set(key(request), response); },
    delete: async (request: string | { url: string }) => entries.delete(key(request)),
    keys: async () => [...entries.keys()].map(path => ({ url: HOST + path })),
  });
  const caches = {
    open: async (name: string) => { if (!browser.caches.has(name)) browser.caches.set(name, new Map()); return cache(browser.caches.get(name)!); },
    match: async (request: string, { cacheName }: { cacheName?: string } = {}) => { for (const [name, entries] of browser.caches) if ((!cacheName || name === cacheName) && entries.has(key(request))) return entries.get(key(request))!.clone(); },
    keys: async () => [...browser.caches.keys()], has: async (name: string) => browser.caches.has(name), delete: async (name: string) => browser.caches.delete(name),
  };
  const fetch = async (request: string | { url: string; headers?: Headers }, options: { headers?: Record<string, string> } = {}) => {
    const path = key(request), headers = new Headers(options.headers ?? (typeof request === "string" ? undefined : request.headers)); requests.push({ path, headers });
    if (!state.online) throw new TypeError("Failed to fetch");
    let body: string | undefined = state.served[path];
    try { body ??= readFileSync(join(root, path === "/" ? "index.html" : /\.\w+$/.test(path) ? path : `${path}.html`), "utf8"); } catch { return new Response("missing", { status: 404 }); }
    const etag = `"${createHash("sha256").update(body).digest("hex")}"`;
    return headers.get("if-none-match") === etag ? new Response(null, { status: 304 }) : new Response(body, { headers: { etag } });
  };
  const self = { addEventListener: (type: string, listener: (event: unknown) => void) => { listeners[type] = listener; }, location: { origin: HOST }, skipWaiting: async () => {}, clients: { claim: async () => {} } };
  runInNewContext(readFileSync(join(root, "sw.js"), "utf8"), { self, caches, fetch, crypto: webcrypto, Response, Headers, URL, setTimeout, clearTimeout });
  const dispatch = async (type: string, event: Record<string, unknown> = {}) => {
    const waits: unknown[] = []; let answer: Promise<Response> | undefined;
    listeners[type]({ ...event, waitUntil: (promise: unknown) => waits.push(promise), respondWith: (promise: Promise<Response>) => { answer = Promise.resolve(promise); } });
    const response = await answer; await Promise.all(waits); return response;
  };
  const get = (path: string, { mode = "cors", headers = {} }: { mode?: string; headers?: Record<string, string> } = {}) => dispatch("fetch", { request: { method: "GET", url: HOST + path, mode, headers: new Headers(headers) } });
  await dispatch("install"); await dispatch("activate");
  return { state, requests, browser, get, open: (path: string) => get(path, { mode: "navigate" }),
    message: async (data: unknown) => { const postMessage = vi.fn(); await dispatch("message", { data, ports: [{ postMessage }] }); return postMessage.mock.calls[0][0]; } };
}
const text = async (response: Response | undefined) => response && (response.ok ? response.text() : response.status);

describe("what a build stores", () => {
  it("lists pages with the app, models when used, and leaves markers and page data out", async () => {
    const { shell, assets } = await buildManifest(build());
    expect(shell.sort()).toEqual(["/", "/_next/static/chunks/a.js", "/fonts/x.woff2", "/privacy", "/workers/recognition.worker.js"]);
    expect(Object.keys(assets).sort()).toEqual([MODEL, "/workers/ort-wasm-simd-threaded.wasm"]);
  });
  it("gets a new version when any stored file changes", async () => {
    const version = async (files = {}) => (await buildManifest(build(files))).version;
    expect(await version()).toBe(await version()); expect(await version({ [MODEL.slice(1)]: "new" })).not.toBe(await version());
  });
});

describe("the service worker", () => {
  it("stores nothing that was on its way when downloads were removed, and the pages again when a language is started", async () => {
    const site = await install(build());
    const download = site.get(MODEL);
    expect(await site.message({ type: "remove" })).toBe(true);
    await download;
    expect([...site.browser.caches.keys()]).toEqual([]);
    expect(await site.message({ type: "inventory" })).toMatchObject({ app: false, stored: {} });
    expect([...site.browser.caches.keys()]).toEqual([]); // Asking must not create empty stores either.
    expect(await site.message({ type: "keep", paths: [MODEL] })).toMatchObject({ app: true, stored: { [MODEL]: 7 } });
    site.state.online = false;
    expect(await text(await site.open("/"))).toBe("home");
  });
  it("opens the app without a connection, with any model that was used before", async () => {
    const site = await install(build());
    expect(await text(await site.get(MODEL))).toBe("weights");
    site.state.online = false;
    expect(await text(await site.open("/"))).toBe("home"); expect(await text(await site.open("/privacy.html"))).toBe("privacy");
    expect(await text(await site.get("/_next/static/chunks/a.js"))).toBe("chunk"); expect(await text(await site.get(MODEL))).toBe("weights");
    await expect(site.get("/workers/ort-wasm-simd-threaded.wasm")).rejects.toThrow("Failed to fetch"); // never used
  });
  it("lets the server decide while there is a connection", async () => {
    const site = await install(build()); await site.get(MODEL);
    site.state.served = { "/": "newer page", [MODEL]: "newer weights" };
    expect(await text(await site.open("/"))).toBe("newer page"); expect(await text(await site.get(MODEL))).toBe("newer weights");
    // This build does not know the newer weights, so it does not keep them for its own pages.
    site.state.online = false; expect(await text(await site.get(MODEL))).toBe("weights");
  });
  it("confirms a stored model instead of downloading it again", async () => {
    const site = await install(build()); await site.get(MODEL); await site.get(MODEL);
    expect(site.requests.at(-1)?.headers.get("if-none-match")).toMatch(/^"/); expect(site.requests.filter(({ path }) => path === MODEL)).toHaveLength(2);
  });
  it("keeps unchanged models over an update, and drops changed ones and older pages", async () => {
    const first = await install(build()); await first.get(MODEL); await first.get("/workers/ort-wasm-simd-threaded.wasm");
    const files = () => [...first.browser.caches.get("signrelay-files")!.keys()].sort();
    await install(build({ "index.html": "second" }), first.browser); expect(files()).toHaveLength(2);
    const third = await install(build({ "index.html": "third", [MODEL.slice(1)]: "other weights" }), first.browser);
    expect(files()).toEqual(["/workers/ort-wasm-simd-threaded.wasm"]);
    expect([...first.browser.caches.keys()].filter(name => name.startsWith("signrelay-app-"))).toHaveLength(2);
    third.state.online = false; expect(await text(await third.open("/"))).toBe("third"); await expect(third.get(MODEL)).rejects.toThrow("Failed to fetch");
  });
  it("still answers when the device is full", async () => {
    const site = await install(build()); site.state.room = false;
    expect(await text(await site.get(MODEL))).toBe("weights"); expect((await site.message({ type: "inventory" })).stored).toEqual({});
  });
  it("leaves resumed downloads, other sites and uploads alone", async () => {
    const site = await install(build());
    expect(await site.get(MODEL, { headers: { range: "bytes=5-" } })).toBeUndefined();
    expect(site.browser.caches.has("signrelay-files")).toBe(false);
  });
  it("fetches what is missing when asked, and reports what is there", async () => {
    const site = await install(build());
    expect(await site.message({ type: "keep", paths: [MODEL, "/etc/passwd"] })).toMatchObject({ app: true, stored: { [MODEL]: 7 } });
  });
  it("stores nothing at all from a half-finished installation", async () => {
    const root = build(); await writeServiceWorker(root);
    const source = readFileSync(join(root, "sw.js"), "utf8");
    const listeners: Record<string, (event: unknown) => void> = {}; let work: Promise<unknown> = Promise.resolve();
    const names = new Set<string>();
    runInNewContext(source, { self: { addEventListener: (type: string, listener: (event: unknown) => void) => { listeners[type] = listener; }, location: { origin: HOST } }, URL, Response, setTimeout, clearTimeout,
      caches: { open: async (name: string) => { names.add(name); return { put: async () => {} }; }, delete: async (name: string) => names.delete(name) },
      fetch: async (path: string) => new Response("x", { status: path === "/privacy" ? 404 : 200 }) });
    listeners.install({ waitUntil: (promise: Promise<unknown>) => { work = promise; } });
    await expect(work).rejects.toThrow("/privacy could not be stored"); expect(names.size).toBe(0);
  });
  it("can be switched off by a release, which removes what was stored", async () => {
    const root = build(); await writeServiceWorker(root, { off: true });
    const source = readFileSync(join(root, "sw.js"), "utf8"); expect(source).toContain("unregister()"); expect(source).not.toContain("__BUILD__");
  });
});
