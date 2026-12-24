"""Landmark streams for engine-v3/bench/run-worker.mjs from a V4 store.   python streams.py --cache C --split S --out PREFIX

One stream per signer: every clip as recorded, then 1 s with the hands out of view, at the app's measured camera rhythm (10 % of the
15 Hz frames lost, up to 8 ms jitter). 2M-Flores videos are real continuous signing: one stream each, unchanged.
PREFIX.bin [n,86,3] float32, PREFIX.second (see clip4.gather), PREFIX.json (timestamps and truth)."""
import argparse, collections, hashlib, json, os, sys
import numpy as np
HERE = os.path.dirname(os.path.abspath(__file__)); sys.path[:0] = [f"{HERE}/../train", f"{HERE}/../../engine-v3/bench"]
from make_streams import STEP, rest  # noqa: E402
from data import vocabulary  # noqa: E402
from evaluate4 import truth  # noqa: E402

ap = argparse.ArgumentParser()
for k in ("cache", "split", "out"): ap.add_argument(f"--{k}", required=True)
ap.add_argument("--limit", type=int, default=0); ap.add_argument("--loss", type=float, default=0., help="share of signs in which tracking loses both hands for 250 ms"); a = ap.parse_args()
z = np.load(f"{a.cache}/{a.split}.npz"); o, raw, dr = z["offsets"], z["raw"], z["dropped"]; meta = json.load(open(f"{a.cache}/{a.split}.json")); y = truth(a.split, meta); classes = vocabulary()[0]
flores = a.split.startswith("flores"); motion = a.split.startswith(("fs", "ne")); rng = np.random.default_rng(20261223); by = collections.defaultdict(list); I = sorted(range(len(meta)), key=lambda i: hashlib.sha256(("v4-stream|" + meta[i]["key"]).encode()).hexdigest())
for i in I[:a.limit or None]: by[meta[i]["key"] if flores else meta[i]["signer"]].append(i)
streams, X, S, pos = [], [], [], 0
for signer in sorted(by):
    F, D, T, n = [], [], [], 0
    for i in by[signer]:
        p = np.full((o[i + 1] - o[i], 86, 3), np.nan, np.float32); p[:, :55] = raw[o[i]:o[i + 1]]; h = np.nonzero(np.isfinite(p[:, [0, 21], 0]).any(1))[0]; s, e = (h[0], h[-1]) if len(h) else (0, len(p) - 1)
        if a.loss and len(h) > 8 and rng.random() < a.loss: q = int(rng.integers(h[0] + 2, h[-1] - 4)); p[q:q + 4, :42] = np.nan
        T.append({"key": meta[i]["key"], "label": classes[y[i]] if y[i] >= 0 else None, "role": "motion" if motion or flores else "known" if y[i] >= 0 else "unknown", "hands": int(len(h)), "aspect": round(meta[i]["width"] / max(meta[i]["width"], meta[i]["height"]), 4), "start": (n + int(s)) * STEP, "end": (n + int(e)) * STEP, "clip": [n * STEP, (n + len(p)) * STEP]})
        F += [p, rest(p[-1], 15)]; D += [dr[o[i]:o[i + 1]], np.zeros(15, np.int8)]; n += len(p) + 15
    F, D = np.concatenate(F), np.concatenate(D); k = rng.random(len(F)) >= .1; k[0] = True; t = np.arange(len(F))[k] * STEP + rng.uniform(-8, 8, k.sum()); F, D = F[k], D[k]
    X.append(F); S.append(D); streams.append({"signer": signer, "offset": pos, "n": len(F), "t": [round(float(v), 1) for v in t], "truth": T}); pos += len(F)
np.concatenate(X).astype("<f4").tofile(a.out + ".bin"); np.concatenate(S).astype(np.uint8).tofile(a.out + ".second"); json.dump({"kind": "flores" if flores else "isolated", "split": a.split, "streams": streams}, open(a.out + ".json", "w"))
print(a.split, len(streams), "streams", sum(len(s["truth"]) for s in streams), "items", round(pos / 13.5 / 60, 1), "min")
