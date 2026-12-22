"""DEVELOPMENT signers: which signals separate right personal matches from wrong ones?
python signals.py PREFIX EXPLORE_OUT. Reports leave-one-signer-out quality of logistic calibrations."""
import base64, json, sys
import numpy as np
from sklearn.linear_model import LogisticRegression
import explore as X

rows, emb, D = X.rows, X.emb, X.D
meta = json.load(open("public/models/asl-v31/meta.json"))
P = np.frombuffer(base64.b64decode(meta["prototypes_b64"]), np.float32).reshape(-1, 384)
key = lambda s: "".join(c for c in s.upper() if c not in " -_'’")
cls = {key(c): i for i, c in enumerate(meta["classes"])}
G = emb @ P.T


def collect(k, kind="emb", shrink=0.0):
    out = []
    for i, labels, ex in X.cases(k):
        r = rows[i]
        if kind == "emb":
            proto = np.array([emb[e].sum(0) + (shrink * P[cls[key(l)]] if shrink and key(l) in cls else 0) for l, e in zip(labels, ex)])
            proto /= np.linalg.norm(proto, axis=1, keepdims=True) + 1e-9
            s = proto @ emb[i]
        else:
            s = -np.array([np.sort(D["shape2"][i, e])[:2].mean() for e in ex]); s[~np.isfinite(s)] = -9
        o = np.argsort(-s); best = labels[o[0]]
        g = G[i].copy()
        if key(best) in cls: g[cls[key(best)]] = -1
        e = ex[o[0]]
        C = emb[e] @ emb[e].T
        cons = (C.sum() - len(e)) / (len(e) * (len(e) - 1)) if len(e) > 1 else 0.75
        out.append(dict(signer=r["signer"], role=r["role"], ok=r["role"] == "test" and best == r["label"], s=s[o[0]], margin=s[o[0]] - s[o[1]],
                        bg=s[o[0]] - g.max(), bg5=s[o[0]] - np.sort(g)[-5:].mean(), lk=np.log(k), cons=cons, i=i, label=best, truth=r["label"]))
    return out


SETS = {"s": ["s"], "s+margin": ["s", "margin"], "s+bg": ["s", "bg"], "s+margin+bg": ["s", "margin", "bg"], "s+margin+bg+k": ["s", "margin", "bg", "lk"],
        "s+margin+bg+k+cons": ["s", "margin", "bg", "lk", "cons"], "s+margin+k": ["s", "margin", "lk"]}


def loso(data, cols):
    A = np.array([[d[c] for c in cols] for d in data]); y = np.array([d["ok"] for d in data]); g = np.array([d["signer"] for d in data])
    p = np.zeros(len(y))
    for s in set(g):
        m = LogisticRegression(C=100, max_iter=2000).fit(A[g != s], y[g != s]); p[g == s] = m.predict_proba(A[g == s])[:, 1]
    p = np.clip(p, 1e-6, 1 - 1e-6)
    ll = -(y * np.log(p) + (1 - y) * np.log(1 - p)).mean()
    test = np.array([d["role"] == "test" for d in data]); order = np.sort(p[~test])[::-1]
    # Coverage of test signs when 2 % / 5 % of unrelated clips are wrongly matched.
    cov = [100 * (y & (p > order[int(q * len(order))])).sum() / test.sum() for q in (.02, .05)]
    return ll, X.auc(p[y], p[~y]), cov


if __name__ == "__main__":
    for kind in ("emb", "dtw"):
        print(kind, "| features: log-loss, AUC, correct test signs % at 2 / 5 % false matches")
        data = [d for k in (1, 3, 5, 10) for d in collect(k, kind)]
        for name, cols in SETS.items():
            ll, a, c = loso(data, cols); print(f"   {name:20s} {ll:.3f} {a:.3f} {c[0]:5.1f} {c[1]:5.1f}")
    print("mixing the general class prototype into established personal prototypes (weight in examples)")
    for w in (0, .5, 1, 2):
        for k in (1, 3, 5):
            d = collect(k, "emb", w); ll, a, c = loso(d, SETS["s+margin+bg"])
            print(f"   w={w} k={k} top1 {100*np.mean([x['ok'] for x in d if x['role']=='test']):.1f} auc {a:.3f} cov {c[0]:.1f} {c[1]:.1f}")
