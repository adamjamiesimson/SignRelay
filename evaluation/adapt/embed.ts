/**
 * Step 1: run every cohort clip through the shipped Adapt code once and cache its outputs.
 * node (bundled) embed.mjs PREFIX   Recordings already in PREFIX.embedded.json are kept, so a growing export is quick to update.
 */
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { clipFromFrames, packClip, unpackClip } from "../../lib/adapt/clip";
import { calibrationFrames, prepareCalibrationSequence } from "../../lib/personalized-recognition";
import { openEmbedder, openRecordings } from "./clips";

const prefix = process.argv[2];
const { clips, visionFrames } = openRecordings(prefix);
const embedder = await openEmbedder();

const packed: object[] = [], embeddings: number[] = [];
let ms = 0, drift = 1;
const known = new Map<string, { row: Record<string, unknown>; embedding: number[] }>();
if (existsSync(prefix + ".embedded.json")) {
  const rows = JSON.parse(readFileSync(prefix + ".embedded.json", "utf8")), values = new Float32Array(new Uint8Array(readFileSync(prefix + ".emb.bin")).buffer);
  rows.forEach((row: { key: string }, i: number) => known.set(row.key, { row, embedding: [...values.subarray(i * 384, (i + 1) * 384)] }));
}
let reused = 0;
for (const [index, clip] of clips.entries()) {
  const before = known.get(clip.key);
  if (before && before.row.frames === clip.frames) { packed.push({ ...before.row, ...clip }); embeddings.push(...before.embedding); reused++; continue; }
  const frames = visionFrames(clip);
  // Personal examples are matched from their stored form, so measure that form.
  const live = clipFromFrames(frames, clip.width / clip.height);
  const stored = packClip(live);
  const started = performance.now();
  const output = await embedder.embed(unpackClip(stored));
  ms += performance.now() - started;
  if (index % 50 === 0 && output) {
    const direct = await embedder.embed(live);
    if (direct) drift = Math.min(drift, direct.embedding.reduce((sum, v, i) => sum + v * output.embedding[i], 0));
  }
  // The original matcher only accepts input whose last frame shows a hand, so end there.
  const legacy = calibrationFrames(frames.slice(0, frames.findLastIndex(frame => frame.hands.length) + 1));
  packed.push({ ...clip, general: output?.general ?? null, stored: { frames: stored.frames, durationMs: stored.durationMs, data: Buffer.from(stored.data.buffer).toString("base64") },
    legacy: legacy.length ? prepareCalibrationSequence(legacy).map(row => row.map(v => +v.toFixed(4))) : null });
  embeddings.push(...(output?.embedding ?? new Float32Array(384)));
}
writeFileSync(prefix + ".embedded.json", JSON.stringify(packed));
writeFileSync(prefix + ".emb.bin", Buffer.from(Float32Array.from(embeddings).buffer));
console.log(JSON.stringify({ clips: clips.length, reused, msPerClip: +(ms / Math.max(1, clips.length - reused)).toFixed(1), minStoredVsLiveCosine: +drift.toFixed(5),
  norm: Math.hypot(...embeddings.slice(0, 384)) }));
