"""DEVELOPMENT signers: does any optional per-user calibration help? python ablate.py PREFIX EXPLORE_OUT"""
import warnings; warnings.filterwarnings("ignore")
import numpy as np
import explore as X
import signals as S

rows, emb, P = X.rows, X.emb, S.P
known = lambda r: S.key(r["label"]) in S.cls
unit = lambda a: a / (np.linalg.norm(a, axis=-1, keepdims=True) + 1e-9)

print("1. A calibration session: learn the signer's average offset from the general prototypes of words")
print("   they demonstrate, then apply it to OTHER general words. Top-1 % by nearest general prototype.")
for shots in (1, 3):
    line = []
    for lam in (0, .25, .5, 1):
        hit = []
        for s in X.signers:
            cal = [i for i, r in enumerate(rows) if r["signer"] == s and r["role"] == "enrol" and r["order"] < shots and known(r)]
            delta = np.mean([emb[i] - P[S.cls[S.key(rows[i]["label"])]] for i in cal], 0)
            q = [i for i, r in enumerate(rows) if r["signer"] == s and r["role"] == "untaught"]
            top = (unit(emb[q] - lam * delta) @ P.T).argmax(1)
            hit.append(np.mean([t == S.cls.get(S.key(rows[i]["label"]), -1) for t, i in zip(top, q)]))
        line.append(f"{lam}: {100*np.mean(hit):.1f}")
    print(f"   {shots} recording(s) of ~14 words, offset strength -> ", "  ".join(line))

print("2. Landmark evidence added to the embedding match (logistic, leave one signer out)")
data = []
for k in (1, 3, 5, 10):
    ex_of = {(i, tuple(map(tuple, ex))): (labels, ex) for i, labels, ex in X.cases(k)}
    base = S.collect(k)
    for d, (i, labels, ex) in zip(base, X.cases(k)):
        assert d["i"] == i
        dist = np.array([np.sort(X.D["shape2"][i, e])[:2].mean() for e in ex]); j = labels.index(d["label"]); d["dtw"] = min(dist[j], 3)
        d["dlead"] = min(np.delete(dist, j).min(), 3) - d["dtw"]; data.append(d)
for name, cols in {"without": ["s", "margin", "bg"], "with distance": ["s", "margin", "bg", "dtw"], "with distance and lead": ["s", "margin", "bg", "dtw", "dlead"]}.items():
    ll, a, c = S.loso(data, cols); print(f"   {name:24s} log-loss {ll:.3f} AUC {a:.3f} right at 2/5 % false: {c[0]:.1f} {c[1]:.1f}")

print("3. Position and size normalisation by the shoulders, landmark matcher, closed-set top-1 %")
for k in (1, 3, 5):
    acc = {n: [] for n in ("shape2", "nobody") if n in X.D}
    for i, labels, ex in X.cases(k):
        if rows[i]["role"] == "test":
            for n in acc: acc[n].append(labels[int(np.argmin([X.D[n][i, e].min() for e in ex]))] == rows[i]["label"])
    print(f"   k={k}", {n: round(100 * np.mean(v), 1) for n, v in acc.items()})
