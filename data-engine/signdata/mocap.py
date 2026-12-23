"""Studio Galt Sign Language Mocap Archive (CC0) -> landmarks in the extractor's format.

Forward kinematics on the 52-bone Mixamo skeleton gives joint positions. A virtual camera turns them into image landmarks that
follow MediaPipe's conventions, at 15 Hz. This is SYNTHETIC data from one studio and one hearing signer:
  * joints are rig joints, not MediaPipe's learned surface points; fingertips, nose, eyes, ears and mouth are extrapolated
    from the nearest bone (the pack has no fingertip bones and no face)
  * nothing is occluded and nothing jitters, unlike tracked video
Every row carries synthetic=True. Use it to teach two-handed structure next to real clips, never to measure accuracy.
"""
import hashlib, json, math

import numpy as np

from . import extract as X

B = "mixamorig:"; SIDE = ("Left", "Right"); FINGERS = ("Thumb", "Index", "Middle", "Ring", "Pinky")
TIP = {"Thumb": .85, "Index": .8, "Middle": .8, "Ring": .8, "Pinky": .85}      # tip length as a share of the phalanx before it
# Head-bone frame of the rest pose, centimetres: x to the signer's left, y up, z forward.
FACE = {0: (0, 7.5, 12.5), 2: (3.2, 11, 9.5), 5: (-3.2, 11, 9.5), 7: (7.6, 9, 0), 8: (-7.6, 9, 0), 9: (2.4, 3.6, 10), 10: (-2.4, 3.6, 10)}


def qmat(q):
    x, y, z, w = np.moveaxis(np.asarray(q, np.float64) / np.linalg.norm(q, axis=-1, keepdims=True), -1, 0)
    return np.stack([np.stack([1 - 2 * (y * y + z * z), 2 * (x * y - z * w), 2 * (x * z + y * w)], -1),
                     np.stack([2 * (x * y + z * w), 1 - 2 * (x * x + z * z), 2 * (y * z - x * w)], -1),
                     np.stack([2 * (x * z - y * w), 2 * (y * z + x * w), 1 - 2 * (x * x + y * y)], -1)], -2)


def timebase(d):
    """(frame rate to use, reason). Files labelled 25 or 30 fps move as far per frame as the 60 fps files, so they play 2 to 2.4
    times too slowly at their published rate; the capture system records at 60. See docs/data/DATASET_ACQUISITION_REPORT.md."""
    return (float(d["fps"]), "published") if d["fps"] >= 50 else (60.0, f"assumed 60, published {d['fps']}")


def unit(d):
    """Centimetres per file unit: some exports are in metres."""
    return 100. if np.linalg.norm(d["rest"][B + "LeftForeArm"]["t"]) < 1 else 1.


def joints(d, fps=None):
    """{bone: (positions [T,3] cm, rotations [T,3,3])}, y up, signer facing +z, sampled at the analysis rate."""
    T, k, out = d["frames"], unit(d), {}; fps = fps or timebase(d)[0]
    pick = np.minimum(np.round(np.arange(max(1, math.ceil(T * X.FPS / fps - 1e-9))) * fps / X.FPS).astype(int), T - 1)
    names, parents = d["bones"], d["parents"]

    def solve(i):
        n = names[i]
        if n in out: return out[n]
        q = np.asarray(d["quats"][n], np.float64).reshape(-1, 4) if n in d["quats"] else np.tile(d["rest"][n]["q"], (T, 1))
        if len(q) != T or (np.linalg.norm(q, axis=1) < .5).any(): raise ValueError(f"bad rotation track for {n}")
        R = qmat(q[pick])
        if parents[i] < 0: p = k * np.asarray(d["hips_pos"], np.float64).reshape(-1, 3)[pick]
        else: pp, pR = solve(parents[i]); p = pp + pR @ (k * np.asarray(d["rest"][n]["t"], np.float64)); R = pR @ R
        out[n] = (p, R); return out[n]

    for i in range(len(names)): solve(i)
    return out


