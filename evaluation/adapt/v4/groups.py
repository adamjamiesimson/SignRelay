"""Does the lead over signs that are not near-copies improve the whole decision?   python groups.py TRIALS EXAMPLES
Right taught signs when 10 / 12 / 15 % of unknown signs get a wrong word, at 10 | 25 | 50 | 100 | 250 signs, keeping the same share of known words."""
import sys
from fair import *

if __name__ == "__main__":
    k = int(sys.argv[2]); B = Bench(sys.argv[1], (k,)); B.d["logn_out"] = B.d["logn"] * B.d["nextout"]
    for name, cols in {"4.0": COLS, "+ lead outside the group": COLS + ["nextout"], "+ and size of the group": COLS + ["nextout", "many"], "lead outside in place of lead": [{"next": "nextout", "logn_next": "logn_out"}.get(c, c) for c in COLS] + ["many"]}.items():
        a, b = B.cross(cols); g = bars(B, a, b, k); show(f"{name}, bar {g:.2f}", curve(B, a, b, k, general=g))
