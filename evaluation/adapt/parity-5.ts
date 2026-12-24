/** V4 L in the shipped browser code against the Python code that made the research caches, recording by recording.   parity-5.mjs PREFIX V4L_CACHE OUT.json [COUNT] */
import { readFileSync, writeFileSync } from "node:fs";
import { createAslV4lEmbedder } from "../../lib/adapt/asl-v4l-embedder";
import { packClip, unpackClip } from "../../lib/adapt/clip";
import { v4lAdapt5Tuning } from "../../lib/adapt/tuning-v4l";
import { openBenchmark } from "./harness";

const [prefix, cache, out, count = "600"] = process.argv.slice(2), bench = await openBenchmark(prefix), l1 = "engine-v4/models/v4.0-l1/", rows = JSON.parse(readFileSync(`${cache}/rows.json`, "utf8")) as { key: string }[], place = new Map(rows.map((row, i) => [row.key, i]));
const raw = readFileSync(`${cache}/emb.npy`), at = 10 + raw.readUInt16LE(8), values = new Float32Array(new Uint8Array(raw.subarray(at)).buffer), v4l = await createAslV4lEmbedder({ model: readFileSync(`${l1}model.onnx`), meta: readFileSync(`${l1}meta.json`, "utf8"), policy: readFileSync(`${l1}policy.json`, "utf8") }, v4lAdapt5Tuning);
const both = bench.rows.flatMap((row, i) => place.has(row.key) && row.stored.frames ? [[i, place.get(row.key)!]] : []), step = Math.max(1, Math.floor(both.length / +count)), cosines: number[] = [], times: number[] = []; let again = 0, refused = 0;
for (let n = 0; n < both.length; n += step) {
  const [i, j] = both[n], started = performance.now(), result = await v4l.embed(bench.clips[i]); times.push(performance.now() - started); if (!result) { refused++; continue; }
  let sum = 0; for (let k = 0; k < 640; k++) sum += result.embedding[k] * values[j * 640 + k]; cosines.push(sum);
  // A saved recording must give exactly what the camera gave, so nothing is lost by storing landmarks and reading them again.
  const stored = (await v4l.embed(unpackClip(packClip(bench.clips[i]))))!.embedding; if (stored.every((value, k) => value === result.embedding[k])) again++;
}
cosines.sort((a, b) => a - b); times.sort((a, b) => a - b); const report = { recordings: cosines.length, refused, cosine: { lowest: +cosines[0].toFixed(6), median: +cosines[cosines.length >> 1].toFixed(6) }, sameAfterStoring: again, msInNode: +times[times.length >> 1].toFixed(1) };
writeFileSync(out, JSON.stringify(report, null, 1)); console.log(JSON.stringify(report));
