"""What people would see at different limits, everything fitted on other signers.   python points.py TRIALS"""
import sys
from fast import *
COLS = SETS["3.1's evidence"] + ["logn", "logn_sim", "logn_next", "density"]


def line(R, i): t, k, u = R[i]; return "%5.1f %4.1f %4.1f | %5.1f %4.1f | %4.1f %4.1f" % (t[0], t[3] + t[4], t[1] + t[2], k[0], k[1] + k[2], u[1] + u[2], u[4])
def show(B, own, other, limits, k=3, sizes=(10, 25, 50, 100, 250), twin=(.8, .1)):
    rows = np.flatnonzero(B.d["k"] == k); d = {a: v[rows] for a, v in B.d.items()}; c, w = B.cells(rows); R = rates(outcome(d, own[rows], other[rows], *limits, twin=twin), c, w)
    for n in sizes: print("   %3d " % n, line(R, SIZES.index(n)))


if __name__ == "__main__":
    B = Bench(sys.argv[1], (3,)); a, b = v31(B.d); print("taught: right asked wrong | known: right wrong | unknown: wrong pointless-question"); print("3.1 as shipped"); show(B, a, b, (.82, .6, .62), twin=(9, 0)); a, b = B.cross(COLS)
    for lim in ((.82, .6, .62), (.75, .6, .62), (.75, .7, .62), (.7, .7, .6), (.65, .7, .6), (.6, .7, .6), (.6, .6, .6), (.55, .6, .55), (.5, .6, .5)): print(lim); show(B, a, b, lim)
    print("without the rule for one movement with two names", (.7, .7, .6)); show(B, a, b, (.7, .7, .6), twin=(9, 0))
