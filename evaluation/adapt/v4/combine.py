"""The two ideas that helped, together, with safeguards.   python combine.py"""
from personal import *


def space(s, X3, lam=300, r=32):
    f = id(fold[s]); n, k = X3.shape[:2]
    if k < 2 or not lam: return W0[f]
    d = (X3 - X3.mean(1, keepdims=True)).reshape(-1, 384) * np.sqrt(k / (k - 1)); m = n * (k - 1); w = m / (m + lam); return low_rank((1 - w) * SC[f] + w * d.T @ d / len(d), .05, r)


def score(s, names, ex, q, blend=1., gate=None, lam=0, only=None):
    T = space(s, D.E[ex], lam); n, k = ex.shape; own = np.array([CLASS.get(l, -1) for l in names]); X, Y, H = unit(D.E[ex] @ T), unit(D.E[q] @ T), unit(PROTO @ T); P = X.mean(1); c = (unit(P) * H[own]).sum(1); a = np.where(own >= 0, blend / k, 0)
    if gate: a = a * np.clip((c - gate[0]) / (gate[1] - gate[0]), 0, 1)
    return Y @ unit(P + a[:, None] * H[own]).T, c, own


if __name__ == "__main__":
    DR = {c: [(s, *x) for s in D.signers for x in D.draws(s, *c)] for c in ((25, 3, 3), (100, 3, 2), (250, 3, 2), (100, 1, 2), (250, 1, 2), (25, 5, 4))}
    # Does it hurt when the person's sign differs from the general word? First right for taught signs, by how close the two are.
    G = collections.defaultdict(lambda: collections.defaultdict(list))
    for name, kw in {"plain": dict(blend=0), "blend 1": dict(), "blend 1, gated .2-.5": dict(gate=(.2, .5)), "blend 2, gated .2-.5": dict(blend=2., gate=(.2, .5)), "blend 1 + own scatter": dict(lam=300), "blend 1, gated + own scatter": dict(gate=(.2, .5), lam=300)}.items():
        out = []
        for c, L in DR.items():
            per = collections.defaultdict(list)
            for s, names, ex, q, t in L:
                m = ~has_twin(D, q, t, names, TW); S, close, own = score(s, names, ex, q[m], **kw); per[s].append(detection(S, t[m])); tt = t[m]
                if c == (100, 1, 2) or c == (100, 3, 2):
                    i = np.flatnonzero(tt >= 0); b = np.digitize(close[tt[i]], [.2, .4, .6]); 
                    for x, y in zip(i, b): G[name, c[1]][int(y) if own[tt[x]] >= 0 else -1].append(S[x].argmax() == tt[x])
            out.append(" ".join("%5.1f" % x for x in report({s: np.nanmean(v, 0) for s, v in per.items()})))
        print(f"{name:30s}", " | ".join(out), flush=True); print("      first right by closeness to the general word (<.2, .2-.4, .4-.6, >.6; not a general word)", {k: [(round(100 * np.mean(G[name, k][b]), 1), len(G[name, k][b])) for b in (0, 1, 2, 3, -1) if G[name, k][b]] for k in (1, 3)})
