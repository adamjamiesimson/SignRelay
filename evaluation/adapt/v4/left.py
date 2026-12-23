"""Where the remaining wrong suggestions on unknown signs come from, at the chosen limits.   python left.py TRIALS"""
import sys
from points import *
B = Bench(sys.argv[1], (3,)); a, b = B.cross(COLS); d = B.d; o = outcome(d, a, b, .7, .6, .6); c, w = B.cells(np.arange(len(a))); u = d["group"] == 2; v1 = d["accepted"]
print("signs | wrong: V3.1's word, V3.1 alone | wrong: a personal sign, of which the same sign under another name | unknown without such pairs: wrong; taught without such pairs: right asked wrong")
_, wn = B.cells(np.arange(len(a)), ~d["twin"] & ~(d["mate"] & (d["group"] == 0)))
for n in (10, 25, 50, 100, 250): m = u & (d["size"] == n); t = (d["group"] == 0) & (d["size"] == n); s = lambda q, W=w: 100 * W[q].sum(); print("%4d | %4.1f %4.1f | %4.1f %4.1f | %4.1f; %4.1f %4.1f %4.1f" % (n, s(m & (o == 2)), s(m & v1), s(m & (o == 1)), s(m & (o == 1) & d["twin"]), s(m & np.isin(o, (1, 2)), wn), s(t & (o == 0), wn), s(t & np.isin(o, (3, 4)), wn), s(t & np.isin(o, (1, 2)), wn)))