def rest_head(d):
    e = {"frames": 1, "fps": 15, "bones": d["bones"], "parents": d["parents"], "rest": d["rest"], "quats": {b: d["rest"][b]["q"] for b in d["bones"]}, "hips_pos": d["rest"][B + "Hips"]["t"]}
    return joints(e, 15)[B + "Head"][1][0]


def world(d, fps=None):
    """hands [T,2,21,3] (signer's left, right) and pose [T,33,3] in centimetres; pose points the rig cannot give are NaN."""
    need = [f"{B}{side}{b}" for side in SIDE for b in ["Arm", "ForeArm", "Hand", "UpLeg", "Leg", "Foot"] + [f"Hand{f}{k}" for f in FINGERS for k in (1, 2, 3)]]
    lost = [b[len(B):] for b in need if b not in set(d["bones"])]
    if lost: raise ValueError("bones missing from the export: " + ", ".join(lost[:4]))
    J = joints(d, fps); T = len(J[B + "Hips"][0]); H, P = np.zeros((T, 2, 21, 3)), np.full((T, 33, 3), np.nan)
    for s, side in enumerate(SIDE):
        H[:, s, 0] = J[f"{B}{side}Hand"][0]
        for f, name in enumerate(FINGERS):
            q = [J[f"{B}{side}Hand{name}{k}"] for k in (1, 2, 3)]
            for k in range(3): H[:, s, 1 + 4 * f + k] = q[k][0]
            if f"{B}{side}Hand{name}4" in J: H[:, s, 4 + 4 * f] = J[f"{B}{side}Hand{name}4"][0]; continue       # exports with fingertip bones
            bone = np.linalg.norm(q[2][0] - q[1][0], axis=-1, keepdims=True); H[:, s, 4 + 4 * f] = q[2][0] + q[2][1][:, :, 1] * bone * TIP[name]
        for idx, bone in ((11, "Arm"), (13, "ForeArm"), (15, "Hand"), (23, "UpLeg"), (25, "Leg"), (27, "Foot")): P[:, idx + s] = J[f"{B}{side}{bone}"][0]
    if B + "Head" in J:                                     # 21 exports have no head bone: their face points stay missing
        hp, hR = J[B + "Head"]; undo = np.linalg.inv(rest_head(d))
        for i, off in FACE.items(): P[:, i] = hp + hR @ undo @ np.array(off, float)
    return H, P


def camera(d_id, variant=0, portrait=False):
    """Variant 0 is straight ahead at chest height. Others are drawn from the clip id, so every run gives the same views."""
    u = lambda k: int(hashlib.sha256(f"slma-cam-1|{d_id}|{variant}|{k}".encode()).hexdigest()[:8], 16) / 2 ** 32
    j = 0 if variant == 0 else 1
    return {"yaw": j * math.radians(50 * u("yaw") - 25), "pitch": j * math.radians(22 * u("pitch") - 14), "distance": 95 + j * (60 * u("d") - 20), "shift": (j * (24 * u("x") - 12), j * (16 * u("y") - 8)),
            "width": 270 if portrait else 480, "height": 480 if portrait else 360, "half_fov": math.radians(33)}


def project(H, P, cam):
    """Pinhole camera. x, y in [0,1] of the image; z as MediaPipe scales it: relative to the wrist or hips, in image widths."""
    chest = np.nanmedian(P[:, 11:13].mean(1), 0) + np.array([cam["shift"][0], 4 + cam["shift"][1], 0])
    cy, sy, cp, sp = math.cos(cam["yaw"]), math.sin(cam["yaw"]), math.cos(cam["pitch"]), math.sin(cam["pitch"])
    R = np.array([[1, 0, 0], [0, cp, -sp], [0, sp, cp]]) @ np.array([[cy, 0, sy], [0, 1, 0], [-sy, 0, cy]])
    w, h = cam["width"], cam["height"]; f = max(w, h) / 2 / math.tan(cam["half_fov"])

    def one(X3, ref):
        c = (X3 - chest) @ R.T; depth = np.maximum(cam["distance"] - c[..., 2], 5.); rz = ref(c)
        # The camera faces the signer, so the signer's left (+x) is on the right of the image, as in an unmirrored webcam.
        return np.stack([.5 + c[..., 0] * f / depth / w, .5 - c[..., 1] * f / depth / h, -(c[..., 2] - rz) * f / depth / w], -1)

    return one(H, lambda c: c[..., :1, 2]), one(P, lambda c: c[:, 23:25, 2].mean(1, keepdims=True))


