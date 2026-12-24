import { MODEL_ADAPTERS, type LanguageId } from "./model-adapters";

/** What the service worker (scripts/service-worker/sw.js) has stored. `files` is everything this build could store. */
export type Inventory = { version: string; app: boolean; files: Record<string, number>; stored: Record<string, number> };

const VISION = ["/vision/wasm/vision_wasm_internal.js", "/vision/wasm/vision_wasm_internal.wasm", "/vision/models/pose_landmarker_lite.task"];
const GENERAL = [...VISION, "/vision/models/gesture_recognizer.task", "/vision/models/face_landmarker.task"];
/** Two builds of the same runtime: the larger one can also use the graphics card. */
const RUNTIME = "/workers/ort-wasm-simd-threaded.jsep.wasm", CPU_RUNTIME = "/workers/ort-wasm-simd-threaded.wasm";
/** Files a language needs. A name that ends in "/" stands for everything below it. */
const NEEDS: Partial<Record<LanguageId, string[]>> = {
  // Face points are optional, and either set of weights will do.
  asl: [...VISION, "/vision/models/hand_landmarker.task", CPU_RUNTIME, "/models/asl-v31/meta.json", "/models/asl-v31/policy-strict.json", "/models/asl-v31/model-int8.onnx"],
  bsl: [...GENERAL, RUNTIME, "/models/bsl1064-pose2sign/"],
  isl: [...GENERAL, RUNTIME, "/models/isl263-include/"],
  lse: [...GENERAL, RUNTIME, "/models/lse300-swl/"],
  psl: [...GENERAL, "/models/psl776-hfad/"],
  rsl: [CPU_RUNTIME, "/workers/rsl.worker.js", "/models/rsl1000-slovo/"],
  bdsl: [CPU_RUNTIME, "/workers/bdsl.worker.js", "/models/bdsl401-videomae/"],
};
const RUNS = /\.(onnx|json|gz|bin|js|wasm|task)$/;

const expand = (inventory: Inventory, needs: string[]) => needs.flatMap(need => need.endsWith("/") ? Object.keys(inventory.files).filter(path => path.startsWith(need) && RUNS.test(path)) : [need]);
export function filesFor(inventory: Inventory, language: LanguageId) {
  const needs = NEEDS[language] ?? GENERAL;
  return expand(inventory, needs);
}
export function worksOffline(inventory: Inventory | null, language: LanguageId) {
  if (!inventory?.app) return false;
  const files = filesFor(inventory, language).map(path => path === "/models/asl-v31/model-int8.onnx" && inventory.stored["/models/asl-v31/model.onnx"] ? "/models/asl-v31/model.onnx" : path);
  return files.length > 0 && files.every(path => inventory.stored[path] !== undefined);
}
export const offlineLanguages = (inventory: Inventory | null) => (Object.keys(MODEL_ADAPTERS) as LanguageId[]).filter(id => NEEDS[id] && worksOffline(inventory, id));
export const storedBytes = (inventory: Inventory | null) => Object.values(inventory?.stored ?? {}).reduce((sum, bytes) => sum + bytes, 0);

const supported = () => typeof navigator !== "undefined" && "serviceWorker" in navigator && typeof caches === "object";
let registered = false;
export function registerServiceWorker() {
  // `next dev` has no built worker, and its files change all the time.
  if (!supported() || process.env.NODE_ENV !== "production" || registered) return;
  registered = true;
  navigator.serviceWorker.register("/sw.js", { updateViaCache: "none" }).catch(() => { /* The site works without it, online. */ });
}

async function ask(message: { type: "inventory" } | { type: "remove" } | { type: "keep"; paths: string[] }, ms: number): Promise<Inventory | null> {
  if (!supported()) return null;
  const worker = (await navigator.serviceWorker.getRegistration().catch(() => undefined))?.active;
  if (!worker) return null;
  return new Promise(resolve => {
    const { port1, port2 } = new MessageChannel(), timer = setTimeout(() => finish(null), ms);
    const finish = (answer: Inventory | null) => { clearTimeout(timer); port1.close(); resolve(answer); };
    port1.onmessage = event => finish(event.data);
    worker.postMessage(message, [port2]);
  });
}
export const readInventory = () => ask({ type: "inventory" }, 5000);

/** The person asked their browser to use less data. */
export const savesData = () => (navigator as Navigator & { connection?: { saveData?: boolean } }).connection?.saveData === true;
/** Store what this language was just started with, if the device has room to spare. */
export async function keepLanguage(language: LanguageId) {
  const inventory = await readInventory();
  if (!inventory || savesData()) return inventory;
  const paths = filesFor(inventory, language).filter(path => inventory.files[path] !== undefined && inventory.stored[path] === undefined);
  if (!paths.length && inventory.app) return inventory;
  const bytes = paths.reduce((sum, path) => sum + inventory.files[path], 0);
  const { quota = Infinity, usage = 0 }: StorageEstimate = await navigator.storage?.estimate?.().catch(() => ({})) ?? {};
  if (quota - usage < bytes * 3) return inventory;
  return ask({ type: "keep", paths }, 600000);
}

/** Models and pages stored for use without a connection. Nothing in them is personal. */
export async function removeDownloads() {
  if (typeof caches !== "object") return true;
  // The service worker first: it may be storing something at this moment.
  await ask({ type: "remove" }, 3000);
  try { await Promise.all((await caches.keys()).filter(name => name.startsWith("signrelay-")).map(name => caches.delete(name))); return true; } catch { return false; }
}
/** After `removeDownloads`, the pages are stored again on the next visit, which registers a fresh worker. */
export async function forgetServiceWorker() {
  if (!supported()) return;
  await (await navigator.serviceWorker.getRegistration().catch(() => undefined))?.unregister().catch(() => false);
}
