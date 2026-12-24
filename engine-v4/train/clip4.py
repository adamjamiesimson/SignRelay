"""V4 input contract: [T, 55, 3] landmarks (two hands + 13 upper-body pose points), hands assigned to body sides.

V3.x puts each hand into the slot named by MediaPipe's per-frame Left/Right label and drops the second hand when both get the
same label. For two-handed signing that swaps and loses hands. V4 keeps both, follows each physical hand by position, and gives
it the slot of the body side it belongs to (label and nearest pose wrist vote over the whole clip). Mirrored by engine-v4/web/clip4.mjs.

Points: 0..20 hand on the side of pose point 15, 21..41 hand on the side of pose point 16, 42..54 pose (POSE order of engine-v3).
"""
import os, sys
import numpy as np
HERE = os.path.dirname(os.path.abspath(__file__)); sys.path[:0] = [f"{HERE}/../../engine-v3/pipeline"]
from hands import track  # noqa: E402
from points import POSE, POSE_MIRROR  # noqa: E402

N, TMAX, PAD = 55, 48, 2
WR = (53, 54)
MIRROR = list(range(21, 42)) + list(range(21)) + [42 + POSE.index(POSE_MIRROR[p]) for p in POSE]


def gather(z):
    """One extracted .npz -> raw [T,55,3]; a second hand that shared the first one's label goes into the free slot.
    Also returns, per frame, 1 + the slot of that second hand (0 = none), so V3.x can be scored on what it really receives."""
    w, h = float(z["width"]), float(z["height"]); L = max(w, h)
    H = z["hands"].astype(np.float32).reshape(-1, 42, 3); d = z["hand_dropped"].astype(np.float32) if "hand_dropped" in z else np.full((len(H), 21, 3), np.nan, np.float32); drop = np.zeros(len(H), np.int8)
    for t in np.nonzero(np.isfinite(d[:, 0, 0]))[0]:
        free = [s for s in (0, 1) if not np.isfinite(H[t, s * 21, 0])]
        if free: H[t, free[0] * 21:free[0] * 21 + 21] = d[t]; drop[t] = free[0] + 1
    P = z["pose"].astype(np.float32)[:, POSE]; p = np.concatenate([H, P[..., :3]], 1)
    p[..., 0] *= w / L; p[..., 1] *= h / L
    p[:, 42:][P[..., 3] < .5] = np.nan
    return p, drop


def assign(p):
    """Move each physical hand into the slot of its body side. The label votes in every frame, a pose wrist when it is clear.
    When under a tenth of the frames show two hands, the clip has one hand: it stays in one slot although tracking broke or the label
    flickered. (Chosen on training clips: bench/slots.md.)"""
    who = track(p); vis = who >= 0; two = vis.all(1); solo = two.sum() < max(2, .1 * vis.any(1).sum())
    if solo: who = np.where(vis, 0, -1)
    vote = np.zeros((2, 2))
    for t, s in zip(*np.nonzero(vis)):
        if solo and two[t] and s: continue
        k = who[t, s]; w = p[t, s * 21, :2]; d = [np.hypot(*(p[t, q, :2] - w)) for q in WR]
        vote[k, s] += 1
        if np.isfinite(d[0]) and np.isfinite(d[1]):
            if abs(d[0] - d[1]) > .03: vote[k, int(d[1] < d[0])] += 2
        elif np.isfinite(d[0]) or np.isfinite(d[1]):
            q = int(np.isfinite(d[1]))
            if d[q] < .08: vote[k, q] += 1
    side = [0, 1] if vote[0, 0] + vote[1, 1] >= vote[0, 1] + vote[1, 0] else [1, 0]
    q = p.copy(); q[:, :42] = np.nan
    for t, s in zip(*np.nonzero(vis)):
        k = s if solo and two[t] else side[who[t, s]]; q[t, k * 21:k * 21 + 21] = p[t, s * 21:s * 21 + 21]
    return q


def span(p):
    e = np.nonzero(np.isfinite(p[:, [0, 21], 0]).any(1))[0]
    return None if not len(e) else (max(0, int(e[0]) - PAD), min(len(p) - 1, int(e[-1]) + PAD))


def prepare(p, tmax=TMAX):
    """Assigned clip -> x [tmax,55,3], valid [tmax,55], fmask [tmax], or None when no hand was seen."""
    s = span(p)
    if s is None: return None
    g = p[s[0]:s[1] + 1]
    if len(g) > tmax: g = g[np.floor(np.arange(tmax) * (len(g) - 1) / (tmax - 1) + .5).astype(int)]
    x = np.zeros((tmax, N, 3), np.float32); v = np.zeros((tmax, N), np.float32); m = np.zeros(tmax, np.float32)
    ok = np.isfinite(g).all(-1); x[:len(g)] = np.where(ok[..., None], np.nan_to_num(g), 0); v[:len(g)] = ok; m[:len(g)] = 1
    return x, v, m
