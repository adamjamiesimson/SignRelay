// Check that web/clip4.mjs prepares clips exactly like train/clip4.py.  node parity.mjs DUMP_PREFIX  (written by parity.py)
import { readFileSync } from "node:fs";
import { prepareClip4 } from "../web/clip4.mjs";
const p = process.argv[2], spec = JSON.parse(readFileSync(`${p}.json`)), f32 = n => { const b = readFileSync(`${p}.${n}`); return new Float32Array(b.buffer, b.byteOffset, b.byteLength / 4); };
const raw = f32("raw"), X = f32("x"), V = f32("v"), M = f32("m"); let worst = 0, bad = 0, at = 0;
spec.forEach((n, i) => {
  const frames = Array.from({ length: n }, (_, t) => { const f = new Float32Array(258).fill(NaN); f.set(raw.subarray((at + t) * 165, (at + t + 1) * 165)); return f; }); at += n;
  const q = prepareClip4(frames); if (!q) { if (M[i * 48]) bad++; return; }
  const cmp = (a, b, o) => { for (let k = 0; k < a.length; k++) worst = Math.max(worst, Math.abs(a[k] - b[o + k])); };
  cmp(q.x, X, i * 48 * 165); cmp(q.valid, V, i * 48 * 55); cmp(q.fmask, M, i * 48);
});
console.log(JSON.stringify({ clips: spec.length, missing_mismatch: bad, largest_difference: worst })); process.exit(bad || worst > 1e-6 ? 1 : 0);
