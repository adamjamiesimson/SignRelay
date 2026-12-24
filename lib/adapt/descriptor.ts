import { hasHand } from "../../engine-v3/web/preprocess.mjs";
import { handSpan, LEFT_SHOULDER, observed, RIGHT_SHOULDER, type LandmarkClip } from "./clip";

/**
 * Landmark descriptor for language-independent matching: per frame and hand, whether it is
 * visible, where the wrist is relative to the shoulders (in shoulder widths), and the
 * finger shape relative to the wrist (in palm lengths). Position in the picture, distance
 * from the camera and hand size cancel out here, so no per-user setup step is needed.
 */
export const STEPS = 24;
export const HAND_VALUES = 43; // visible, wrist x/y, 20 joints x/y
export const DESCRIPTOR_VALUES = HAND_VALUES * 2;
export type Descriptor = { rows: Float32Array[] };

const FALLBACK_SHOULDER_WIDTH = 0.3;

/** Median shoulders over the sign: steadier than per-frame pose, and survives pose dropouts. */
export function bodyFrame(clip: LandmarkClip) {
  const xs: number[] = [], ys: number[] = [], widths: number[] = [];
  for (const f of clip) {
    if (!observed(f, LEFT_SHOULDER) || !observed(f, RIGHT_SHOULDER)) continue;
    const [lx, ly, rx, ry] = [f[LEFT_SHOULDER * 3], f[LEFT_SHOULDER * 3 + 1], f[RIGHT_SHOULDER * 3], f[RIGHT_SHOULDER * 3 + 1]];
    xs.push((lx + rx) / 2); ys.push((ly + ry) / 2); widths.push(Math.hypot(lx - rx, ly - ry));
  }
  if (!xs.length) return null;
  return { x: median(xs), y: median(ys), width: Math.max(0.05, median(widths)) };
}

export function median(values: number[]) {
  const sorted = [...values].sort((a, b) => a - b);
  const middle = sorted.length >> 1;
  return sorted.length % 2 ? sorted[middle] : (sorted[middle - 1] + sorted[middle]) / 2;
}

function handRow(frame: Float32Array, slot: number, body: { x: number; y: number; width: number }, out: Float32Array, offset: number) {
  const wrist = slot * 21;
  if (!observed(frame, wrist)) return;
  const wx = frame[wrist * 3], wy = frame[wrist * 3 + 1];
  const knuckle = (wrist + 9) * 3;
  writeHand(out, offset, (wx - body.x) / body.width, (wy - body.y) / body.width,
    Math.hypot(frame[knuckle] - wx, frame[knuckle + 1] - wy),
    joint => [frame[(wrist + joint) * 3] - wx, frame[(wrist + joint) * 3 + 1] - wy],
    // A foreshortened palm would inflate the shape: use the larger of two palm measures.
    Math.hypot(frame[(wrist + 5) * 3] - frame[(wrist + 17) * 3], frame[(wrist + 5) * 3 + 1] - frame[(wrist + 17) * 3 + 1]));
}

function writeHand(out: Float32Array, offset: number, x: number, y: number, palm: number, joint: (index: number) => [number, number], breadth: number) {
  const scale = Math.max(palm, breadth * 1.2, 1e-4);
  out[offset] = 1;
  out[offset + 1] = clamp(x, 4); out[offset + 2] = clamp(y, 4);
  for (let j = 1; j < 21; j++) {
    const [dx, dy] = joint(j);
    out[offset + 1 + j * 2] = clamp(dx / scale, 4); out[offset + 2 + j * 2] = clamp(dy / scale, 4);
  }
}

/** @param fixedBody only for the ablation in evaluation/adapt. */
export function describe(clip: LandmarkClip, fixedBody?: { x: number; y: number; width: number }): Descriptor | null {
  const span = handSpan(clip).filter(hasHand);
  if (!span.length) return null;
  const wrists = span.flatMap(f => [0, 21].filter(w => observed(f, w)).map(w => [f[w * 3], f[w * 3 + 1]]));
  const body = fixedBody ?? bodyFrame(clip)
    ?? { x: median(wrists.map(w => w[0])), y: median(wrists.map(w => w[1])), width: FALLBACK_SHOULDER_WIDTH };
  const rows = span.map(frame => {
    const row = new Float32Array(DESCRIPTOR_VALUES);
    handRow(frame, 0, body, row, 0);
    handRow(frame, 1, body, row, HAND_VALUES);
    return row;
  });
  return { rows: resample(rows) };
}

/**
 * Templates saved by the original personal-sign panel hold 24 rows of 208 or 240 numbers:
 * per hand a flag, the wrist relative to the shoulders and 21 xyz joints. They lack the
 * camera aspect ratio, which squashes one axis, so it is supplied by the caller.
 */
export function describeLegacyRows(rows: ArrayLike<number>[], aspect: number): Descriptor {
  return { rows: resample(rows.map(row => {
    const out = new Float32Array(DESCRIPTOR_VALUES);
    [0, 66].forEach((start, slot) => {
      if (!row[start]) return;
      const at = (joint: number): [number, number] => [row[start + 3 + joint * 3], row[start + 4 + joint * 3] / aspect];
      const [kx, ky] = at(9), [ix, iy] = at(5), [px, py] = at(17);
      writeHand(out, slot * HAND_VALUES, row[start + 1], row[start + 2] / aspect, Math.hypot(kx, ky), at, Math.hypot(ix - px, iy - py));
    });
    return out;
  })) };
}

function resample(rows: Float32Array[]) {
  if (rows.length === STEPS) return rows;
  return Array.from({ length: STEPS }, (_, k) => {
    const position = k * (rows.length - 1) / (STEPS - 1);
    const a = rows[Math.floor(position)], b = rows[Math.ceil(position)], w = position - Math.floor(position);
    const nearest = w < 0.5 ? a : b;
    const out = new Float32Array(DESCRIPTOR_VALUES);
    for (let hand = 0; hand < DESCRIPTOR_VALUES; hand += HAND_VALUES) {
      const both = a[hand] && b[hand];
      for (let i = hand; i < hand + HAND_VALUES; i++) out[i] = both ? a[i] * (1 - w) + b[i] * w : nearest[i];
    }
    return out;
  });
}

const clamp = (value: number, limit: number) => Math.max(-limit, Math.min(limit, Number.isFinite(value) ? value : 0));
