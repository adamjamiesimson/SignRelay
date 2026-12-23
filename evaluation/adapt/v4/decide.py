"""The decision between your sign, the general word and neither, over every size and number of examples.   python decide.py TRIALS.npz
Coefficients and limits both come from the other signers. Compare rows at the same size only."""
import sys, itertools, warnings
from common import *
from where import v31, by_signer
warnings.filterwarnings("ignore")
from sklearn.linear_model import LogisticRegression
SETS = {"3.1's evidence": ["sim", "next", "general", "agree", "g", "pu", "pcos", "agree_g", "logk"]}
SETS["+ size"] = SETS["3.1's evidence"] + ["logn", "logn_sim", "logn_next"]
SETS["+ size, neighbourhood"] = SETS["+ size"] + ["word10", "density", "sign10"]
SETS["+ size, neighbourhood, k"] = SETS["+ size, neighbourhood"] + ["logk_sim", "logk_next"]


def derive(d):
    d["agree_g"] = d["agree"] * d["g"]; d["logk"] = np.log(d["k"]); d["logn"] = np.log(d["size"]); d["logn_sim"] = d["logn"] * d["sim"]; d["logn_next"] = d["logn"] * d["next"]; d["logk_sim"] = d["logk"] * d["sim"]; d["logk_next"] = d["logk"] * d["next"]
    d["_top"] = d["top"] == d["truth"]; d["_best"] = (d["best"] == d["truth"]) & (d["group"] == 0); d["_second"] = (d["second"] == d["truth"]) & (d["group"] == 0) & (d["next"] < .1)
    d["target"] = np.where((d["best"] == d["truth"]) & (d["group"] == 0), 0, np.where(d["top"] == d["truth"], 1, 2)); return d


def weight(d, mix=(.5, .25, .25), twins=True):
    c = np.array([f"{a}|{b}|{k}|{g}" for a, b, k, g in zip(d["signer"], d["size"], d["k"], d["group"])]); _, i, n = np.unique(c, return_inverse=True, return_counts=True); w = np.array(mix)[d["group"]] / n[i]; return w * len(w) / w.sum()


def fit(d, m, cols, w, C=10):
    A = np.stack([d[c] for c in cols], 1); mu, sd = A[m].mean(0), A[m].std(0) + 1e-9; M = LogisticRegression(C=C, max_iter=3000).fit((A[m] - mu) / sd, d["target"][m], sample_weight=w[m])
    k, b = M.coef_ - M.coef_[2], M.intercept_ - M.intercept_[2]; return [(float(b[i] - (k[i] / sd * mu).sum()), (k[i] / sd)) for i in (0, 1)]


def chances(d, cols, coef):
    A = np.stack([d[c] for c in cols], 1); a, b = (np.exp(np.clip(c[0] + A @ np.asarray(c[1]), -30, 30)) for c in coef); s = 1 + a + b; return a / s, np.where(d["agree"] > 0, 0, b / s)


def outcomes(d, own, other, suggest, general, ask, option=.15):
    """0 right, 1 wrong personal, 2 wrong general, 3 question with the right answer, 4 pointless question, 5 nothing"""
    top, best = d["_top"], d["_best"]; sp = (own >= suggest) & (own >= other); sg = ~sp & d["accepted"] & (d["agree"] == 0) & (other >= general) & (other >= own); a = ~sp & ~sg & (own + other >= ask)
    hit = (best & (own >= option)) | (top & (other >= option)) | (a & d["_second"]); return np.select([sp & (best | (d["agree"] > 0) & top), sp, sg & top, sg, a & hit, a], [0, 1, 0, 2, 3, 4], 5)


def cells(d, m): return {(int(n), g): [np.flatnonzero(m & (d["size"] == n) & (d["group"] == g) & (d["signer"] == s)) for s in np.unique(d["signer"][m])] for n in np.unique(d["size"][m]) for g in (0, 1, 2)}
def means(o, cell, codes, least=8): v = [np.isin(o[i], codes).mean() for i in cell if len(i) >= least]; return 100 * np.mean(v) if v else np.nan


