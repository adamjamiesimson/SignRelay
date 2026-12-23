"""Run the shipped V3.1 model on extracted landmarks, as evidence about data (is a conversion sane, does a label map fit).

The input contract is engine-v3/pipeline/points.py and train/v3model.py:prepare_clip. Read-only: nothing here changes the model.
"""
import json, os

import numpy as np

from . import REPO

POSE = [0, 2, 5, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16]; TMAX, PAD, POINTS = 48, 2, 86


def points(z, keep_dropped=False):
    """npz-like mapping -> [T,86,3], NaN = missing. Same as engine-v3 build_cache.gather. keep_dropped puts a second hand with the same label into the free slot, which V3.1 was not trained with."""
    w, h = float(z["width"]), float(z["height"]); L = max(w, h); hands = np.array(z["hands"], np.float32)
    if keep_dropped:
        d = np.asarray(z["hand_dropped"], np.float32)
        for t in np.nonzero(np.isfinite(d[:, 0, 0]))[0]:
            free = [s for s in (0, 1) if not np.isfinite(hands[t, s, 0, 0])]
            if free: hands[t, free[0]] = d[t]
    pose = np.array(z["pose"], np.float32)[:, POSE]; pose[pose[..., 3] < .5] = np.nan; pose[~np.isfinite(pose[..., 3])] = np.nan
    p = np.concatenate([hands.reshape(-1, 42, 3), pose[..., :3], np.full((len(hands), 31, 3), np.nan, np.float32)], 1)
    p[..., 0] *= w / L; p[..., 1] *= h / L; return p


def prepare(pts):
    seen = np.nonzero(np.isfinite(pts[:, :42, 0]).any(1))[0]
    if not len(seen): return None
    seg = pts[max(0, seen[0] - PAD):min(len(pts) - 1, seen[-1] + PAD) + 1]
    if len(seg) > TMAX: seg = seg[np.floor(np.arange(TMAX) * (len(seg) - 1) / (TMAX - 1) + .5).astype(int)]
    n = len(seg); ok = np.isfinite(seg).all(-1); x, v, f = np.zeros((TMAX, POINTS, 3), np.float32), np.zeros((TMAX, POINTS), np.float32), np.zeros(TMAX, np.float32)
    x[:n] = np.where(ok[..., None], np.nan_to_num(seg), 0); v[:n] = ok; f[:n] = 1; return x, v, f


class V31:
    def __init__(self):
        import onnxruntime as ort
        d = os.path.join(REPO, "public", "models", "asl-v31"); self.s = ort.InferenceSession(os.path.join(d, "model.onnx"), providers=["CPUExecutionProvider"])
        self.classes = json.load(open(os.path.join(d, "meta.json")))["classes"]; self.index = {c: i for i, c in enumerate(self.classes)}

    def probs(self, items, bs=64):
        out = []
        for i in range(0, len(items), bs):
            x, v, f = (np.stack(a) for a in zip(*items[i:i + bs])); L = self.s.run(None, {"x": x, "valid": v, "fmask": f})[0]
            e = np.exp(L - L.max(1, keepdims=True)); out.append(e / e.sum(1, keepdims=True))
        return np.concatenate(out)
