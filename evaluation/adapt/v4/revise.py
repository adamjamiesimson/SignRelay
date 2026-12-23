"""Adapt 4.1, on development signers only: a decision that also works when most taught signs are new to V3.1.   python revise.py EXAMPLES
Trials with 0, 50 and 90 % of the taught words hidden from V3.1 (trials.py). Every signer is scored with numbers fitted on the others.
Printed: taught signs right when 10 / 12 / 15 % of unknown signs get a wrong word, at 10 | 25 | 50 | 100 | 250 signs."""
import sys
from fast import *
from points import COLS
G = os.path.join(os.environ.get("ADAPT_TRIALS", "/home/user/data/c4"), "tH%d-%s.npz")      # examples, share hidden
HIDE = ("0", ".5", ".9")


class Mixed(Bench):
    """Trials of several shares of hidden words. Each share, size, group and signer counts the same."""
    def __init__(s, ks, hides=HIDE, clean=True):
        parts = [dict(np.load(G % (k, h), allow_pickle=True)) for k in ks for h in hides]; d = {a: np.concatenate([p[a] for p in parts]) for a in parts[0]}
        if clean: m = ~d["rejected"]; d = {a: v[m] for a, v in d.items()}      # signs V3.1 was trained to call unknown say nothing about signs it never met
        s.d = derive(d); s.F = folds(np.unique(d["signer"])); _, s.sig = np.unique(d["signer"], return_inverse=True); s.w = np.zeros(len(d["sim"]))
        for h in np.unique(d["hide"]): m = np.flatnonzero(d["hide"] == h); s.w[m] = weight({a: d[a][m] for a in ("signer", "size", "k", "group")})
        d["noword_g"] = d["noword"] * d["g"]; d["noword_pu"] = d["noword"] * d["pu"]; d["noword_sim"] = d["noword"] * d["sim"]; d["noword_general"] = d["noword"] * d["general"]
    def part(s, hide, k):
        """The rows of one share, as a Bench of their own."""
        m = (s.d["hide"] == hide) & (s.d["k"] == k); b = Bench.__new__(Bench); b.d = {a: v[m] for a, v in s.d.items()}; b.sig = s.sig[m]; b.w = s.w[m]; return b, m
    def cross_from(s, cols, use):
        """Fitted on the rows in `use`, scored on all rows of the signers left out."""
        w = np.where(use, s.w, 0); a, b = np.zeros(len(w)), np.zeros(len(w))
        for f in s.F: o = np.isin(s.d["signer"], f); x, y = chances(s.d, cols, fit(s.d, ~o & use, cols, w)); a[o], b[o] = x[o], y[o]
        return a, b


def table(B, name, own, other, k, general=.6):
    for h in np.unique(B.d["hide"]): b, m = B.part(h, k); R = curve(b, own[m], other[m], k, general=general); print(f"{name:22s} hidden {h:.1f}", " | ".join(" ".join("%5.1f" % at(R, n, x) for x in (10, 12, 15)) for n in (10, 25, 50, 100, 250)), flush=True)


SETS_41 = {"no word": COLS + ["noword"], "no word x V3.1": COLS + ["noword", "noword_g", "noword_pu"], "no word x all": COLS + ["noword", "noword_g", "noword_pu", "noword_sim", "noword_general"]}
SETS_42 = {"4.0's evidence": COLS, "no word x V3.1": SETS_41["no word x V3.1"], "without V3.1's unknown": [c for c in COLS if c != "pu"] + ["noword", "noword_g"], "without V3.1's doubt": [c for c in COLS if c not in ("pu", "pcos")] + ["noword"], "similarities": ["sim", "next", "general", "agree", "logk", "logn", "logn_sim", "logn_next", "density"], "similarities, no density": ["sim", "next", "general", "agree", "logk", "logn", "logn_sim", "logn_next"]}
if __name__ == "__main__":
    k = int(sys.argv[1]); B = Mixed((k,)); every = np.ones(len(B.w), bool); table(B, "3.1", *v31(B.d), k); old = Mixed((k,), clean=False); keep = ~old.d["rejected"]
    for n, c, use in (("4.0", COLS, old.d["hide"] == 0), ("4.1", SETS_41["no word x V3.1"], np.ones(len(old.w), bool))): a, b = old.cross_from(c, use); table(B, n, a[keep], b[keep], k)
    for n, c in SETS_42.items(): table(B, n, *B.cross_from(c, every), k)
