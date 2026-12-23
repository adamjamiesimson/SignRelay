"""The limits of 4.2, on development signers only.   python limits42.py EXAMPLES
The rule of limits.py, applied to every share of hidden words: the highest limit for suggesting at which at least as many taught signs are right as with
3.1 at 10, 25 and 50 signs, and at most 3 points fewer at 100. Unknown signs are only ones V3.1 never met.
The limit for general words, 0.55, is the highest step of 0.05 that keeps 93 % of V3.1's right words at every size (`bars` in honest.py)."""
import sys
from honest import *
CHOSEN = OPTIONS["similarities"]; S = (10, 25, 50, 100, 250)

if __name__ == "__main__":
    k = int(sys.argv[1]); B = Mixed((1, 3)); x, y = v31(B.d); a, b = B.cross_from(CHOSEN, np.ones(len(B.w), bool)); print(f"{k} example(s): taught right, taught wrong, unknown wrong, unknown pointless question, at 10 | 25 | 50 | 100 | 250")
    def get(own, other, lim, h, tw=(.8, .1)): P, m = B.part(h, k); r = np.arange(m.sum()); c, w = P.cells(r); return rates(outcome(P.d, own[m], other[m], *lim, twin=tw), c, w)
    right = lambda R: np.array([R[SIZES.index(n)][0, 0] for n in S]); row = lambda R: " | ".join("%4.1f %4.1f %4.1f %4.1f" % (R[i][0, 0], R[i][0, 1] + R[i][0, 2], R[i][2, 1] + R[i][2, 2], R[i][2, 4]) for i in map(SIZES.index, S)); mean = lambda f: np.mean([f(h) for h in (0, .5, .9)], 0)
    for h in (0, .5, .9):
        old = get(x, y, (.82, .6, .62), h, (9, 0)); ok = [s for s in np.arange(.3, .96, .05) if (right(get(a, b, (s, .55, max(.6, s)), h)) - right(old) >= [0, 0, 0, -3, -np.inf]).all()]
        print(f"hidden {h}: by the rule {max(ok) if ok else 0:.2f}\n  3.1  0.82 ", row(old))
        for s in (.45, .5, .55, .6, .65): print("  4.2  %.2f " % s, row(get(a, b, (s, .55, max(.6, s)), h)))
