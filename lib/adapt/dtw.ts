import { DESCRIPTOR_VALUES, HAND_VALUES, type Descriptor } from "./descriptor";

export type DtwWeights = { location: number; shape: number; missing: number; band: number };
/** Chosen on development signers only (docs/adapt/EVALUATION.md). */
export const DTW_WEIGHTS: DtwWeights = { location: 0.5, shape: 1, missing: 1, band: 6 };

function frameCost(a: Float32Array, b: Float32Array, w: DtwWeights) {
  let total = 0, hands = 0;
  for (let hand = 0; hand < DESCRIPTOR_VALUES; hand += HAND_VALUES) {
    if (!a[hand] && !b[hand]) continue;
    hands++;
    if (!a[hand] || !b[hand]) { total += w.missing; continue; }
    const dx = a[hand + 1] - b[hand + 1], dy = a[hand + 2] - b[hand + 2];
    let shape = 0;
    for (let i = hand + 3; i < hand + HAND_VALUES; i++) { const d = a[i] - b[i]; shape += d * d; }
    total += w.location * Math.hypot(dx, dy) + w.shape * Math.sqrt(shape / 20);
  }
  return hands ? total / hands : 0;
}

/** Average cost per warping step inside a Sakoe-Chiba band. Both inputs have STEPS rows. */
export function dtwDistance(a: Descriptor, b: Descriptor, weights = DTW_WEIGHTS, cutoff = Infinity) {
  const n = a.rows.length, m = b.rows.length;
  if (n !== m || !n) return Infinity;
  const limit = cutoff * n;
  let previous = new Float64Array(m + 1).fill(Infinity), current = new Float64Array(m + 1);
  previous[0] = 0;
  for (let i = 1; i <= n; i++) {
    current.fill(Infinity);
    let best = Infinity;
    for (let j = Math.max(1, i - weights.band); j <= Math.min(m, i + weights.band); j++) {
      const before = Math.min(previous[j], current[j - 1], previous[j - 1]);
      if (before === Infinity) continue;
      const value = before + frameCost(a.rows[i - 1], b.rows[j - 1], weights);
      current[j] = value;
      if (value < best) best = value;
    }
    if (best > limit) return Infinity;
    [previous, current] = [current, previous];
  }
  return previous[m] / n;
}
