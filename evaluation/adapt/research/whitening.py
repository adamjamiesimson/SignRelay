"""How small can the whitening transform be, and how much data does it need? (Priorities 1 and 2)   python whitening.py PREFIX

The transform divides out the directions in which one person's repeats of one sign vary. With strength `h` it keeps `rank`
directions exactly and treats the rest alike, so it can be stored as `rank` vectors. Always fitted without the scored signer."""
import collections, sys
import numpy as np
from data import Cohort, auc, unit
from representations import within_class

C = Cohort(sys.argv[1]); E = C.emb


def low_rank(W, h, rank):
    """(vectors, gains): x -> x - V (gains * (V'x)), the shipped form. Scale is irrelevant because results are normalised."""
    w, V = np.linalg.eigh((1 - h) * W + h * np.trace(W) / len(W) * np.eye(len(W)))
    w, V = w[::-1], V[:, ::-1]; floor = np.exp(np.log(w[rank:]).mean()) if rank < len(w) else w[-1]
    return V[:, :rank], 1 - np.sqrt(floor / w[:rank])


def apply(X, t): V, g = t; return unit(X - (X @ V * g) @ V.T)


def evaluate(transform, k=3, size=20, repeats=2):
    rows = []
    for s in C.signers:
        X = E if transform is None else apply(E, transform(s)); v = []
        for signer, labels, ex, queries in EPISODES[k]:
            if signer != s: continue
            q = [i for i, _ in queries]; S = X[q] @ unit(np.array([X[e].mean(0) for e in ex])).T; b = S.argmax(1)
            v += [(g, g == "taught" and C.label[i] == labels[j], S[r, j]) for r, ((i, g), j) in enumerate(zip(queries, b))]
        g = np.array([a for a, _, _ in v]); ok = np.array([a for _, a, _ in v]); x = np.array([a for _, _, a in v]); t, u = g == "taught", g == "unknown"
        n = np.sort(x[u])[::-1]; few = u.sum() < 40
        rows.append([100 * ok[t].mean(), np.nan if few else auc(x[ok], x[u]), *[np.nan if few else 100 * (ok & (x > n[int(p * len(n))]))[t].mean() for p in (.02, .05)]])
    return np.nanmean(rows, 0)


if __name__ == "__main__":
    EPISODES = {k: list(C.episodes(20, k, 2)) for k in (1, 3)}
    print(len(C.rows), "clips;  first right | AUC vs unknown | right when 2 % / 5 % of unknown clips match")
    W = {s: within_class([o for o in C.signers if o != s]) for s in C.signers}
    show = lambda name, f: print(f"{name:34s}" + "   ".join(f"k={k}: {m[0]:5.1f} {m[1]:.3f} {m[2]:5.1f} {m[3]:5.1f}" for k in (1, 3) for m in [evaluate(f, k)]), flush=True)
    show("none", None)
    for h in (.02, .05, .1, .3): show(f"full, strength {h}", lambda s, h=h: low_rank(W[s], h, 384))
    for r in (8, 16, 32, 64, 128): show(f"rank {r}, strength 0.05", lambda s, r=r: low_rank(W[s], .05, r))
    rng = np.random.default_rng(0)
    for n in (1, 2, 4):
        some = {s: within_class(list(rng.permutation([o for o in C.signers if o != s])[:n])) for s in C.signers}
        show(f"rank 64, fitted on {n} signers", lambda s: low_rank(some[s], .05, 64))
