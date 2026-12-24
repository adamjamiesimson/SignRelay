"""Hand identity and signing-hand selection on gathered clips [T,86,3]. Mirrored by web/hands.mjs.

Why: MediaPipe's per-frame Left/Right label flips inside 28 % of one-handed PopSign validation clips, so one physical
hand jumps between input slots. And all PopSign signs are one-handed (the other hand holds the phone), so a model
trained on it has never seen a second hand.

track(p)    says which *physical* hand each slot holds in each frame, by position.
solo(p)     when two hands are really present, keep the one that moves most and mask the other hand and its wrist.
            The kept hand stays in the slot MediaPipe gave it: a V3.1 trained with flipping labels loses accuracy
            when one-handed clips are re-slotted (83.0 -> 82.2 % top-1, 852 validation clips), so they are untouched.
"""
import numpy as np

HAND = (slice(0, 21), slice(21, 42))
WRIST = (53, 54)              # pose wrist on the side of slot 0 ("Left": pose 15) and slot 1 (pose 16)
MAX_GAP = 8                   # frames (~530 ms) a hand may be missing and still be continued by position
KEY = (0, 5, 9, 13, 17)       # palm points: stable under finger motion


def _palm(h): return h[list(KEY), :2].mean(0)


def track(p):
    """who [T,2]: physical hand index (0/1) held by each input slot, -1 when the slot is empty."""
    T = len(p); last = [None, None]; seen = [-10**6, -10**6]; who = np.full((T, 2), -1)
    for t in range(T):
        obs = [(s, _palm(p[t, HAND[s]])) for s in (0, 1) if np.isfinite(p[t, s * 21, 0])]
        if not obs: continue
        live = [k for k in (0, 1) if last[k] is not None and t - seen[k] <= MAX_GAP]
        cost = lambda k, c: float(np.hypot(*(c - last[k])))
        if len(obs) == 2:
            if len(live) == 2: swap = cost(0, obs[1][1]) + cost(1, obs[0][1]) < cost(0, obs[0][1]) + cost(1, obs[1][1])
            elif len(live) == 1: k = live[0]; swap = cost(k, obs[1 - k][1]) < cost(k, obs[k][1])
            else: swap = False
            pairs = [(1, obs[0]), (0, obs[1])] if swap else [(0, obs[0]), (1, obs[1])]
        else:
            if len(live) == 2: k = 0 if cost(0, obs[0][1]) <= cost(1, obs[0][1]) else 1
            elif len(live) == 1: k = live[0]
            else: k = obs[0][0]
            pairs = [(k, obs[0])]
        for k, (s, c) in pairs: who[t, s] = k; last[k] = c; seen[k] = t
    return who


TIPS = (0, 4, 8, 12, 16, 20)


def travel(p, who, k):
    """Mean path length of the wrist and fingertips of physical hand k over the frames that show it."""
    h = [p[t, [s * 21 + j for j in TIPS], :2] for t in range(len(p)) for s in (0, 1) if who[t, s] == k]
    if not h: return -1.0
    h = np.stack(h).astype(np.float64)
    return float(np.hypot(*np.moveaxis(np.diff(h, axis=0), -1, 0)).mean(1).sum()) + 1e-3 * len(h)


def solo(p, share=0.1, arm=True):
    """Applied only when at least `share` of the hand-visible frames show two hands."""
    f = np.isfinite(p[:, [0, 21], 0]); n = int(f.any(1).sum()); two = int(f.all(1).sum())
    if two < 2 or two < share * n: return p
    who = track(p); drop = 0 if travel(p, who, 1) >= travel(p, who, 0) else 1
    q = p.copy()
    for t in range(len(p)):
        for s in (0, 1):
            if who[t, s] == drop:
                q[t, HAND[s]] = np.nan
                if arm and who[t, 1 - s] == 1 - drop: q[t, WRIST[s]] = np.nan
    return q
