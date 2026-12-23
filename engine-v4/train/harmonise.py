"""Decide how each ASL Citizen gloss may be used in training. Output: a local JSON file (gloss names are licensed data, so it is not committed).

  python harmonise.py CACHE OUT.json      (CACHE holds aslc_train built by build.py)

class    the gloss and a SignRelay class share a name, and either the name has one variant or V3.1 recognises this variant as the class
aux      same name but another ASL variant, or another name for a sign V3.1 already knows (FATHER / DAD). Teaching it as the class or
         as "unknown" could be wrong, so it only trains the auxiliary gloss head
unknown  a different sign: trains the auxiliary head and the UNKNOWN output
V3.1 is only used as a judge of form here, on training signers.
"""
import collections, json, os, re, sys
import numpy as np, onnxruntime as ort
HERE = os.path.dirname(os.path.abspath(__file__)); sys.path[:0] = [HERE, f"{HERE}/../../engine-v3/pipeline"]
from data import C, vocabulary  # noqa: E402
from hands import solo  # noqa: E402
norm = lambda s: re.sub("[^A-Z]", "", s.upper())


def v31(cache, split, d=f"{HERE}/../../public/models/asl-v31", mode="s2", int8=True):
    """V3.1 logits and embeddings on a V4 store. mode s2: signing hand only (Sprint 2); prod: both slots as MediaPipe labels them (main)."""
    sys.path.insert(0, f"{HERE}/../../engine-v3/train"); from v3model import prepare_clip
    z = np.load(f"{cache}/{split}.npz"); o, p, dr = z["offsets"], z["raw"], z["dropped"]; n = len(o) - 1; so = ort.SessionOptions(); so.intra_op_num_threads = 2
    s = ort.InferenceSession(f"{d}/{'model-int8' if int8 else 'model'}.onnx", so, providers=["CPUExecutionProvider"]); X, ok = [], np.zeros(n, bool)
    for i in range(n):
        c = np.full((o[i + 1] - o[i], 86, 3), np.nan, np.float32); c[:, :55] = p[o[i]:o[i + 1]]
        for t in np.nonzero(dr[o[i]:o[i + 1]])[0]:  # V3 never sees the second hand with the same label; it sat in the free slot
            hs = [k for k in (0, 1) if np.isfinite(c[t, k * 21, 0])]
            if len(hs) == 2: c[t, 21:42] = np.nan
        q = prepare_clip(solo(c) if mode == "s2" else c)
        if q is not None: ok[i] = True; X.append(q)
    L, E = np.full((n, C + 1), np.nan, np.float32), np.full((n, 384), np.nan, np.float32); idx = np.nonzero(ok)[0]
    for i in range(0, len(X), 32):
        l, e = s.run(None, {k: np.stack([x[j] for x in X[i:i + 32]]) for j, k in enumerate(("x", "valid", "fmask"))}); L[idx[i:i + 32]] = l; E[idx[i:i + 32]] = e
    return L, E, ok


def main(cache, out):
    classes, _ = vocabulary(); names = {norm(c): i for i, c in enumerate(classes)}; meta = json.load(open(f"{cache}/aslc_train.json")); L, _, ok = v31(cache, "aslc_train"); by = collections.defaultdict(list)
    for i, m in enumerate(meta):
        if ok[i]: by[m["aslc_gloss"]].append(i)
    glosses = sorted({m["aslc_gloss"] for m in meta}); var = collections.Counter(norm(re.sub(r"\d+$", "", g)) for g in set(sum(json.load(open(os.environ["ASLC_GLOSSES"])), [])) or glosses) if os.environ.get("ASLC_GLOSSES") else collections.Counter(norm(re.sub(r"\d+$", "", g)) for g in glosses)
    R = {}
    for g in glosses:
        I = by.get(g, []); b = norm(re.sub(r"\d+$", "", g)); k = names.get(b); T = np.argsort(-L[I, :C], 1)[:, :5] if I else np.zeros((0, 5), int)
        if k is not None:
            t1 = float((T[:, 0] == k).mean()) if len(T) else 0.; t5 = float((T == k).any(1).mean()) if len(T) else 0.
            use = "class" if var[b] == 1 or t1 >= .35 or t5 >= .6 else "aux"; R[g] = {"use": use, "class": k if use == "class" else None, "n": len(I), "v31_top1": round(t1, 3), "v31_top5": round(t5, 3), "variants": var[b]}
        else:
            c, n = collections.Counter(T[:, 0].tolist()).most_common(1)[0] if len(T) else (-1, 0); share = n / max(1, len(T)); same = share >= .5 and len(T) >= 4
            R[g] = {"use": "aux" if same else "unknown", "class": None, "n": len(I), "looks_like": classes[c] if same else None, "share": round(share, 3)}
    json.dump(R, open(out, "w"), indent=0); print(collections.Counter(r["use"] for r in R.values()), collections.Counter({u: sum(r["n"] for r in R.values() if r["use"] == u) for u in ("class", "aux", "unknown")}), "classes covered", len({r["class"] for r in R.values() if r["class"] is not None}))


if __name__ == "__main__": main(*sys.argv[1:])
