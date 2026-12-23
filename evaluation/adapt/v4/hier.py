"""Hierarchical matching: first which group of similar signs, then which sign in it?   python hier.py
Signs of one person closer than a limit form a group. Stage 1 accepts the group by its lead over everything outside it, stage 2 picks the sign.
Right taught signs, when 2 / 5 / 10 % of all untaught signs are also matched, 3 examples. One decision per row, fitted on other signers."""
import time, warnings
warnings.filterwarnings("ignore")
from spaces import *
from sklearn.linear_model import LogisticRegression
from scipy.cluster.hierarchy import fcluster, linkage


def collect(size, rep):
    out = collections.defaultdict(list)
    for f in F:
        M = low_rank(S[id(f)], .05, 32); X, G = unit(E @ M), unit(PROTO @ M)
        for s in f:
            for names, ex, q, t in D.draws(s, size, 3, rep):
                P = unit(X[ex].mean(1)); own = np.array([CLASS.get(l, -1) for l in names]); Z, W = X[q] @ P.T, X[q] @ G.T; r = np.arange(len(q)); b = Z.argmax(1); has = own[b] >= 0; W[r[has], own[b][has]] = -1; sim = Z[r, b]; PG = P @ G.T; PG[np.flatnonzero(own >= 0), own[own >= 0]] = -1; dens = np.sort(np.c_[P @ P.T - 2 * np.eye(len(P)), PG], 1)[:, -10:].mean(1); o = np.sort(Z, 1)[:, ::-1]
                row = dict(sim=sim, next=np.minimum(sim - o[:, 1], .5), general=sim - W.max(1), density=dens[b], ok=t == b, taught=t >= 0, signer=np.full(len(q), s))
                L = linkage(np.clip(1 - (P @ P.T)[np.triu_indices(len(P), 1)], 0, 2), "average")
                for lim in (.5, .7):
                    g = fcluster(L, 1 - lim, "distance"); same = g[None] == g[b][:, None]; C = unit(np.array([P[g == v].sum(0) for v in range(1, g.max() + 1)]))
                    row[f"group{lim}"] = X[q] @ C.T; row[f"group{lim}"] = row[f"group{lim}"][r, g[b] - 1]; row[f"out{lim}"] = np.minimum(sim - np.where(same, -1, Z).max(1), .5); row[f"many{lim}"] = np.log(same.sum(1))
                for a, v in row.items(): out[a].append(v)
    return {a: np.concatenate(v) for a, v in out.items()}


S = {id(f): scatter([s for s in D.signers if s not in f])[0] for f in F}; t0 = time.time()
for size, rep in ((25, 4), (100, 2), (250, 1)) if len(sys.argv) < 2 else ((int(sys.argv[1]), int(sys.argv[2])),):
    d = collect(size, rep); flat = ["sim", "next", "general"]
    sets = {"flat": flat, "flat with density (4.0)": flat + ["density"], "density and groups at 0.7": flat + ["density", "group0.7", "out0.7", "many0.7"], "density, two stages at 0.7": ["sim", "general", "density", "group0.7", "out0.7", "many0.7"], **{f"groups at {l}, two stages": ["sim", "general", f"group{l}", f"out{l}", f"many{l}"] for l in (.5, .7)}, **{f"groups at {l}, as extra evidence": flat + [f"group{l}", f"out{l}", f"many{l}"] for l in (.5, .7)}}
    for name, cols in sets.items():
        A = np.stack([d[c] for c in cols], 1); A = (A - A.mean(0)) / A.std(0); p = np.zeros(len(A)); per = []
        for f in F:
            if (o := np.isin(d["signer"], f)).any(): p[o] = LogisticRegression(C=30, max_iter=2000).fit(A[~o], d["ok"][~o]).decision_function(A[o])
        for s in np.unique(d["signer"]): m = d["signer"] == s; n = np.sort(p[m & ~d["taught"]])[::-1]; per.append([100 * (d["ok"] & (p > n[int(a * len(n))]))[m & d["taught"]].mean() for a in (.02, .05, .1)])
        print(size, f"{name:36s}", " ".join("%5.1f" % x for x in np.mean(per, 0)), "  signers better than flat: %d of %d" % ((np.array(per)[:, 1] > base[:, 1]).sum(), len(per)) if name != "flat" else "", flush=True)
        if name == "flat": base = np.array(per)
print(round(time.time() - t0), "s")
