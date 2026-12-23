/**
 * The space personal signs are compared in: the model's embedding with the directions in which
 * one person's repeats of one sign vary turned down. It is fixed for everyone and applied to
 * stored embeddings when they are loaded, so nothing saved has to change when it does.
 */
export type Space = { readonly size: number; /** One after another, `size` values each. */ readonly directions: Float32Array; /** How strongly each is turned down, 0 to 1. */ readonly gains: Float32Array };

const bytes = (text: string) => Uint8Array.from(atob(text), character => character.charCodeAt(0));
const floats = (text: string) => new Float32Array(bytes(text).buffer);
/** Reads the compact form written by evaluation/adapt/fit_space.py. */
export function decodeSpace(data: { DIRECTIONS: string; SCALES: string; GAINS: string }): Space {
  const values = new Int8Array(bytes(data.DIRECTIONS).buffer), scales = floats(data.SCALES), gains = floats(data.GAINS), size = values.length / gains.length;
  return { size, gains, directions: Float32Array.from(values, (value, i) => value / 127 * scales[Math.floor(i / size)]) };
}

/** @returns a new unit vector. */
export function toSpace({ directions, gains, size }: Space, embedding: ArrayLike<number>): Float32Array {
  const out = Float32Array.from(embedding);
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
 * `extra` is added to the average, with 1 counting as much as one of the examples.
 */
export function prototypeOf(examples: Float32Array[], extra?: { vector: Float32Array; weight: number }): Float32Array | null {
  if (!examples.length) return null;
  const total = new Float32Array(examples[0].length);
  for (const example of examples) for (let k = 0; k < total.length; k++) total[k] += example[k];
  const agreement = examples.map(example => (dot(example, total) - 1) / Math.max(1, examples.length - 1));
  const most = Math.max(...agreement), weights = examples.map((_, i) => examples.length > 2 ? Math.exp(OUTLIER_POWER * (agreement[i] - most)) : 1);
  const all = weights.reduce((a, b) => a + b, 0), mean = new Float32Array(total.length);
  examples.forEach((example, i) => { for (let k = 0; k < mean.length; k++) mean[k] += example[k] * weights[i] / all; });
  if (extra) for (let k = 0; k < mean.length; k++) mean[k] += extra.vector[k] * extra.weight / examples.length;
  return normalise(mean);
}