def signing_span(H, P, raised_cm=14, pad=3):
    """(first, last) frame with a hand raised above the hips, padded. The T-pose that opens most files is not signing."""
    w = H[:, :, 0]; t_pose = (np.abs(w[:, :, 0] - P[:, 23:25, 0].mean(1)[:, None]) > 45).all(1)
    up = ((w[:, :, 1] - P[:, 23:25, 1].mean(1)[:, None]) > raised_cm).any(1) & ~t_pose; i = np.nonzero(up)[0]
    if not len(i): return None
    lo = max(int(i[0]) - pad, int(np.nonzero(t_pose[:i[0]])[0][-1]) + 1 if t_pose[:i[0]].any() else 0)
    return lo, min(len(w) - 1, int(i[-1]) + pad)


def usage(H, P, span):
    """How the hands are used, measured from the motion: hands 1 or 2, share of the sign each is raised, path length in cm."""
    a, b = span; w = H[a:b + 1, :, 0]; raised = ((w[:, :, 1] - P[a:b + 1, 23:25, 1].mean(1)[:, None]) > 14).mean(0); travel = np.linalg.norm(np.diff(w, axis=0), axis=-1).sum(0)
    return {"hands": int(1 + (raised.min() >= .4)), "raised": [round(float(x), 3) for x in raised], "travel_cm": [round(float(x), 1) for x in travel]}


def render(d, variant=0, portrait=False, fps=None):
    """(width, height, arrays, info) for the signing part of one motion. Raises ValueError for a file with no usable motion.

    A hand counts as seen while its wrist and at least 70 % of its points are inside the image, so lowered hands disappear as
    they do at a desk webcam.
    """
    if d["frames"] < 15: raise ValueError(f"only {d['frames']} frames")
    H, P = world(d, fps); span = signing_span(H, P)
    if span is None: raise ValueError("no hand is ever raised")
    use = usage(H, P, span); H, P = H[span[0]:span[1] + 1], P[span[0]:span[1] + 1]
    cam = camera(d["id"], variant, portrait); h, p = project(H, P, cam); T = len(h)
    inside = lambda a: ((a[..., :2] >= 0) & (a[..., :2] <= 1)).all(-1)
    seen = inside(h).mean(-1) >= .7; h = np.where(seen[..., None, None], h, np.nan)
    pose = np.concatenate([p, inside(p)[..., None] * .99], -1); pose[~np.isfinite(p[..., 0])] = np.nan
    lab = np.where(seen, [[0, 1]], -1).astype(np.int8); ts = np.array([round(i * 1000 / X.FPS) for i in range(T)], np.int64)
    hw = (H - H[:, :, 9:10]) / 100 * [1, -1, -1]; pw = (P - P[:, 23:25].mean(1, keepdims=True)) / 100 * [1, -1, -1]
    res = X.pack(h.astype(np.float32), hw.astype(np.float32), lab, np.where(seen, .99, 0).astype(np.float32), pose.astype(np.float32), pw.astype(np.float32), ts)
    res, info = X.finish(res, cam["width"], cam["height"]); info.update(usage=use, span=span, timebase=timebase(d)[1] if fps is None else str(fps), camera=variant)
    return cam["width"], cam["height"], res, info
