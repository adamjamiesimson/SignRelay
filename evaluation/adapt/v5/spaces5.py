"""Why the 10 points PR #80 saw for V4 L shrink inside Adapt: matching spaces for both models on the same trials.   python spaces5.py [FULL]
Right when 5 % of untaught signs may match. "Never met": only signs that V3.1's and V4 L's training did not label unknown. Fitted on other signers."""
import os, sys, itertools
from concurrent.futures import ProcessPoolExecutor
os.environ.setdefault("OMP_NUM_THREADS", "1"); sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "v4"))
from common import *
from spaces import scatter, low_rank, lda_soft
D = Data(); F = folds(D.signers); A = os.environ.get("V4_CACHE", "/home/user/data/s11/dev"); E4 = np.load(f"{A}/emb.npy"); E3 = D.E
CHOSE = {r["signer"] for r in D.rows if r["key"].startswith("val")}      # helped choose the V4 models
EMB = {"V3.1": E3, "V4 L": E4, "both": np.concatenate([E3, E4], 1) / 2 ** .5, "V4 L new members": None}
EMB["V4 L new members"] = unit(E4[:, 192:])      # without the member that is part of V3.1
CELLS = ((10, 3, 6), (25, 3, 5), (100, 3, 3), (250, 3, 2), (25, 1, 5), (100, 1, 3))


def score(job):
    name, kind, arg = job; X = EMB[name]; R = {c: {} for c in CELLS}
    for f in F:
        W, B = scatter([s for s in D.signers if s not in f], X); M = None if kind == "raw" else low_rank(W, arg[0], arg[1]) if kind == "rank" else lda_soft(W, B, arg[0]); Y = X if M is None else unit(X @ M)
        for s in f:
            for c in CELLS:
                v = []
                for _, ex, q, t in D.draws(s, *c):
                    keep = ~D.rejected[q]; v.append(detection(Y[q[keep]] @ unit(Y[ex].mean(1)).T, t[keep]))
                if v: R[c][s] = np.nanmean(v, 0)
    return job, R


if __name__ == "__main__":
    jobs = [(n, k, a) for n in EMB for k, a in [("raw", ()), ("rank", (.05, 32))]]
    if len(sys.argv) > 1: jobs += [(n, "rank", (h, r)) for n in ("V3.1", "V4 L", "both") for h, r in itertools.product((.02, .05, .15), (16, 64, 128)) ] + [(n, "lda", (h,)) for n in ("V3.1", "V4 L", "both") for h in (.1, .3, .6)]
    with ProcessPoolExecutor(2) as pool:
        print(" " * 34 + "right at 5 % : " + "  ".join("%dx%d" % c[:2] for c in CELLS) + " | people who chose V4, the others: 25x3")
        for (n, k, a), R in pool.map(score, jobs): m = lambda c, S=None: np.mean([v[2] for s, v in R[c].items() if S is None or (s in CHOSE) == S]); print(f"{n:18s}{k:5s}{str(a):11s}", "  ".join("%5.1f" % m(c) for c in CELLS), " | %5.1f %5.1f" % (m(CELLS[1], True), m(CELLS[1], False)), flush=True)
