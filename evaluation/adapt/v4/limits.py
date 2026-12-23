"""Choosing how careful to be, on development signers.   python limits.py TRIALS
3.1 is matched at the same share of taught signs right (first block) and compared at every candidate limit (second).
Rule, fixed before the last fit: the highest limit for suggesting, in steps of 0.05, at which at least as many taught signs are right as with 3.1 at
10, 25 and 50 signs, and at most 3 points fewer at 100. Coverage comes first; what is left of the gain goes into fewer wrong words."""
import sys
from points import *

if __name__ == "__main__":
    B = Bench(sys.argv[1], (3,)); a, b = B.cross(COLS); x, y = v31(B.d); rows = np.flatnonzero(B.d["k"] == 3); d = {q: v[rows] for q, v in B.d.items()}; c, w = B.cells(rows); S = (10, 25, 50, 100, 250)
    get = lambda p, q, lim, tw=(.8, .1): rates(outcome(d, p[rows], q[rows], *lim, twin=tw), c, w)
    row = lambda R: " | ".join("%4.1f %4.1f %4.1f %4.1f" % (R[i][0, 0], R[i][0, 1] + R[i][0, 2], R[i][2, 1] + R[i][2, 2], R[i][2, 4]) for i in map(SIZES.index, S))
    print("taught right, taught wrong, unknown wrong, unknown pointless question, at 10 | 25 | 50 | 100 | 250\n3.1            ", row(get(x, y, (.82, .6, .62), (9, 0))))
    old = get(x, y, (.82, .6, .62), (9, 0)); right = lambda R: np.array([R[SIZES.index(n)][0, 0] for n in S]); ok = [s for s in np.arange(.45, .96, .05) if (right(get(a, b, (s, .6, max(.6, s)))) - right(old) >= [0, 0, 0, -3, -np.inf]).all()]
    print("by the rule: %.2f" % max(ok))
    for s in (.45, .5, .55, .6, .65, .7):
        for g in (.5, .6):
            for ask in (.6, .7): print("%.2f %.2f %.2f" % (s, g, max(ask, s)), row(get(a, b, (s, g, max(ask, s)))))
