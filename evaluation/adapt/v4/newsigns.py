"""Do taught signs that V3.1 has no word for get a fair decision?   python newsigns.py TRIALS EXAMPLES
On dev4 only about 6 % of taught signs are new to V3.1, so a plain fit hardly sees them. Here they count as much as the others.
Every signer is scored with numbers fitted on the rest. Printed: taught signs right when 10 / 12 / 15 % of unknown signs get a wrong word."""
import sys
from fast import *
from points import COLS


def balanced(B, share):
    """share of the weight of taught signs that goes to those new to V3.1."""
    d = B.d; new = ~np.isin(d["truth"], list(CLASS)); w = B.w.copy(); t = d["group"] == 0
    for s in np.unique(d["signer"]):
        m = t & (d["signer"] == s); total = w[m].sum(); a = w[m & new].sum()
        if a: w[m & new] *= share * total / a; w[m & ~new] *= (1 - share) * total / (total - a)
    return w


def table(name, B, own, other, k, general=.6):
    d = B.d; new = ~np.isin(d["truth"], list(CLASS)); g0 = d["group"] == 0
    for label, extra in (("in V3.1", ~g0 | ~new), ("new", ~g0 | new)): R = curve(B, own, other, k, extra=extra, general=general); print(f"{name:26s} {label:8s}", " | ".join(" ".join("%5.1f" % at(R, n, x) for x in (10, 12, 15)) for n in (10, 25, 50, 100, 250)), flush=True)


NOWORD = ["noword", "noword_g", "noword_pu"]
def mark(d):
    """Whether the closest personal sign has no general word, so that V3.1 cannot agree with it whatever it sees."""
    d["noword"] = 1. - np.isin(d["best"], list(CLASS)); d["noword_g"] = d["noword"] * d["g"]; d["noword_pu"] = d["noword"] * d["pu"]


if __name__ == "__main__":
    k = int(sys.argv[2]); B = Bench(sys.argv[1], (k,)); mark(B.d); base = B.w; new = ~np.isin(B.d["truth"], list(CLASS)) & (B.d["group"] == 0); print(new.sum(), "tests of", len(set(zip(B.d["signer"][new], B.d["truth"][new]))), "new signs from", len(set(B.d["signer"][new])), "signers"); table("3.1", B, *v31(B.d), k)
    for cols, what in ((COLS, ""), (COLS + NOWORD[:1], "+ no word"), (COLS + NOWORD, "+ no word x V3.1")):
        for share in (None, .2, .35, .5): B.w = base if share is None else balanced(B, share); a, b = B.cross(cols); B.w = base; table(f"{what or '4.0'} {share or ''}", B, a, b, k)
