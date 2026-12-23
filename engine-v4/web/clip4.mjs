// V4 input step. Line-for-line mirror of engine-v4/train/clip4.py: follow each physical hand, give it the slot of its body side,
// trim to the sign and pad to 48 frames. Feature computation happens inside the ONNX graph.
import { track } from "../../engine-v3/web/hands.mjs";
import { gatherFrame } from "../../engine-v3/web/preprocess.mjs";

export const N_POINTS4 = 55, TMAX4 = 48, PAD4 = 2, WIDTH3 = 86 * 3;
const WRIST = [53, 54];
const seen = (f, i) => Number.isFinite(f[i * 3]);

/** gatherFrame, but a second hand that MediaPipe gave the same left/right label is kept in the free slot instead of dropped
 * (same rule as clip4.py:gather). assignHands then finds its true side. */
export function gatherFrame4(hands, pose, face, width, height) {
  const out = gatherFrame(hands, pose, face, width, height), found = hands?.landmarks ?? [];
  if (found.length < 2 || seen(out, 0) === seen(out, 21)) return out;
  const cat = k => hands.handedness?.[k]?.[0] ?? hands.handednesses?.[k]?.[0], slot = seen(out, 0) ? 0 : 1;
  const extra = (cat(0)?.score ?? 0) >= (cat(1)?.score ?? 0) ? 1 : 0, L = Math.max(width, height);
  found[extra].forEach((p, j) => out.set([p.x * width / L, p.y * height / L, p.z], ((1 - slot) * 21 + j) * 3));
  return out;
}

/** frames: Float32Array(86*3 or 55*3)[] with NaN for missing points -> the same frames cut to 55 points with hands in body-side slots. */
export function assignHands(frames) {
  const raw = track(frames), two = raw.map(w => w[0] >= 0 && w[1] >= 0), any = raw.filter(w => w[0] >= 0 || w[1] >= 0).length;
  const solo = two.filter(Boolean).length < Math.max(2, 0.1 * any); // one hand in the clip: keep it in one slot
  const who = solo ? raw.map(w => w.map(k => (k >= 0 ? 0 : -1))) : raw, vote = [[0, 0], [0, 0]];
  frames.forEach((f, t) => { for (const s of [0, 1]) {
    const k = who[t][s];
    if (k < 0 || (solo && two[t] && s)) continue;
    const d = WRIST.map(q => (seen(f, q) ? Math.hypot(f[q * 3] - f[s * 63], f[q * 3 + 1] - f[s * 63 + 1]) : NaN));
    vote[k][s] += 1;
    if (Number.isFinite(d[0]) && Number.isFinite(d[1])) { if (Math.abs(d[0] - d[1]) > 0.03) vote[k][d[1] < d[0] ? 1 : 0] += 2; }
    else if (Number.isFinite(d[0]) || Number.isFinite(d[1])) { const q = Number.isFinite(d[1]) ? 1 : 0; if (d[q] < 0.08) vote[k][q] += 1; }
  } });
  const side = vote[0][0] + vote[1][1] >= vote[0][1] + vote[1][0] ? [0, 1] : [1, 0];
  return frames.map((f, t) => {
    const out = new Float32Array(N_POINTS4 * 3).fill(NaN);
    out.set(f.subarray(126, N_POINTS4 * 3), 126);
    for (const s of [0, 1]) if (who[t][s] >= 0) out.set(f.subarray(s * 63, s * 63 + 63), (solo && two[t] ? s : side[who[t][s]]) * 63);
    return out;
  });
}

/** -> { x, valid, fmask, frames } or null when no hand was seen. */
export function prepareClip4(frames) {
  const clip = assignHands(frames);
  let first = -1, last = -1;
  clip.forEach((f, i) => { if (seen(f, 0) || seen(f, 21)) { if (first < 0) first = i; last = i; } });
  if (first < 0) return null;
  let seg = clip.slice(Math.max(0, first - PAD4), Math.min(clip.length - 1, last + PAD4) + 1);
  if (seg.length > TMAX4) { const n = seg.length; seg = Array.from({ length: TMAX4 }, (_, k) => seg[Math.floor((k * (n - 1)) / (TMAX4 - 1) + 0.5)]); }
  const x = new Float32Array(TMAX4 * N_POINTS4 * 3), valid = new Float32Array(TMAX4 * N_POINTS4), fmask = new Float32Array(TMAX4);
  seg.forEach((f, t) => {
    fmask[t] = 1;
    for (let i = 0; i < N_POINTS4; i++) {
      if (![0, 1, 2].every(c => Number.isFinite(f[i * 3 + c]))) continue;
      valid[t * N_POINTS4 + i] = 1; x.set(f.subarray(i * 3, i * 3 + 3), (t * N_POINTS4 + i) * 3);
    }
  });
  return { x, valid, fmask, frames: seg.length };
}
