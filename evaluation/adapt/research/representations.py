"""Which way of representing a sign separates it best from everything else? (Priorities 1 and 2)
python representations.py PREFIX
Per method: right sign ranked first; AUC of right matches against unrelated clips; and the share of taught tests that
are matched correctly when 2 % / 5 % of clips of signs NEITHER side knows are matched. Learned transforms leave the scored signer out."""
import collections, sys
import numpy as np
from data import Cohort, PROTO, auc, unit

C = Cohort(sys.argv[1]); E = C.emb


def within_class(signers, center="class"):
    """Within-class scatter of one signer's recordings of one sign."""
    D = []
    for s in signers:
        by = collections.defaultdict(list)
        for i in C.of[s]: by[C.label[i]].append(i)
        for v in by.values():
            if len(v) > 1: D.append(E[v] - E[v].mean(0))
    D = np.concatenate(D); return D.T @ D / len(D)


def wccn(signers, shrink, rank=None):
    W = within_class(signers); W = (1 - shrink) * W + shrink * np.trace(W) / len(W) * np.eye(len(W))
    w, V = np.linalg.eigh(W); return (V * w ** -0.5) @ V.T


def score(name, q, ex, T=None):
    """Scores [queries, signs] for one representation."""
    X = E if T is None else unit(E @ T); Q = X[q]
    if name == "average": return Q @ unit(np.array([X[e].mean(0) for e in ex])).T
    if name == "nearest example": return np.stack([(Q @ X[e].T).max(1) for e in ex], 1)
    if name == "two nearest": return np.stack([np.sort(Q @ X[e].T, 1)[:, -2:].mean(1) for e in ex], 1)
    if name == "medoid": return Q @ np.array([X[e][np.argmax((X[e] @ X[e].T).sum(1))] for e in ex]).T
    if name == "outlier-weighted average":
        P = []
        for e in ex:
            S = X[e] @ X[e].T; w = np.ones(len(e))
            if len(e) > 2: a = (S.sum(1) - 1) / (len(e) - 1); w = np.exp(8 * (a - a.max()))
            P.append((w[:, None] * X[e]).sum(0))
        return Q @ unit(np.array(P)).T
    if name == "average + nearest": return .5 * score("average", q, ex, T) + .5 * score("nearest example", q, ex, T)
    if name == "two prototypes":
        out = []
        for e in ex:
            if len(e) < 4: out.append(Q @ unit(X[e].mean(0))); continue
            S = X[e] @ X[e].T; a, b = np.unravel_index(np.argmin(S), S.shape); g = S[a] >= S[b]
            out.append((Q @ unit(np.array([X[e][g].mean(0), X[e][~g].mean(0)])).T).max(1))
        return np.stack(out, 1)
    raise ValueError(name)


METHODS = ["average", "nearest example", "two nearest", "medoid", "outlier-weighted average", "average + nearest", "two prototypes"]
if __name__ == "__main__":
    white = {s: {f"whitened {h}": wccn([o for o in C.signers if o != s], h) for h in (.1, .3, .6)} for s in C.signers}
    print(len(C.rows), "clips", C.no_embedding, "without an embedding", C.signers)
    for k in (1, 3, 5):
        R = collections.defaultdict(lambda: collections.defaultdict(list))
        for signer, labels, ex, queries in C.episodes(20, k, 4):
            q = np.array([i for i, _ in queries]); group = np.array([g for _, g in queries]); truth = np.array([labels.index(C.label[i]) if g == "taught" else -1 for i, g in queries])
            jobs = [(m, None) for m in METHODS] + [(f"average, {n}", T) for n, T in white[signer].items()]
            for name, T in jobs:
                S = score(name.split(",")[0], q, ex, T); o = np.sort(S, 1); best = S.argmax(1); r = R[name]
                for tag, v in {"similarity": o[:, -1]}.items():
                    for i in range(len(q)): r[signer].append((group[i], best[i] == truth[i], v[i]))
        print(f"k={k}   {'method':28s} top-1   AUC    right at 2 % / 5 % unknown matched (mean over signers)")
        for name, per in R.items():
            rows = []
            for s, v in per.items():
                g = np.array([a for a, _, _ in v]); ok = np.array([a for _, a, _ in v]); x = np.array([a for _, _, a in v]); t = g == "taught"; u = g == "unknown"
                n = np.sort(x[u])[::-1]; at = [100 * (ok & (x > n[int(p * len(n))]))[t].mean() if len(n) > 20 else np.nan for p in (.02, .05)]
                rows.append([100 * ok[t].mean(), auc(x[t & ok], x[~t]), *at])
            m = np.nanmean(rows, 0); print(f"      {name:28s} {m[0]:5.1f}  {m[1]:.3f}  {m[2]:5.1f} {m[3]:5.1f}")
