"""The same comparison with the bar for V3.1's own words set so that every method keeps the same share of known words right.   python fair.py TRIALS OUT NAME..."""
import sys
from shape import *
from points import COLS
KEEP = .93


def bars(B, own, other, k=3):
    """The bar for general words at which known words come out right KEEP times as often as with V3.1 alone, averaged over sizes."""
    rows = np.flatnonzero((B.d["k"] == k) & (B.d["group"] == 1)); d = {a: v[rows] for a, v in B.d.items()}; c, w = B.cells(rows); base = np.bincount(c, w * (d["accepted"] & d["_top"]), minlength=21)[1::3]; use = base > 0
    best = min(np.arange(.2, .98, .02), key=lambda g: abs((rates(outcome(d, own[rows], other[rows], .7, g, 2.), c, w)[:, 1, 0] / 100)[use].mean() / base[use].mean() - KEEP)); return float(best)


if __name__ == "__main__":
    B = Bench(sys.argv[1], (3,)); out = {}
    for n in sys.argv[3:]:
        a, b = v31(B.d) if n == "3.1" else B.cross(COLS) if n == "logistic" else cross(B, *JOBS[n]); g = bars(B, a, b); show(f"{n}, bar {g:.2f}", curve(B, a, b, 3, general=g)); out[n + " own"], out[n + " other"] = a, b
    np.savez(sys.argv[2], **out)
