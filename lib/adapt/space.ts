import { DIRECTIONS, GAINS, SCALES, SPACE_RANK } from "./space-data";

/**
 * The space personal signs are compared in: V3.1's embedding with the 64 directions in which
 * one person's repeats of one sign vary turned down. It is fixed for everyone and applied to
 * stored embeddings when they are loaded, so nothing saved has to change when it does.
 */
const bytes = (text: string) => Uint8Array.from(atob(text), character => character.charCodeAt(0));
const floats = (text: string) => new Float32Array(bytes(text).buffer);
let space: { directions: Float32Array; gains: Float32Array; size: number } | null = null;

function load() {
  const values = new Int8Array(bytes(DIRECTIONS).buffer), scales = floats(SCALES), size = values.length / SPACE_RANK;
  return space = { directions: Float32Array.from(values, (value, i) => value / 127 * scales[Math.floor(i / size)]), gains: floats(GAINS), size };
}

/** @returns a new unit vector. */
export function toPersonalSpace(embedding: ArrayLike<number>): Float32Array {
  const { directions, gains, size } = space ?? load(), out = Float32Array.from(embedding);
  for (let r = 0; r < gains.length; r++) {
    let along = 0;
    for (let i = 0; i < size; i++) along += embedding[i] * directions[r * size + i];
    along *= gains[r];
    for (let i = 0; i < size; i++) out[i] -= along * directions[r * size + i];
  }
  return normalise(out);
}

export function normalise(vector: Float32Array): Float32Array {
  let sum = 0;
  for (const value of vector) sum += value * value;
  const norm = Math.sqrt(sum);
  if (norm > 1e-6) for (let i = 0; i < vector.length; i++) vector[i] /= norm;
  return vector;
}

export const dot = (a: Float32Array, b: Float32Array, offset = 0) => { let sum = 0; for (let i = 0; i < a.length; i++) sum += a[i] * b[offset + i]; return sum; };

const OUTLIER_POWER = 8;
/**
 * One vector for a sign. An example that disagrees with the others counts for less, so one
 * odd or wrongly labelled recording cannot pull the sign away. With two there is no majority.
 */
export function prototypeOf(examples: Float32Array[]): Float32Array | null {
  if (!examples.length) return null;
  const total = new Float32Array(examples[0].length);
  for (const example of examples) for (let k = 0; k < total.length; k++) total[k] += example[k];
  const agreement = examples.map(example => (dot(example, total) - 1) / Math.max(1, examples.length - 1));
  const most = Math.max(...agreement), mean = new Float32Array(total.length);
  examples.forEach((example, i) => {
    const weight = examples.length > 2 ? Math.exp(OUTLIER_POWER * (agreement[i] - most)) : 1;
    for (let k = 0; k < mean.length; k++) mean[k] += example[k] * weight;
  });
  return normalise(mean);
}
