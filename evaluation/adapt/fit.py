"""Fit every constant in lib/adapt/calibration.ts on DEVELOPMENT signers.
python fit.py PREFIX EXPLORE_OUT   (run from the repository root)

Calibrations are weighted so each signer and each kind of clip counts equally: half taught
signs, a quarter other known words, a quarter words no model knows. Real use will differ.
"""
import json, sys, warnings
import numpy as np
warnings.filterwarnings("ignore")
from sklearn.linear_model import LogisticRegression
import explore as X
import signals as S
from vocab_size import collect

rows = X.rows
MIX = {"test": 0.5, "untaught": 0.25, "unknown": 0.25}
logit = lambda p: np.log(np.clip(p, 1e-4, 1 - 1e-4) / (1 - np.clip(p, 1e-4, 1 - 1e-4)))


def weights(data):
    tally = {}
    for d in data: key = d["signer"], d["role"], d["k"], d["size"]; tally[key] = tally.get(key, 0) + 1
    w = np.array([MIX[d["role"]] / tally[d["signer"], d["role"], d["k"], d["size"]] for d in data]); return w * len(w) / w.sum()


def fit(A, y, w): return LogisticRegression(C=100, max_iter=5000).fit(A, y, sample_weight=w)


def report(name, A, y, w, g):
    p = np.zeros(len(y))
    for s in sorted(set(g)): p[g == s] = fit(A[g != s], y[g != s], w[g != s]).predict_proba(A[g == s])[:, 1]
    bins = np.clip((p * 5).astype(int), 0, 4)
    print(name, f"leave-one-signer-out: AUC {X.auc(p[y], p[~y]):.3f}  Brier {np.average((p-y)**2, weights=w):.3f}")
    print("   predicted -> observed:", "  ".join(f"{np.average(p[bins==b], weights=w[bins==b]):.2f}->{np.average(y[bins==b], weights=w[bins==b]):.2f} (n={np.sum(bins==b)})" for b in range(5) if (bins == b).any()))
    m = fit(A, y, w)
    return {"bias": round(float(m.intercept_[0]), 4), "weights": [round(float(v), 4) for v in m.coef_[0]]}


# Personal vocabularies of 3, 8 and 20 signs: confidence must hold from the first few signs.
gather = lambda kind: [d for size in (3, 8, 20) for d in collect(size, kind=kind)]


def unpack(data, cols):
    return (np.array([[d[c] for c in cols] for d in data]), np.array([d["ok"] for d in data]), weights(data), np.array([d["signer"] for d in data]))


out = {}
out["personalEmbedding"] = report("personal embedding", *unpack(gather("emb"), ["s", "lead"]))
out["personalLandmarks"] = report("personal landmarks", *unpack(gather("dtw"), ["s", "margin"]))
gen = []
for r in rows:
    if r["role"] == "enrol" or not r["general"]: continue
    g = r["general"]; top = g["top"][0]
    gen.append(dict(signer=r["signer"], role=r["role"], k=0, size=0, ok=S.key(top["label"]) == S.key(r["label"]), a=logit(top["p"]), b=g["pUnknown"], c=g["proto"]))
out["general"] = report("general V3.1", *unpack(gen, ["a", "b", "c"]))

# Distances between different recordings, for the checks made while teaching.
idx = [i for i, r in enumerate(rows) if r["role"] == "enrol"]
same, low = [], []
for s in X.signers:
    by = {}
    for i in idx:
        if rows[i]["signer"] == s: by.setdefault(rows[i]["label"], []).append(i)
    for l, e in by.items():
        for a in range(len(e)):
            rest = e[:a]
            same += [X.D["shape2"][e[a], j] for j in rest]
            if rest:
                p = X.emb[rest].mean(0); p /= np.linalg.norm(p); low.append(p @ X.emb[e[a]])
same = np.array(same); low = np.array(low)
print(f"closest pair of different recordings of one sign: {np.sort(same)[:3].round(3)}; 95th percentile {np.quantile(same, .95):.2f}")
print("similarity to earlier examples, percentiles 1/2/5/10:", np.quantile(low, [.01, .02, .05, .1]).round(3))
print(json.dumps(out))
