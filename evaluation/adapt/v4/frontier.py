"""Right answers at equal cost: taught signs suggested correctly when the same share of unknown signs gets a wrong word.   python frontier.py
Every curve moves only the bar for suggesting a personal sign. Coefficients come from the other signers."""
from decide import *
COLS = SETS["+ size, neighbourhood, k"]


def curve(d, a, b, k, n, general=.6):
    out = []; mm = np.flatnonzero((d["k"] == k) & (d["size"] == n)); e = {x: v[mm] for x, v in d.items()}; a, b = a[mm], b[mm]; c = cells(e, np.ones(len(mm), bool)); cl = lambda g, tw: [i[~tw[i]] for i in c[n, g]]
    for s in np.r_[np.arange(.02, .9, .04), .92, .94, .96, .97, .98, .99, .995]: o = outcomes(e, a, b, s, max(general, 0), 2.); out.append((means(o, c[n, 2], [1, 2]), means(o, c[n, 0], [0]), means(o, c[n, 0], [1, 2]), means(o, cl(2, e["twin"]), [1, 2]), means(o, cl(0, e["mate"]), [0]), means(o, c[n, 1], [1, 2])))
    return np.array(out)


def at(c, x, i=0, j=1): o = np.argsort(c[:, i]); return np.interp(x, c[o, i], c[o, j], left=np.nan, right=np.nan)


if __name__ == "__main__":
    runs = {}; L = {x: derive(dict(np.load(f"/home/user/data/c4/t{x}.npz", allow_pickle=True))) for x in "ABC"}; F = folds(np.unique(L["A"]["signer"]))
    def cross(d, cols):
        w = weight(d); a, b = np.zeros(len(w)), np.zeros(len(w))
        for f in F: o = np.isin(d["signer"], f); x, y = chances(d, cols, fit(d, ~o, cols, w)); a[o], b[o] = x[o], y[o]
        return d, a, b
    runs["3.1 as shipped"] = (L["A"], *v31(L["A"])); runs["3.1's evidence, refitted"] = cross(L["A"], SETS["3.1's evidence"]); runs["+ size, neighbourhood"] = cross(L["A"], COLS); runs["+ general word blended in"] = cross(L["B"], COLS); runs["+ own variation"] = cross(L["C"], COLS)
    for k in (3, 1):
        for n in (25, 100, 250):
            print(f"{k} examples, {n} signs: taught right when unknown wrong is 10 / 12 / 15 / 20 % | leaving out words that share one sign: 8 / 10 / 15 % | wrong on taught at 15 %")
            for name, r in runs.items(): c = curve(*r, k, n); print(f"   {name:30s}", " ".join("%5.1f" % at(c, x) for x in (10, 12, 15, 20)), " | ", " ".join("%5.1f" % at(c, x, 3, 4) for x in (8, 10, 15)), " | %4.1f" % at(c, 15, 0, 2), flush=True)
