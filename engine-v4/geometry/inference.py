"""Depth ablation without retraining: what V3.1 and V4 answer when only the z they are given changes.

  python inference.py CACHE SPLIT MODEL_DIR|v31 OUT.json
Clips are cached with z as delivered (image widths). r = width / longer side of the recording; T = r of the training phones.
"""
import json, os, sys
import numpy as np, onnxruntime as ort
HERE = os.path.dirname(os.path.abspath(__file__)); sys.path[:0] = [f"{HERE}/../train"]
from data import C, eval_batch  # noqa: E402
from evaluate4 import soft, truth  # noqa: E402
cache, split, model, out = sys.argv[1:5]
meta = json.load(open(f"{cache}/{split}.json")); X, V, M, ok = eval_batch(cache, split); y = truth(split, meta); K = y >= 0; w, h = (np.array([m[k] for m in meta], float) for k in ("width", "height")); r = w / np.maximum(w, h); sg = np.array([m["signer"] for m in meta])
o = ort.SessionOptions(); o.intra_op_num_threads = 2; s = ort.InferenceSession(f"{model}/model.onnx", o, providers=["CPUExecutionProvider"]); wide = [i for i in s.get_inputs() if i.name == "x"][0].shape[2]; two = np.isin(y, json.load(open(f"{os.environ.get('SIGNRELAY_DATA', '/home/user/data')}/v4/two_handed.json"))["classes"])


def run(X):
    L = np.full((len(ok), C + 1), -30., np.float32); idx = np.nonzero(ok)[0]
    for i in range(0, len(idx), 32):
        j = idx[i:i + 32]; x, v = X[j], V[j]
        if wide != 55: x, v = np.concatenate([x, np.zeros((*x.shape[:2], wide - 55, 3), np.float32)], 2), np.concatenate([v, np.zeros((*v.shape[:2], wide - 55), np.float32)], 2)
        L[j] = s.run(["logits"], {"x": x, "valid": v, "fmask": M[j]})[0]
    return L


palm = np.linalg.norm(X[:, :, [0, 21], :2] - X[:, :, [9, 30], :2], axis=-1); seen = V[:, :, [0, 21]] * V[:, :, [9, 30]]; rng = lambda: None
spread = X[:, :, :42, 2].reshape(len(X), 48, 2, 21).max(-1) - X[:, :, :42, 2].reshape(len(X), 48, 2, 21).min(-1); ratio = np.array([np.median((spread[i] / np.maximum(palm[i], 1e-3))[seen[i] > 0]) if (seen[i] > 0).any() else np.nan for i in range(len(X))]); T = .75
variants = {"as delivered": np.ones(len(X)), "corrected (z x width / longer side)": r, "corrected, then x 1/0.75 (depth as on a 3:4 training phone)": r / T, "x 1/0.5625 (9:16 phone)": r / .5625, "depth per palm set to the training median": np.nan_to_num(MED / ratio, nan=1.) if (MED := float(os.environ.get("MED", .9))) else None, "z = 0": np.zeros(len(X)), "sign flipped (control)": -np.ones(len(X))}
res = {"split": split, "aspect": {str(round(a, 3)): int((r.round(3) == round(a, 3)).sum()) for a in np.unique(r.round(3))}, "median depth per palm": round(float(np.nanmedian(ratio)), 3), "variants": {}}; base = None; S = sorted(set(sg[K])); g = np.random.default_rng(0).integers(0, len(S), (2000, len(S)))
for n, f in variants.items():
    Z = X.copy(); Z[..., 2] *= f[:, None, None]; L = run(Z); hit = (L[:, :C].argmax(1) == y) & ok; q = soft(L); p = np.where(ok, q[:, :C].max(1) * (1 - q[:, C]), 0); at = (hit & (p > np.quantile(p[~K], .95)))[K].mean() if (~K).sum() > 20 else np.nan
    base = hit if base is None else base; d = np.array([[(hit[K & (sg == a)].astype(float) - base[K & (sg == a)]).sum(), (K & (sg == a)).sum()] for a in S]); b = d[g].sum(1); b = 100 * b[:, 0] / b[:, 1]
    res["variants"][n] = {"top1": 100 * hit[K].mean(), "difference": [100 * d[:, 0].sum() / d[:, 1].sum(), *np.quantile(b, [.025, .975])], "correct_at_5pct_unknown": 100 * at, "two_handed_top1": 100 * hit[K & two].mean()}; res["variants"][n] = {k: np.round(v, 1).tolist() for k, v in res["variants"][n].items()}; print(split, os.path.basename(model.rstrip("/")), n, res["variants"][n], flush=True)
print(res["aspect"], res["median depth per palm"]); json.dump(res, open(out, "w"), indent=1)
