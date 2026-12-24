/**
 * Step 2 (development signers only): dump DTW distances from every clip to every enrolment
 * clip of the same signer for several descriptor weightings, plus quality measurements,
 * so methods can be compared quickly in Python. bundled: node explore.mjs PREFIX OUT
 */
import { readFileSync, writeFileSync } from "node:fs";
import { unpackClip } from "../../lib/adapt/clip";
import { describe } from "../../lib/adapt/descriptor";
import { dtwDistance, type DtwWeights } from "../../lib/adapt/dtw";
import { sequenceDistance } from "../../lib/personalized-recognition";

const [prefix, out] = process.argv.slice(2);
type Row = { signer: string; label: string; role: string; order: number; legacy: number[][] | null; stored: { frames: number; durationMs: number; data: string } };
const rows: Row[] = JSON.parse(readFileSync(prefix + ".embedded.json", "utf8"));
const descriptors = rows.map(row => {
  const bytes = Buffer.from(row.stored.data, "base64");
  return describe(unpackClip({ ...row.stored, data: new Int16Array(new Uint8Array(bytes).buffer) }))!;
});
const variants: Record<string, DtwWeights> = {
  base: { location: 1, shape: 1, missing: 1, band: 6 },
  loc2: { location: 2, shape: 1, missing: 1, band: 6 },
  shape2: { location: 0.5, shape: 1, missing: 1, band: 6 },
  band3: { location: 1, shape: 1, missing: 1, band: 3 },
  miss2: { location: 1, shape: 1, missing: 2, band: 6 },
  euclid: { location: 1, shape: 1, missing: 1, band: 0 },
};
// The same descriptor without shoulder normalisation: picture position, fixed scale.
const flat = rows.map(row => {
  const clip = unpackClip({ ...row.stored, data: new Int16Array(new Uint8Array(Buffer.from(row.stored.data, "base64")).buffer) });
  return describe(clip.map(frame => frame.map((value, i) => i >= 126 && i < 165 ? NaN : value)), { x: 0.5, y: 0.5, width: 0.3 })!;
});
const names = [...Object.keys(variants), "nobody", "legacy"];
const index: { q: number; e: number }[] = [], values: number[] = [];
for (const [q, query] of rows.entries()) for (const [e, example] of rows.entries()) {
  if (example.signer !== query.signer || example.role !== "enrol" || q === e || (query.role === "enrol" && q < e)) continue;
  index.push({ q, e });
  for (const name of names) values.push(name === "legacy"
    ? query.legacy && example.legacy ? sequenceDistance(query.legacy, example.legacy) : Infinity
    : name === "nobody" ? dtwDistance(flat[q], flat[e], variants.shape2)
    : descriptors[q] && descriptors[e] ? dtwDistance(descriptors[q], descriptors[e], variants[name]) : Infinity);
}
writeFileSync(out + ".pairs.bin", Buffer.from(Int32Array.from(index.flatMap(({ q, e }) => [q, e])).buffer));
writeFileSync(out + ".dist.bin", Buffer.from(Float32Array.from(values).buffer));
writeFileSync(out + ".names.json", JSON.stringify(names));
console.log(rows.length, "clips", index.length, "pairs");
