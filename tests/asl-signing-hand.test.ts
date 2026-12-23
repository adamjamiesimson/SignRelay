import { describe, expect, it } from "vitest";
import { signingHand, track } from "../engine-v3/web/hands.mjs";
import { N_POINTS } from "../engine-v3/web/preprocess.mjs";

/** `left`/`right`: wrist position of the hand in slot 0 / slot 1, or null. */
const frame = (left: number[] | null, right: number[] | null) => {
  const f = new Float32Array(N_POINTS * 3).fill(NaN);
  [left, right].forEach((at, slot) => { if (at) for (let j = 0; j < 21; j++) f.set([at[0] + j / 200, at[1], 0], (slot * 21 + j) * 3); });
  f.set([0.2, 0.5, 0], 53 * 3); f.set([0.7, 0.5, 0], 54 * 3);
  return f;
};
const has = (f: Float32Array, slot: number) => Number.isFinite(f[slot * 63]);

describe("signing hand selection", () => {
  it("keeps the moving hand and masks a still second hand with its wrist", () => {
    const frames = Array.from({ length: 12 }, (_, t) => frame([0.3, 0.6], [0.7 - t / 30, 0.3]));
    const out: Float32Array[] = signingHand(frames);
    expect(out.every(f => !has(f, 0) && has(f, 1))).toBe(true);
    expect(out.every(f => Number.isNaN(f[53 * 3]) && Number.isFinite(f[54 * 3]))).toBe(true);
    expect(frames.every(f => has(f, 0))).toBe(true); // the camera history is not modified
  });

  it("follows a hand whose left/right label flips", () => {
    const frames = Array.from({ length: 12 }, (_, t) => {
      const moving = [0.7 - t / 30, 0.3], still = [0.2, 0.6];
      return t % 5 === 2 ? frame(moving, still) : frame(still, moving);
    });
    expect(track(frames)[2]).toEqual([1, 0]);
    const out: Float32Array[] = signingHand(frames);
    out.forEach((f, t) => expect([has(f, 0), has(f, 1)]).toEqual(t % 5 === 2 ? [true, false] : [false, true]));
  });

  it("returns one-handed signing untouched, including a brief false second hand", () => {
    const frames = Array.from({ length: 30 }, (_, t) => frame(t === 4 ? [0.2, 0.6] : null, [0.7 - t / 60, 0.3]));
    expect(signingHand(frames)).toBe(frames);
    expect(signingHand([])).toEqual([]);
  });
});
