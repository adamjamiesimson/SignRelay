"""The decision compared on signs V3.1 never met, with the bar for V3.1's own words set so that every method keeps the same share of known words right.
python honest.py EXAMPLES      Printed: taught signs right when 15 / 18 / 21 % of unknown signs get a wrong word, at 10 | 25 | 50 | 100 | 250 signs."""
import sys
from revise import *
KEEP = .93
SIM = ["sim", "next", "general", "agree", "logk", "logn", "logn_sim", "logn_next"]
OPTIONS = {"4.0's evidence, clean fit": COLS, "without pu, proto": [c for c in COLS if c not in ("pu", "pcos")], "without pu, proto, density": [c for c in COLS if c not in ("pu", "pcos", "density")], "similarities": SIM + ["density"], "similarities, no density": SIM, "3.1's evidence, clean fit": SETS["3.1's evidence"]}


GENERAL = ["g"]      # V3.1's confidence, for its own word only


def fit_split(d, m, cols, extra, w, C=10.):
    """As decide.fit, but the evidence in `extra` counts only for the general word. Returns coefficients over cols + extra."""
    import torch
    torch.set_num_threads(1); A = np.stack([d[c] for c in cols + extra], 1)[m]; mu, sd = A.mean(0), A.std(0) + 1e-9; Z = torch.tensor((A - mu) / sd); Y = torch.tensor(d["target"][m]); W = torch.tensor(w[m]); n = len(cols)
    mask = torch.ones(2, len(cols) + len(extra), dtype=torch.double); mask[0, n:] = 0; K = torch.zeros(2, len(cols) + len(extra), dtype=torch.double, requires_grad=True); b = torch.zeros(2, dtype=torch.double, requires_grad=True); opt = torch.optim.LBFGS([K, b], max_iter=200, tolerance_grad=1e-7, line_search_fn="strong_wolfe")
    def loss():
        opt.zero_grad(); z = torch.cat([Z @ (K * mask).T + b, torch.zeros(len(Z), 1, dtype=torch.double)], 1); l = (torch.nn.functional.cross_entropy(z, Y, reduction="none") * W).sum() + (K * mask).pow(2).sum() / (2 * C); l.backward(); return l
    opt.step(loss); k = (K * mask).detach().numpy(); b = b.detach().numpy(); return [(float(b[i] - (k[i] / sd * mu).sum()), k[i] / sd) for i in (0, 1)]


def cross_split(B, cols, extra=GENERAL):
    a, b = np.zeros(len(B.w)), np.zeros(len(B.w))
    for f in B.F: o = np.isin(B.d["signer"], f); x, y = chances(B.d, cols + extra, fit_split(B.d, ~o, cols, extra, B.w)); a[o], b[o] = x[o], y[o]
    return a, b


def bars(b, own, other, k):
    """For each size, the bar for general words at which known words come out right KEEP times as often as with V3.1 alone."""
    r = np.flatnonzero(b.d["group"] == 1); d = {a: v[r] for a, v in b.d.items()}; c, w = b.cells(r); base = np.bincount(c, w * (d["accepted"] & d["_top"]), minlength=21)[1::3]; G = np.arange(.06, .98, .02)
    K = np.array([rates(outcome(d, own[r], other[r], .6, g, 2.), c, w)[:, 1, 0] / 100 for g in G]); return {n: float(G[np.abs(K[:, SIZES.index(n)] / base[SIZES.index(n)] - KEEP).argmin()]) for n in (10, 25, 50, 100, 250)}


def compare(B, name, own, other, k):
    b, m = B.part(0, k); g = bars(b, own[m], other[m], k)
    for h in np.unique(B.d["hide"]): b, m = B.part(h, k); print(f"{name:28s} hidden {h:.1f}", " | ".join(" ".join("%5.1f" % at(curve(b, own[m], other[m], k, general=g[n]), n, x) for x in (15, 18, 21)) for n in (10, 25, 50, 100, 250)), " bars", " ".join("%.2f" % x for x in g.values()), flush=True)


if __name__ == "__main__":
    k = int(sys.argv[1]); B = Mixed((k,)); every = np.ones(len(B.w), bool); compare(B, "3.1", *v31(B.d), k)
    for n in ("4.0's evidence, clean fit", "without pu, proto", "similarities"): compare(B, n, *B.cross_from(OPTIONS[n], every), k)
    compare(B, "similarities, V3.1 for its word", *cross_split(B, OPTIONS["similarities"]), k)
