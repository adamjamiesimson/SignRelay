"""Where Adapt 3.1's wrong suggestions on unknown signs come from, by vocabulary size.   python where.py TRIALS.npz"""
import sys
from common import *

OWN = (-0.7595, [5.3588, 6.7713, 4.4406, -0.8199, 0.1336, -2.4250, -2.6444, 0.3025, -0.7078]); OTHER = (-3.6706, [12.8248, 0.4082, -12.4583, -6.2040, 0.3006, -3.2702, -8.4226, -0.3946, -0.0123])


def v31(d):
    A = np.stack([d["sim"], d["next"], d["general"], d["agree"], d["g"], d["pu"], d["pcos"], d["agree"] * d["g"], np.log(d["k"])], 1); a, b = (np.exp(c[0] + A @ np.array(c[1])) for c in (OWN, OTHER)); s = 1 + a + b; return a / s, np.where(d["agree"] > 0, 0, b / s)


def outcomes(d, own, other, suggest=.82, general=.60, ask=.62, option=.15):
    """0 right, 1 wrong personal, 2 wrong general, 3 offered with the right answer, 4 pointless question, 5 nothing"""
    t = d["truth"]; best, top = d["best"] == t, d["top"] == t; taught = d["group"] == 0; best &= taught
    sp = (own >= suggest) & (own >= other); sg = ~sp & d["accepted"] & (d["agree"] == 0) & (other >= general) & (other >= own); a = ~sp & ~sg & (own + other >= ask); hit = (best & (own >= option)) | (top & (other >= option))
    return np.select([sp & (best | (d["agree"] > 0) & top), sp, sg & top, sg, a & hit, a], [0, 1, 0, 2, 3, 4], 5)


def by_signer(d, v, m): return np.array([v[m & (d["signer"] == s)].mean() if (m & (d["signer"] == s)).sum() >= 8 else np.nan for s in np.unique(d["signer"])]) * 100


if __name__ == "__main__":
    d = dict(np.load(sys.argv[1], allow_pickle=True)); o = outcomes(d, *v31(d)); g0 = np.where(d["accepted"], np.where(d["top"] == d["truth"], 0, 2), 5)
    for k in (3, 1):
        print(f"{k} example(s) per sign\nsize | taught: right offered wrong | unknown: V3.1 alone wrong | 3.1: general word, personal sign, of which twin | question | without twins: wrong")
        for n in np.unique(d["size"]):
            m = (d["size"] == n) & (d["k"] == k); t, u = m & (d["group"] == 0), m & (d["group"] == 2); f = lambda v, m: np.nanmean(by_signer(d, v, m))
            print("%4d | %5.1f %5.1f %4.1f | %5.1f | %5.1f %5.1f %5.1f | %5.1f | %5.1f  | n=%d signers, %d recordings" % (n, f(o == 0, t), f(o == 3, t), f((o == 1) | (o == 2), t), f(g0 == 2, u), f(o == 2, u), f(o == 1, u), f((o == 1) & d["twin"], u), f(o == 4, u), f((o == 1) | (o == 2), u & ~d["twin"]), (~np.isnan(by_signer(d, o, u))).sum(), len(set(d["clip"][u]))))
    m = (d["size"] >= 250) & (d["k"] == 3) & (d["group"] == 2); c = collections.Counter(zip(d["truth"][m & (o == 1)], d["best"][m & (o == 1)])); print("personal, 250 and up:", c.most_common(30)); c = collections.Counter(zip(d["truth"][m & (o == 2)], d["top"][m & (o == 2)])); print("general:", c.most_common(20)); print(collections.Counter(d["truth"][m]).most_common())
