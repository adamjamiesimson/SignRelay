"""Which physical hand is which. MediaPipe's per-frame Left/Right label is an observation, not an identity: it flips inside
28 % of one-handed PopSign clips, and two hands with the same label used to lose one. So every detected hand is kept with its
label and score, and identify() finds the cheapest consistent naming over the whole clip. Evidence, strongest first: the body
model's own left and right wrist, where each hand was a moment ago, and MediaPipe's label.
"""
import numpy as np

PALM = (0, 5, 9, 13, 17)      # stable under finger motion
MAX_GAP_MS = 550              # after this long unseen, a hand's old position says nothing
POSE_WRIST = (15, 16)         # MediaPipe pose: the signer's own left and right wrist
CAP, W_POSE, W_LABEL, SWITCH = .3, 1.5, .06, .3      # distances are in units of the longer image side


def doubles(obs, score, pose, vis_min=0.5):
    """[T] observation index that is a second detection of the *same* hand, or -1.

    MediaPipe sometimes reports one hand twice and misses the other. Overlap alone does not show it, because clasped hands overlap
    too. It counts as double only if both detections sit on one body wrist while the body's other wrist is clearly elsewhere.
    """
    out = np.full(len(obs), -1); xy = obs[..., :2]
    for t in np.nonzero(np.isfinite(xy[:, :2, 0, 0]).all(1))[0]:
        a, b = xy[t, 0], xy[t, 1]; size = (np.hypot(*(a[9] - a[0])) + np.hypot(*(b[9] - b[0]))) / 2; w = pose[t, POSE_WRIST]
        if np.hypot(*(a - b).T).mean() > .6 * size or not np.isfinite(w[:, 0]).all() or (w[:, 3] < vis_min).any(): continue
        d = np.hypot(*np.moveaxis(np.stack([a, b])[:, None, 0] - w[None, :, :2], -1, 0)); side = d.argmin(1)       # [2 detections, 2 body wrists]
        if side[0] == side[1] and d[:, 1 - side[0]].min() > 1.2 * size and d[:, 1 - side[0]].min() > 2 * d[:, side[0]].max(): out[t] = int(np.argmin(score[t, :2]))
    return out


