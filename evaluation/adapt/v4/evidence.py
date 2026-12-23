"""Which evidence keeps a personal match trustworthy as the vocabulary grows?   python evidence.py TRIALS.npz
One model per idea, fitted on other signers over all sizes at once. Shown per size: right personal matches kept when 2 / 5 % of ALL untaught
signs (known or not) are matched, with ONE threshold for all sizes set on the other signers, then what that threshold really lets through."""
import sys, warnings
from common import *
warnings.filterwarnings("ignore")
from sklearn.linear_model import LogisticRegression
from sklearn.ensemble import HistGradientBoostingClassifier
d = dict(np.load(sys.argv[1], allow_pickle=True)); F = folds(np.unique(d["signer"])); lk, ln = np.log(d["k"]), np.log(d["size"]); ok = (d["group"] == 0) & (d["best"] == d["truth"]); n = len(ok)
sd = lambda a: np.nan_to_num(a, nan=np.nanmedian(a))
C = {"base": [d["sim"], d["next"], d["general"], lk], "view": [d["agree"], d["g"] * (1 - d["agree"]), d["g"] * d["agree"], d["pu"], d["pcos"]], "size": [ln, ln * d["sim"], ln * d["next"]],
     # extreme values: how far above the bulk of everything else, in units of its spread (what a Gumbel fit of the maximum needs)
     "evt": [(d["sim"] - d["wordmean"]) / d["wordstd"], (d["sim"] - d["word20"]) / d["wordstd"], (d["sim"] - d["signmean"]) / (d["signstd"] + 1e-3)], "density": [d["density"], d["rival"], d["word10"], d["sign10"]],
     "class": [sd(d["loo"]), d["sim"] - sd(d["loo"])], "examples": [d["exmax"], d["exmin"], d["votes"]], "posterior": [d["post"], d["sametop"]],
     "frames": [d["v0"][:, 0], d["v0"][:, -1], d["v1"][:, 0] - d["v0"][:, 0]], "landmarks": [sd(d["v0"][:, j]) for j in range(1, 11)] + [sd(d["v1"][:, j] - d["v0"][:, j]) for j in range(1, 10)]}
w = np.ones(n); cell = np.array([f"{a}{b}{c}{e}" for a, b, c, e in zip(d["signer"], d["size"], d["k"], d["group"] == 0)]); u, inv, cnt = np.unique(cell, return_inverse=True, return_counts=True); w = 1 / cnt[inv]


def oof(cols, kind="log"):
    A = np.stack(cols, 1); p = np.zeros(n); A = (A - A.mean(0)) / (A.std(0) + 1e-9)
    for f in F:
        o = np.isin(d["signer"], f); m = LogisticRegression(C=30, max_iter=2000) if kind == "log" else HistGradientBoostingClassifier(max_depth=4, learning_rate=.06, max_iter=200, min_samples_leaf=80, l2_regularization=1.)
        p[o] = m.fit(A[~o], ok[~o], sample_weight=w[~o] * 1e3).predict_proba(A[o])[:, 1]
    return p


def show(name, p, k=3):
    line = []; pers = d["group"] > 0
    for size in (25, 100, 250):
        m = (d["size"] == size) & (d["k"] == k); r = []
        for f in F:
            o = np.isin(d["signer"], f); 
            for s in f:
                v = m & (d["signer"] == s); neg = v & pers
                if v.sum() < 30: continue
                x = np.sort(p[neg])[::-1]; r.append([100 * (ok & (p > x[int(a * len(x))]))[v & (d["group"] == 0)].mean() for a in (.02, .05)] + [100 * (ok & (p > x[int(.05 * len(x))]))[v & (d["group"] == 0)].mean()])
        # one threshold for every size, from the other signers: 5 % of untaught signs on average
        t = []
        for f in F:
            o = np.isin(d["signer"], f); g = ~o & pers & (d["k"] == k); th = np.quantile(p[g], .95) if False else wq(p[g], w[g], .95)
            for s in f:
                v = m & (d["signer"] == s)
                if v.sum() >= 30: t.append([100 * (ok & (p > th))[v & (d["group"] == 0)].mean(), 100 * (p > th)[v & pers].mean()])
        r, t = np.mean(r, 0), np.mean(t, 0); line.append("%4.1f %4.1f  (%4.1f / %4.1f)" % (r[0], r[1], t[0], t[1]))
    print(f"{name:42s}", " | ".join(line), flush=True)


def wq(x, w, q): o = np.argsort(x); c = np.cumsum(w[o]); return x[o][np.searchsorted(c, q * c[-1])]


if __name__ == "__main__":
    print("size 25 | 100 | 250: right at 2 %, 5 % false; (right / false at one shared threshold)")
    show("similarity alone", d["sim"]); show("lead over the next sign alone", d["next"])
    show("3.1's evidence, refitted on all sizes", oof(C["base"] + C["view"]))
    for x in ("size", "evt", "density", "class", "examples", "posterior", "frames", "landmarks"): show("  + " + x, oof(C["base"] + C["view"] + C[x]))
    allc = sum(C.values(), []); show("everything, logistic", oof(allc)); show("everything, trees", oof(allc, "t")); show("3.1's evidence, trees", oof(C["base"] + C["view"] + C["size"], "t"))
    show("everything but landmarks, trees", oof(sum([v for a, v in C.items() if a != "landmarks"], []), "t"))
