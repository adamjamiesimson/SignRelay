// The last build step: list what the finished export contains and write out/sw.js (scripts/service-worker/sw.js).
// SIGNRELAY_SERVICE_WORKER=0 ships a worker that removes itself, for a release that must do without (docs/sprint-09/RELEASE_HANDOFF.md).
import { createHash } from "node:crypto";
import { readdir, readFile, writeFile } from "node:fs/promises";
import { join, relative, sep } from "node:path";
import { pathToFileURL } from "node:url";

/** Stored with the pages, so that the translator opens without a connection. Everything else is stored once it has been used. */
const APP_WORKERS = ["/workers/recognition.worker.js", "/workers/asl-v3-tracker.worker.js", "/workers/template-matching.worker.js"];
const ON_USE = /^\/(models|vision|workers)\//;
const SKIP = /(^|\/)\.|^\/(sw\.js|runtime-manifest\.json|404\.html|_not-found.*|robots\.txt|sitemap\.xml)$|^\/workers\/.*\.mjs$|vision_wasm_nosimd/;

async function files(directory) {
  const found = [];
  for (const entry of await readdir(directory, { withFileTypes: true })) found.push(...entry.isDirectory() ? await files(join(directory, entry.name)) : [join(directory, entry.name)]);
  return found;
}

export async function buildManifest(root) {
  const shell = [], assets = {}, version = createHash("sha256");
  for (const path of (await files(root)).sort()) {
    const name = `/${relative(root, path).split(sep).join("/")}`;
    if (SKIP.test(name)) continue;
    const bytes = await readFile(path), hash = createHash("sha256").update(bytes).digest("hex");
    if (ON_USE.test(name) && !APP_WORKERS.includes(name)) assets[name] = [hash, bytes.length];
    // Next's page data (.txt) is only an optimisation for moving between pages; the pages themselves are stored.
    else if (!name.endsWith(".txt") && !/\.(png|jpg)$/.test(name)) shell.push(name.replace(/\.html$/, "").replace(/\/index$/, "/"));
    else continue;
    version.update(`${name}:${hash}\n`);
  }
  return { version: version.digest("hex").slice(0, 16), shell, assets };
}

export async function writeServiceWorker(root = "out", { off = false } = {}) {
  const source = name => readFile(new URL(`./service-worker/${name}`, import.meta.url), "utf8");
  if (off) { await writeFile(join(root, "sw.js"), await source("off.js")); return null; }
  const manifest = await buildManifest(root);
  if (!manifest.shell.includes("/")) throw new Error("The export has no start page");
  await writeFile(join(root, "sw.js"), (await source("sw.js")).replace("__BUILD__", () => JSON.stringify(manifest)));
  return manifest;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const manifest = await writeServiceWorker("out", { off: process.env.SIGNRELAY_SERVICE_WORKER === "0" });
  console.log(manifest ? `Service worker ${manifest.version}: ${manifest.shell.length} files stored with the app, ${Object.keys(manifest.assets).length} when used.` : "Service worker switched off: returning visitors get one that removes itself.");
}
