"""DEVELOPMENT: which confidence features hold for small personal vocabularies? Trains and tests on
random vocabularies of 1, 3, 8 and 20 signs, one signer left out. python vocab_size.py PREFIX EXPLORE_OUT"""
import warnings; warnings.filterwarnings("ignore")
import numpy as np
import explore as X
import signals as S

rng = np.random.default_rng(3)
rows, emb = X.rows, X.emb


def collect(size, ks=(1, 3, 5, 10), kind="emb", repeats=2):
    out = []
    for k in ks:
        for s in X.signers:
            idx = [i for i, r in enumerate(rows) if r["signer"] == s]
            labels = sorted({rows[i]["label"] for i in idx if rows[i]["role"] == "enrol"})
            for d in X.draws(k):
                for _ in range(repeats if size < 20 else 1):
                    use = list(rng.choice(labels, min(size, len(labels)), replace=False))
                    ex = [[i for i in idx if rows[i]["role"] == "enrol" and rows[i]["label"] == l and rows[i]["order"] in d] for l in use]
                    proto = np.array([emb[e].mean(0) for e in ex]); proto /= np.linalg.norm(proto, axis=1, keepdims=True)
                    for i in idx:
                        r = rows[i]
                        if r["role"] == "enrol": continue
                        if kind == "emb": v = proto @ emb[i]
                        else: v = -np.array([np.sort(X.D["shape2"][i, e])[:2].mean() for e in ex]); v[~np.isfinite(v)] = -9
                        b = int(np.argmax(v)); others = np.delete(v, b)
                        g = S.G[i].copy(); own = S.cls.get(S.key(use[b])); g[own if own is not None else 0] = -1 if own is not None else g[0]
                        next_ = others.max() if len(others) else (-1 if kind == "emb" else -1.0)
                        # Taught signs that are not in this small vocabulary count as unrelated clips.
                        out.append(dict(signer=s, role=r["role"] if r["label"] in use or r["role"] != "test" else "untaught", k=k, size=size, ok=use[b] == r["label"],
                                        s=v[b], bg=v[b] - g.max(), margin=v[b] - next_, lead=v[b] - max(g.max(), next_), lk=np.log(k)))
    return out


if __name__ == "__main__":
    data = [d for n in (1, 3, 8, 20) for d in collect(n)]
    y = np.array([d["ok"] for d in data]); g = np.array([d["signer"] for d in data]); size = np.array([d["size"] for d in data])
    # Half right, half wrong within each vocabulary size, so sizes are comparable.
    w = np.zeros(len(y))
    for n in set(size):
        for v in (True, False): m = (size == n) & (y == v); w[m] = 1 / m.sum()
    for name, cols in {"s": ["s"], "s+bg": ["s", "bg"], "s+margin+bg": ["s", "margin", "bg"], "s+lead": ["s", "lead"], "s+lead+k": ["s", "lead", "lk"]}.items():
        A = np.array([[d[c] for c in cols] for d in data]); p = np.zeros(len(y))
        for s in set(g): p[g == s] = S.LogisticRegression(C=100, max_iter=3000).fit(A[g != s], y[g != s], sample_weight=w[g != s] * len(w)).predict_proba(A[g == s])[:, 1]
        parts = []
        for n in (1, 3, 8, 20):
            m = size == n; ll = -(w[m] * np.log(np.where(y[m], p[m], 1 - p[m]).clip(1e-6))).sum() / w[m].sum()
            parts.append(f"{n:2d} signs: loss {ll:.3f} AUC {X.auc(p[m & y], p[m & ~y]):.3f}")
        print(f"{name:12s}", " | ".join(parts))
