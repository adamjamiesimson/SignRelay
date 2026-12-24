"""Does a second opinion on the general word help?   python second.py EXAMPLES
Both networks run in configuration F. Here the second one may also doubt the general word. V3.1 stays the only one that proposes words."""
from systems import *
WORD = ["w_same", "w_g", "w_pcos"]; TWO = ["o_sim", "o_next", "o_same", "o_general"]
if __name__ == "__main__":
    k = int(sys.argv[1]); V30, V3, M = Set("t30", (k,)), Set("t3", (k,)), Set("t4", (k,), "t3"); M.d["g_same"] = M.d["g"] * M.d["w_same"]
    r = M.d; g = (r["hide"] == 0) & (r["size"] == 25) & (r["next"] <= 1); print("V3.1 accepts a word for never-met signs: %.1f %%; V4 L says the same word: %.1f %%. Known words right: %.1f, %.1f" % tuple(100 * x for x in ((r["accepted"][g & (r["group"] == 2)]).mean(), (r["accepted"] & (r["w_same"] > 0))[g & (r["group"] == 2)].mean(), (r["accepted"] & r["_top"])[g & (r["group"] == 1)].mean(), (r["accepted"] & r["_top"] & (r["w_same"] > 0))[g & (r["group"] == 1)].mean())))
    every = np.ones(len(M.w), bool); F = lambda c: (M, *M.cross_from(c, every))
    compare({"A": (V30, *v31(V30.d)), "B": (V3, *V3.cross_from(E42, every)), "F 4.2": F(E42), "F 4.2 + V4 L's word": F(E42 + WORD), "F 4.2 + V4 L's word, V3.1's g": F(E42 + WORD + ["g", "g_same"]), "all + both similarities": F(E42 + WORD + ["g", "g_same"] + TWO)}, k)
