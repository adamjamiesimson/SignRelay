// Signing-hand selection on gathered frames (Float32Array(86*3) each). Mirror of pipeline/hands.py; see there for the reasons.
// PopSign, the training data, is signed with one hand while the other holds the phone. When a webcam shows two hands, the
// model is given the one that moves most; the other hand and its wrist are masked.

const PALM = [0, 5, 9, 13, 17], TIPS = [0, 4, 8, 12, 16, 20], WRIST = [53, 54], MAX_GAP = 8;
const seen = (f, s) => Number.isFinite(f[s * 63]);

function palm(f, s) {
  let x = 0, y = 0;
  for (const j of PALM) { x += f[(s * 21 + j) * 3] / 5; y += f[(s * 21 + j) * 3 + 1] / 5; }
  return [x, y];
}

/** For each frame, the physical hand (0/1) held by each input slot, or -1. Hands are followed by position. */
export function track(frames) {
  const last = [null, null], at = [-1e6, -1e6];
  const cost = (k, c) => Math.hypot(c[0] - last[k][0], c[1] - last[k][1]);
  return frames.map((f, t) => {
    const who = [-1, -1], obs = [0, 1].filter(s => seen(f, s)).map(s => [s, palm(f, s)]);
    if (!obs.length) return who;
    const live = [0, 1].filter(k => last[k] && t - at[k] <= MAX_GAP);
    let pairs;
    if (obs.length === 2) {
      let swap = false;
      if (live.length === 2) swap = cost(0, obs[1][1]) + cost(1, obs[0][1]) < cost(0, obs[0][1]) + cost(1, obs[1][1]);
      else if (live.length === 1) swap = cost(live[0], obs[1 - live[0]][1]) < cost(live[0], obs[live[0]][1]);
      pairs = swap ? [[1, obs[0]], [0, obs[1]]] : [[0, obs[0]], [1, obs[1]]];
    } else {
      const k = live.length === 2 ? (cost(0, obs[0][1]) <= cost(1, obs[0][1]) ? 0 : 1) : live.length === 1 ? live[0] : obs[0][0];
      pairs = [[k, obs[0]]];
    }
    for (const [k, [s, c]] of pairs) { who[s] = k; last[k] = c; at[k] = t; }
    return who;
  });
}

function travel(frames, who, k) {
  let previous = null, total = 0, n = 0;
  frames.forEach((f, t) => {
    for (const s of [0, 1]) {
      if (who[t][s] !== k) continue;
      if (previous) for (const j of TIPS) {
        const a = (s * 21 + j) * 3, b = (previous[1] * 21 + j) * 3;
        total += Math.hypot(f[a] - previous[0][b], f[a + 1] - previous[0][b + 1]) / TIPS.length;
      }
      previous = [f, s]; n++;
    }
  });
  return n ? total + 1e-3 * n : -1;
}

/** Frames with only the signing hand, or the same array when at most a tenth of the hand frames show two hands. */
export function signingHand(frames, share = 0.1) {
  const any = frames.filter(f => seen(f, 0) || seen(f, 1)).length, two = frames.filter(f => seen(f, 0) && seen(f, 1)).length;
  if (two < 2 || two < share * any) return frames;
  const who = track(frames), drop = travel(frames, who, 1) >= travel(frames, who, 0) ? 0 : 1;
  return frames.map((f, t) => {
    if (!who[t].includes(drop)) return f;
    const q = f.slice();
    for (const s of [0, 1]) {
      if (who[t][s] !== drop) continue;
      q.fill(NaN, s * 63, s * 63 + 63);
      if (who[t][1 - s] === 1 - drop) q.fill(NaN, WRIST[s] * 3, WRIST[s] * 3 + 3);
    }
    return q;
  });
}
