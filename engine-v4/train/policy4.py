"""Fit the operating point on development data (PROTOCOL.md): most (correct - wrong), accepting no more unknown signs than Sprint 2
does on PopSign and on ASL Citizen separately, nor more fingerspelling and ordinary-motion clips.

  python policy4.py --cache C --model DIR --out policy.json
"""
import argparse, itertools, json, os, sys
import numpy as np
HERE = os.path.dirname(os.path.abspath(__file__)); sys.path[:0] = [HERE]
from data import C  # noqa: E402
from evaluate4 import accept, soft, system, truth  # noqa: E402
ap = argparse.ArgumentParser()
for k in ("cache", "model", "out"): ap.add_argument(f"--{k}", required=True)
a = ap.parse_args(); D = {}
for sp in ("val", "aslc_dev4", "fs_cal", "ne_cal"):
    if not os.path.exists(f"{a.cache}/{sp}.npz"): continue
    m = json.load(open(f"{a.cache}/{sp}.json")); h = np.array([r["hand_frames"] for r in m]); y = truth(sp, m) if sp in ("val", "aslc_dev4") else np.full(len(m), -1); L, Z, ok, P, pol = system("v31:s2", a.cache, sp); s2 = accept(L, Z, P, pol, h)[0] & ok; b2 = L[:, :C].argmax(1)
    L, Z, ok, P, _ = system("onnx:" + a.model, a.cache, sp); D[sp] = dict(L=L, Z=Z, ok=ok & (h >= 3), P=P, y=y, cap=int(s2[y < 0].sum()), s2=(float((s2 & (b2 == y))[y >= 0].mean()), float((s2 & (b2 != y))[y >= 0].mean())) if (y >= 0).any() else None)
nll = lambda T: np.mean([-np.log(soft(d["L"], T)[np.arange(len(d["y"])), np.maximum(d["y"], 0)][(d["y"] >= 0) & d["ok"]] + 1e-9).mean() for d in D.values() if d["s2"]]); T = min(np.arange(.4, 1.6, .05), key=nll); best = None
for d in D.values(): q = soft(d["L"], T); d["b"] = q[:, :C].argmax(1); d["p"] = q[:, :C].max(1); d["u"] = q[:, C]; d["cos"] = (d["Z"] * d["P"][d["b"]]).sum(1)
for u, p, c in itertools.product((.02, .05, .1, .15, .2, .3, .5), np.concatenate([np.arange(.2, .9, .05), np.arange(.9, 1, .01)]), (0, *np.arange(.3, .95, .025))):
    v, ok = 0, True; R = {}
    for n, d in D.items():
        A = d["ok"] & (d["u"] < u) & (d["p"] >= p) & (d["cos"] >= c); K = d["y"] >= 0; k = int(A[~K].sum()); ok &= k <= d["cap"]
        if not ok: break
        R[n] = {"unknown_accepted": k, "cap": d["cap"], "of": int((~K).sum())}
        if K.any(): hit = d["b"] == d["y"]; R[n].update(correct=float((A & hit)[K].mean()), wrong=float((A & ~hit)[K].mean()), s2=d["s2"]); v += R[n]["correct"] - R[n]["wrong"]
    if ok and (best is None or v > best[0]): best = (v, u, p, c, R)
_, u, p, c, R = best; json.dump({"temperature": round(float(T), 3), "max_unknown": u, "min_top1": round(float(p), 4), "min_margin": None, "min_proto": round(float(c), 4), "min_hand_frames": 3, "fit": R}, open(a.out, "w"), indent=1); print(open(a.out).read())
