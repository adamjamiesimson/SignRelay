"""Taught signs suggested correctly at the same cost in unknown signs.   python compare.py space|evidence"""
import sys
from fast import *
BASE = SETS["3.1's evidence"]; ALL = SETS["+ size, neighbourhood, k"]; G = "/home/user/data/c4/t%s.npz"


def show(name, R): print(f"{name:34s}", " | ".join(" ".join("%5.1f" % at(R, n, x) for x in (10, 12, 15)) for n in (10, 25, 50, 100, 250)), flush=True)


if __name__ == "__main__":
    print("unknown signs given a wrong word: 10 / 12 / 15 %   | sizes 10 | 25 | 50 | 100 | 250")
    if sys.argv[1] == "space":
        for x, label in (("A", "3.1's sign averages"), ("B", "+ general word as example"), ("C", "+ own variation")):
            B = Bench(G % x, (3,)); 
            if x == "A": show("3.1 as shipped", curve(B, *v31(B.d), 3))
            show(label, curve(B, *B.cross(ALL), 3))
    else:
        B = Bench(G % "B", (3,)); S = ["logn", "logn_sim", "logn_next"]
        for name, cols in {"3.1's evidence": BASE, "+ size": BASE + S, "+ neighbourhood": BASE + ["word10", "density", "sign10"], "+ word10": BASE + ["word10"], "+ density": BASE + ["density"], "+ sign10": BASE + ["sign10"], "+ size, word10": BASE + S + ["word10"], "+ size, density": BASE + S + ["density"], "+ size, sign10": BASE + S + ["sign10"], "+ size, neighbourhood": BASE + S + ["word10", "density", "sign10"], "+ logn, neighbourhood": BASE + ["logn", "word10", "density", "sign10"]}.items(): show(name, curve(B, *B.cross(cols), 3))
