import type { LandmarkClip } from "../../lib/adapt/clip";

/** Deterministic synthetic hands for engineering tests. Not sign-language recordings. */
export type SyntheticSign = "circle" | "slide" | "hold" | "fist-hold";
export type SyntheticOptions = { frames?: number; scale?: number; x?: number; y?: number; noise?: number; rest?: number; gap?: [number, number] };

function random(seed: number) {
  let state = seed * 2654435761 >>> 0 || 1;
  return () => { state ^= state << 13; state >>>= 0; state ^= state >>> 17; state ^= state << 5; state >>>= 0; return state / 2 ** 32 - 0.5; };
}

export function syntheticClip(sign: SyntheticSign, seed = 1, options: SyntheticOptions = {}): LandmarkClip {
  const { frames = 24, scale = 1, x = 0.5, y = 0.45, noise = 0.004, rest = 3, gap } = options;
  const next = random(seed);
  const empty = () => {
    const frame = new Float32Array(86 * 3).fill(NaN);
    const put = (point: number, px: number, py: number) => { frame[point * 3] = px + next() * noise * 0.3; frame[point * 3 + 1] = py + next() * noise * 0.3; frame[point * 3 + 2] = 0; };
    // Shoulders and nose, about 0.2 apart at scale 1.
    put(42, x, y - 0.18 * scale); put(49, x + 0.1 * scale, y); put(50, x - 0.1 * scale, y);
    return { frame, put };
  };
  const clip: LandmarkClip = [];
  for (let i = 0; i < rest; i++) clip.push(empty().frame);
  for (let t = 0; t < frames; t++) {
    const { frame, put } = empty(), phase = t / (frames - 1);
    if (!gap || t < gap[0] || t >= gap[1]) {
      const [dx, dy] = sign === "circle" ? [Math.cos(phase * 2 * Math.PI) * 0.08, Math.sin(phase * 2 * Math.PI) * 0.08]
        : sign === "slide" ? [phase * 0.24 - 0.12, 0.02] : [0, 0];
      const wx = x + (dx - 0.02) * scale, wy = y + (dy + 0.1) * scale;
      put(21, wx, wy);
      for (let finger = 0; finger < 5; finger++) for (let joint = 1; joint <= 4; joint++) {
        const reach = sign === "fist-hold" || (sign === "slide" && finger > 1) ? 0.03 + joint * 0.003 : 0.02 + joint * 0.012;
        const angle = -Math.PI / 2 + (finger - 2) * 0.22;
        put(21 + finger * 4 + joint, wx + Math.cos(angle) * reach * scale, wy + Math.sin(angle) * reach * scale);
      }
    }
    clip.push(frame);
  }
  for (let i = 0; i < rest; i++) clip.push(empty().frame);
  return clip;
}
