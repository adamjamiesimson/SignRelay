import { createHash } from "node:crypto";
import { createReadStream, createWriteStream } from "node:fs";
import { mkdir, readFile, rename, rm, stat } from "node:fs/promises";
import { Readable, Transform } from "node:stream";
import { pipeline } from "node:stream/promises";

const directory = new URL("../public/models/rsl1000-slovo/", import.meta.url);
const manifest = JSON.parse(await readFile(new URL("manifest.json", directory), "utf8"));
const target = new URL("model.onnx", directory);
async function valid() {
  try {
    if ((await stat(target)).size !== manifest.bytes) return false;
    const hash = createHash("sha256");
    for await (const chunk of createReadStream(target)) hash.update(chunk);
    return hash.digest("hex") === manifest.sha256;
  } catch (error) {
    if (error.code === "ENOENT") return false;
    throw error;
  }
}
const final = message => Object.assign(new Error(message), { final: true });
async function download() {
  const partial = new URL(`model.${process.pid}.partial`, directory);
  try {
    const response = await fetch(manifest.url, { signal: AbortSignal.timeout(300000) });
    if (!response.ok || !response.body) {
      const message = `Model download failed: HTTP ${response.status}`;
      throw response.status >= 500 || response.status === 429 ? new Error(message) : final(message);
    }
    let bytes = 0;
    const hash = createHash("sha256");
    const check = new Transform({ transform(chunk, encoding, callback) {
      bytes += chunk.length;
      if (bytes > manifest.bytes) return callback(final("Model exceeds expected size"));
      hash.update(chunk); callback(null, chunk);
    } });
    await pipeline(Readable.fromWeb(response.body), check, createWriteStream(partial, { flags: "wx" }));
    if (bytes !== manifest.bytes || hash.digest("hex") !== manifest.sha256) throw final("Model integrity check failed; refusing to install");
    await rename(partial, target);
  } finally {
    await rm(partial, { force: true });
  }
}
if (await valid()) console.log("Slovo pretrained model verified (1,000 sign classes).");
else {
  console.log("Downloading official Slovo pretrained model (141 MB, once per checkout)…");
  await mkdir(directory, { recursive: true });
  // The host sometimes refuses connections for a while. Retry those; never retry a wrong file.
  const waits = [5, 15, 30, 60];
  for (let attempt = 0; ; attempt++) {
    try { await download(); break; } catch (error) {
      if (error.final || attempt >= waits.length) throw error;
      console.log(`Download failed (${error.cause?.code ?? error.message}). Trying again in ${waits[attempt]} s…`);
      await new Promise(resolve => setTimeout(resolve, waits[attempt] * 1000));
    }
  }
  console.log("Slovo pretrained model installed and verified.");
}