def identify(obs, label, score, pose, ts_ms, vis_min=0.5):
    """obs [T,K,21,3] aspect-corrected (NaN = none), label [T,K] 0 "Left" | 1 "Right" | -1, pose [T,33,4] aspect-corrected.

    Returns index [T,2]: the observation that is the signer's left / right hand, or -1; basis per hand ("pose" | "label" |
    "none"); agreement: share of frames where MediaPipe's label equals the resolved hand (None if the hand never appears);
    doubles: frames in which a second detection of the same hand was set aside (it stays in the stored observations).
    Best path over the clip: each state names the hands of one frame and remembers where each hand was last seen.
    """
    T = len(obs); centre, wrist = obs[:, :, list(PALM), :2].mean(2), obs[:, :, 0, :2]; dist = lambda a, b: min(CAP, float(np.hypot(a[0] - b[0], a[1] - b[1])))
    double = doubles(obs, score, pose, vis_min)
    paths = [(0., (None, None), (-1e12, -1e12), None)]                       # cost, last position per side, last time per side, history
    for t in range(T):
        seen = [k for k in range(obs.shape[1]) if k != double[t] and np.isfinite(centre[t, k, 0])][:2]
        if not seen: paths = [(c, pos, when, (h, (-1, -1))) for c, pos, when, h in paths]; continue
        options = [(seen[0], seen[1]), (seen[1], seen[0])] if len(seen) == 2 else [(seen[0], -1), (-1, seen[0])]; nxt = []
        for opt in options:
            fixed = 0.
            for side, k in enumerate(opt):
                if k < 0: continue
                w, v = pose[t, POSE_WRIST[side]], pose[t, POSE_WRIST[1 - side]]
                if np.isfinite(w[0]) and w[3] >= vis_min: fixed += W_POSE * dist(wrist[t, k], w)
                elif np.isfinite(v[0]) and v[3] >= vis_min: fixed += W_POSE * max(0., .15 - dist(wrist[t, k], v))      # it sits on the other wrist
                if label[t, k] >= 0 and label[t, k] != side: fixed += W_LABEL * float(score[t, k])
            best = None
            for c, pos, when, h in paths:
                move = sum(dist(centre[t, k], pos[side]) for side, k in enumerate(opt) if k >= 0 and pos[side] is not None and ts_ms[t] - when[side] <= MAX_GAP_MS)
                # One hand vanishing in the very frame another appears is unlikely, more so if they are in the same place.
                if len(seen) == 1:
                    side = 0 if opt[0] >= 0 else 1; o = 1 - side; stale = pos[side] is None or ts_ms[t] - when[side] > MAX_GAP_MS
                    if stale and pos[o] is not None and ts_ms[t] - when[o] <= MAX_GAP_MS: move += SWITCH - dist(centre[t, opt[side]], pos[o]) / 2
                if best is None or c + move + fixed < best[0]: best = (c + move + fixed, pos, when, h)
            c, pos, when, h = best
            nxt.append((c, tuple(centre[t, k] if k >= 0 else pos[i] for i, k in enumerate(opt)), tuple(ts_ms[t] if k >= 0 else when[i] for i, k in enumerate(opt)), (h, opt)))
        paths = nxt
    h, who = min(paths, key=lambda p: p[0])[3], []
    while h is not None: h, opt = h; who.append(opt)
    who = np.array(who[::-1], int).reshape(T, 2); basis, agree = [], []
    for side in (0, 1):
        t = np.nonzero(who[:, side] >= 0)[0]; w = pose[t, POSE_WRIST[side]]
        basis.append("none" if not len(t) else "pose" if (np.isfinite(w[:, 0]) & (w[:, 3] >= vis_min)).sum() >= 3 else "label")
        agree.append(round(float(np.mean(label[t, who[t, side]] == side)), 4) if len(t) else None)
    return {"index": who, "basis": basis, "agreement": agree, "doubles": int((double >= 0).sum())}


def gather(obs, index):
    """[T,2,21,C] by physical hand from observations and an identity index."""
    out = np.full((len(obs), 2) + obs.shape[2:], np.nan, np.float32)
    for side in (0, 1):
        t = np.nonzero(index[:, side] >= 0)[0]; out[t, side] = obs[t, index[t, side]]
    return out


def two_hand_stats(hands):
    p = np.isfinite(hands[:, :, 0, 0]); some = p.any(1).sum()
    return {"hand_visibility": round(float(p.any(1).mean()), 4) if len(p) else 0.0,
            "two_hand_fraction": round(float(p.all(1).sum() / some), 4) if some else 0.0,
            "hand_count": int(2 if some and p.all(1).sum() >= max(2, .1 * some) else 1 if some else 0)}


def relations(hands, pose, ts_ms):
    """Spatial and movement signals per frame, in shoulder widths so that distance to the camera drops out. NaN = unknown.

    A stationary supporting hand stays in the data: it has a position and near-zero speed, which is not the same as missing.
    """
    sh = pose[:, 11:13, :2]; width = np.nanmedian(np.hypot(*(sh[:, 0] - sh[:, 1]).T)) if np.isfinite(sh).any() else np.nan
    if not np.isfinite(width) or width < 1e-3: width = np.nan
    wrist, tip = hands[:, :, 0, :2], hands[:, :, 8, :2]; dt = np.diff(ts_ms).astype(np.float32) / 1000
    speed = np.full(wrist.shape[:2], np.nan, np.float32)
    if len(hands) > 1: speed[1:] = np.hypot(*np.moveaxis(np.diff(wrist, axis=0), -1, 0)) / dt[:, None] / width
    return {"shoulder_width": np.float32(width), "wrist_speed": speed,
            "hands_offset": ((wrist[:, 1] - wrist[:, 0]) / width).astype(np.float32),
            "wrist_to_nose": ((wrist - pose[:, None, 0, :2]) / width).astype(np.float32),
            "index_to_other_wrist": (np.hypot(*np.moveaxis(tip - wrist[:, ::-1], -1, 0)) / width).astype(np.float32)}
