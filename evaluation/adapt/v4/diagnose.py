"""Why does a decision fitted on dev4 do worse on test A? A description of an exposed cohort: nothing is fitted or chosen on it.   python diagnose.py CACHE_A EXAMPLES"""
import sys, trials
from revise import *


def evidence(cache, k):
    """The trials of another cohort in the matching space of dev4."""
    space = trials.scatter(trials.load().signers)[0]; D = Data(cache); D.folder = cache; D.twins = set(); d = trials.build(D, {10: 4, 25: 3, 50: 2, 100: 2}, (k,), blend=1., space=space); b = Bench.__new__(Bench); b.d = derive(d); _, b.sig = np.unique(d["signer"], return_inverse=True); b.w = weight(b.d); d["noword_g"] = d["noword"] * d["g"]; d["noword_pu"] = d["noword"] * d["pu"]; return b


if __name__ == "__main__":
    k = int(sys.argv[2]); A = evidence(sys.argv[1], k); B = Mixed((1, 3)); q = lambda v: " ".join("%6.2f" % x for x in np.quantile(v, (.1, .25, .5, .75, .9)))
    dev = B.part(.9, k)[0]
    for c in ("sim", "next", "general", "density", "g", "pu", "pcos", "word10"):
        for name, X in (("dev, 90 % hidden", dev), ("test A", A)):
            m = X.d["size"] == 100; g = X.d["group"]; print(f"{c:8s} {name:17s} taught new, right first", q(X.d[c][m & (g == 0) & X.d["tnew"] & X.d["_best"]]), " | unknown", q(X.d[c][m & (g == 2)]))
    show = lambda n, a, b: print(f"{n:44s}", " | ".join(" ".join("%5.1f" % at(R, s, x) for x in (10, 12, 15)) for s in (10, 25, 50, 100)), flush=True) if (R := curve(A, a, b, k)) is not None else None
    print("test A, taught right when 10 / 12 / 15 % of unknown signs get a wrong word, at 10 | 25 | 50 | 100 signs"); every = np.ones(len(B.w), bool); show("3.1", *v31(A.d))
    for name, cols, use in (("4.0", COLS, B.d["hide"] == 0), ("4.1", SETS_41["no word x V3.1"], every), ("without size", [c for c in SETS_41["no word x V3.1"] if "logn" not in c], every), ("without density", [c for c in SETS_41["no word x V3.1"] if c != "density"], every), ("without either", [c for c in SETS_41["no word x V3.1"] if c != "density" and "logn" not in c], every), ("similarities only", ["sim", "next", "general", "logn", "logn_sim", "logn_next"], every), ("3.1's evidence, refit on dev4", SETS["3.1's evidence"], every)): show(name, *chances(A.d, cols, fit(B.d, use, cols, np.where(use, B.w, 0))))
