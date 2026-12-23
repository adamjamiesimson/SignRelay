"""Learning from the whole personal vocabulary, not sign by sign.   python personal.py [filter]
All of it is recomputed from the approved examples, so removing an example removes its effect.
Columns per size: first right | right at 2 / 5 / 10 % of untaught signs matched | AUC   (words that share one sign left out)"""
import sys, time
from common import *
from spaces import scatter, low_rank
D = Data(); F = folds(D.signers); fold = {s: f for f in F for s in f}; TW = {frozenset(p) for p in json.load(open("twins.json"))}
SC = {id(f): scatter([s for s in D.signers if s not in f])[0] for f in F}; W0 = {k: low_rank(w, .05, 32) for k, w in SC.items()}
MU = {id(f): np.mean([D.E[(D.signer == s) & (D.role == "enrol")].mean(0) for s in D.signers if s not in f], 0) for f in F}


def proto(Y, own=None, G=None, a=0): P = Y.mean(1); 
def sims(s, names, ex, q, how, a=0., r=32):
    f = id(fold[s]); E, Q, G = D.E[ex], D.E[q], PROTO; n, k = ex.shape; own = np.array([CLASS.get(l, -1) for l in names]); T = W0[f]
    if how == "centre": m = E.reshape(-1, 384).mean(0); E, Q, G = E - a * m, Q - a * m, G - a * G.mean(0)
    if how == "personal scatter" and k > 1:
        d = (E - E.mean(1, keepdims=True)).reshape(-1, 384) * np.sqrt(k / (k - 1)); m = len(d) * (k - 1) / k; w = m / (m + a); T = low_rank((1 - w) * SC[f] + w * d.T @ d / len(d), .05, r)
    X, Y, H = unit(E @ T), unit(Q @ T), unit(G @ T); P = X.mean(1)
    if how == "blend general": P = P + np.where(own >= 0, a / k, 0)[:, None] * H[own]
    P = unit(P); S = Y @ P.T
    if how == "contrast":      # push each sign away from what surrounds it, by a ridge classifier over all the user's examples and the general words
        A = np.r_[X.reshape(-1, 384), H]; t = np.r_[np.repeat(np.arange(n), k), np.full(len(H), -1)]; has = np.flatnonzero(own >= 0); t[n * k + own[has]] = -2; keep = t > -2; A, t = A[keep], t[keep]; Yt = (t[:, None] == np.arange(n)).astype(np.float32); K = A @ A.T; al = np.linalg.solve(K + r * .01 * np.eye(len(K)), Yt); S = (1 - a) * S + a * (Y @ A.T) @ al
    if how == "snorm":         # score against how crowded both the recording's and the sign's surroundings are
        B = np.c_[S, Y @ H.T]; c = np.sort(B, 1)[:, -int(r):-1].mean(1); PP = np.c_[P @ P.T, P @ H.T]; PP[np.arange(n), np.arange(n)] = -1; PP[np.flatnonzero(own >= 0), n + own[own >= 0]] = -1; e = np.sort(PP, 1)[:, -int(r):].mean(1); S = S - a * c[:, None] - a * e[None]
    if how == "nearest": S = (1 - a) * S + a * np.einsum("qd,nkd->qnk", Y, X).max(2)
    return S


JOBS = [("whitened (3.1)", "none", {})] + [(f"centred on the person {a}", "centre", dict(a=a)) for a in (.3, .6, 1.)] + [(f"personal scatter, prior {a}", "personal scatter", dict(a=a)) for a in (3000, 1000, 300)] + [(f"personal scatter 300, rank {r}", "personal scatter", dict(a=300, r=r)) for r in (64, 128)] + \
    [(f"blend in general word {a}", "blend general", dict(a=a)) for a in (.5, 1., 2.)] + [(f"ridge contrast {a}, {r}", "contrast", dict(a=a, r=r)) for a in (.5, 1.) for r in (30, 100)] + [(f"crowding {a}, {r}", "snorm", dict(a=a, r=r)) for a in (.15, .3, .5) for r in (10, 50)] + [("half nearest example", "nearest", dict(a=.5))]
if __name__ == "__main__":
    DR = {c: [(s, *x) for s in D.signers for x in D.draws(s, *c)] for c in ((25, 3, 3), (100, 3, 2), (250, 3, 2), (100, 1, 2))}
    for name, how, kw in JOBS:
        if len(sys.argv) > 1 and sys.argv[1] not in name and how != "none": continue
        out = []
        for c, L in DR.items():
            per = collections.defaultdict(list)
            for s, names, ex, q, t in L: m = ~has_twin(D, q, t, names, TW); per[s].append(detection(sims(s, names, ex, q[m], how, **kw), t[m]))
            out.append(" ".join("%5.1f" % x for x in report({s: np.nanmean(v, 0) for s, v in per.items()})))
        print(f"{name:34s}", " | ".join(out), flush=True)