def pick(d, own, other, m, limit, sizes=(10, 25, 50, 100, 250)):
    """Most right answers, averaged over sizes, minus a price for exceeding each limit. limit: unknown {size: %}, wrong, ask, keep."""
    use = np.flatnonzero(m & np.isin(d["size"], sizes)); d = {a: v[use] for a, v in d.items()}; own, other, m = own[use], other[use], m[use]; c = cells(d, m); g0 = np.where(d["accepted"], np.where(d["top"] == d["truth"], 0, 2), 5); sizes = [n for n in sizes if (n, 0) in c]; before = {n: means(g0, c[n, 1], [0]) for n in sizes}; best = None
    for s, a, g in itertools.product(np.arange(.5, .97, .05), np.arange(.4, .97, .08), np.arange(.3, .95, .1)):
        o = outcomes(d, own, other, s, g, a); v = 0
        for n in sizes:
            f = lambda k, codes: means(o, c[n, k], codes); v += f(0, [0]) + .4 * f(0, [3]) + .5 * (f(1, [0]) + .4 * f(1, [3])) - 5 * max(0, np.nan_to_num(f(2, [1, 2])) - limit["unknown"][n]) - 6 * max(0, f(0, [1, 2]) - limit["wrong"]) - 2 * max(0, np.nan_to_num(f(2, [4])) - limit["ask"]) - 4 * max(0, limit["keep"] * before[n] - f(1, [0]))
        if best is None or v > best[0]: best = (v, float(s), float(g), float(a))
    return best[1:]


LIMIT = dict(unknown={10: 8, 25: 8, 50: 8, 100: 8, 250: 10, 400: 12}, wrong=1.5, ask=8., keep=.95)


def table(name, d, o, ks=(3,), sizes=(10, 25, 50, 100, 250), worst=False):
    print(name)
    for k in ks:
        for n in sizes:
            m = (d["size"] == n) & (d["k"] == k); c = cells(d, m)
            if (n, 0) not in c: continue
            t, kn, u = (c[n, g] for g in (0, 1, 2)); nt = [i[~d["twin"][i]] for i in u]; tt = [i[~d["mate"][i]] for i in t]; per = [np.isin(o[i], [0]).mean() * 100 for i in t if len(i)]
            print(f"  k={k} {n:3d} | taught right {means(o, t, [0]):5.1f} asked {means(o, t, [3, 4]):4.1f} wrong {means(o, t, [1, 2]):4.1f} (no twins {means(o, tt, [0]):5.1f} / {means(o, tt, [1, 2]):3.1f}; worst signer {min(per):4.0f}) | known right {means(o, kn, [0]):4.1f} wrong {means(o, kn, [1, 2]):4.1f} | unknown wrong {means(o, u, [1, 2]):4.1f} question {means(o, u, [4]):4.1f} (no twins {means(o, nt, [1, 2]):4.1f} / {means(o, nt, [4]):4.1f})")


def crossfit(d, cols, limit=LIMIT, w=None, F=None):
    w = weight(d) if w is None else w; F = F or folds(np.unique(d["signer"])); o = np.zeros(len(d["truth"]), int); own, other = np.zeros(len(o)), np.zeros(len(o)); chosen = []
    for f in F:
        out = np.isin(d["signer"], f); a, b = chances(d, cols, fit(d, ~out, cols, w)); p = pick(d, a, b, ~out & np.isin(d["k"], (1, 3)), limit); chosen.append(tuple(round(v, 2) for v in p)); o[out] = outcomes(d, a, b, *p)[out]; own[out], other[out] = a[out], b[out]
    return o, chosen, own, other


if __name__ == "__main__":
    d = derive(dict(np.load(sys.argv[1], allow_pickle=True))); g0 = np.where(d["accepted"], np.where(d["top"] == d["truth"], 0, 2), 5); table("V3.1 alone", d, g0); a, b = v31(d); table("Adapt 3.1 as shipped", d, outcomes(d, a, b, .82, .60, .62), (3, 1))
    for n, cols in SETS.items():
        if len(sys.argv) > 2 and sys.argv[2] not in n: continue
        o, ch, *_ = crossfit(d, cols); table(n, d, o, (3, 1)); print("   ", ch)
