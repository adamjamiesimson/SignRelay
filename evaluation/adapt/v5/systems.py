"""The configurations of Sprint 11 on the same development trials.   python systems.py EXAMPLES [HIDDEN]
A V3.1 + 3.1  B V3.1 + 4.2  C V4 L + 3.1's evidence, refitted  D V4 L + 4.2's evidence, refitted  F V3.1's words + V4 L's personal matching.
Every signer is scored with numbers fitted on the others. The bar for general words is set for each system so that all of them get the same
share of untaught known words right as A. Unknown signs that the networks were trained to reject are left out."""
import os, sys
sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "v4"))
from honest import *
BASE = os.environ.get("S11", "/home/user/data/s11"); HID = ("0", ".5", ".9"); STEPS = np.r_[np.arange(.02, .9, .03), .92, .94, .96, .97, .98, .99, .995]; E31, E42 = SETS["3.1's evidence"], OPTIONS["similarities"]
GENERAL_COLS = ["top", "g", "pu", "pcos", "margin", "accepted"]


class Set(Mixed):
    def __init__(s, folder, ks, words=None, hides=HID):
        parts = []
        for k in ks:
            for h in hides:
                d = dict(np.load(f"{BASE}/{folder}/tH{k}-{h}.npz", allow_pickle=True))
                if words:
                    v = np.load(f"{BASE}/{words}/tH{k}-{h}.npz", allow_pickle=True); assert (v["clip"] == d["clip"]).all() and (v["turn"] == d["turn"]).all()
                    d["w_same"] = (d["top"] == v["top"]) * 1.; d["w_g"] = d["w_same"] * d["g"]; d["w_pcos"] = d["w_same"] * d["pcos"]; d["w_own"] = (d["top"] == d["best"]) * 1.; d["w_ok"] = d["w_same"] * d["accepted"]
                    for c in GENERAL_COLS: d[c] = v[c]
                    d["agree"] = (d["top"] == d["best"]) * 1.; d["o_sim"], d["o_next"], d["o_same"], d["o_general"] = v["sim"], v["next"], (v["best"] == d["best"]) * 1., v["general"]
                parts.append(d)
        d = {a: np.concatenate([p[a] for p in parts]) for a in parts[0]}; m = ~d["rejected"]; d = {a: v[m] for a, v in d.items()}
        s.d = derive(d); s.F = folds(np.unique(d["signer"])); s.names, s.sig = np.unique(d["signer"], return_inverse=True); s.w = np.zeros(len(d["sim"]))
        for h in np.unique(d["hide"]): m = np.flatnonzero(d["hide"] == h); s.w[m] = weight({a: d[a][m] for a in ("signer", "size", "k", "group")})


def per_signer(B, own, other, m, suggest, general, ask=2., option=.15, twin=(.8, .1)):
    """[size, group, signer, outcome] shares in %."""
    r = np.flatnonzero(m); d = {a: B.d[a][r] for a in ("_top", "_best", "_second", "pair", "next", "accepted", "agree", "second", "truth", "group")}; o = outcome(d, own[r], other[r], suggest, general, ask, option, twin); S = len(B.names)
    c = ((np.searchsorted(SIZES, B.d["size"][r]) * 3 + d["group"]) * S + B.sig[r]) * 6 + o; n = np.bincount(c, minlength=7 * 3 * S * 6).reshape(7, 3, S, 6).astype(float); t = n.sum(-1, keepdims=True); return np.where(t >= 8, 100 * n / np.maximum(t, 1), np.nan)


def bar(B, own, other, m, target):
    """Bar for general words, per size, that keeps `target` of the known words right."""
    G = np.arange(.04, .98, .03); K = np.array([np.nanmean(per_signer(B, own, other, m, .6, g)[:, 1, :, 0], 1) for g in G]); return G[np.nanargmin(np.abs(K - target), 0)] if np.isfinite(K).all() else np.array([G[np.nanargmin(np.abs(K[:, i] - target[i]))] if np.isfinite(K[:, i]).any() else .6 for i in range(7)])


def swept(B, own, other, m, target):
    """[step, size, group, signer, outcome] with the bar for general words fixed per size."""
    b = bar(B, own, other, m, target); G = {g: np.array([per_signer(B, own, other, m, s, g) for s in STEPS]) for g in set(b)}; return np.stack([G[g][:, i] for i, g in enumerate(b)], 1), b


def cross(x, y, at): o = np.argsort(x, kind="stable"); return np.interp(at, x[o], y[o], left=np.nan, right=np.nan)


def matched(C, R, i, who=None):
    """C: a system's sweep, R: the reference at its own limits. Taught right at the reference's share of unknown signs wrong; unknown signs wrong at its share of taught right."""
    ok = np.flatnonzero(np.isfinite(R[i, 0, :, 0]) & np.isfinite(R[i, 2, :, 0])); ok = ok if who is None else ok[who]; f = lambda X, g, o: sum(X[..., i, g, ok, c] for c in o).mean(-1); t, u = f(C, 0, (0,)), f(C, 2, (1, 2)); T, U = f(R, 0, (0,)), f(R, 2, (1, 2)); return cross(u, t, U) - T, cross(t, u, T) - U, T, U


def compare(S, k, sizes=(5, 10, 25, 50, 100, 250), hides=(0, .5, .9), limits=(.82, .60, .62)):
    """S: {name: (Set, own, other)}. The first system is the reference, at its own limits. The others keep as many known words right as it does."""
    rng = np.random.default_rng(1); first = next(iter(S)); out = {}
    for h in hides:
        for n, (B, own, other) in S.items():
            m = (B.d["k"] == k) & (B.d["hide"] == h); line = []
            if n == first: R = per_signer(B, own, other, m, *limits, twin=(9, 0)); target = np.nan_to_num(np.nanmean(R[:, 1, :, 0], 1), nan=60)
            C = swept(B, own, other, m, target)[0]
            for z in sizes:
                i = SIZES.index(z); N = (np.isfinite(R[i, 0, :, 0]) & np.isfinite(R[i, 2, :, 0])).sum()
                if N < 2: continue
                a = matched(C, R, i); b = np.array([matched(C, R, i, w)[:2] for w in rng.integers(0, N, (300, N))]); q = np.nanpercentile(b, [2.5, 97.5], axis=0); out[n, h, z] = dict(right=a[0], right_ci=q[:, 0], wrong=a[1], wrong_ci=q[:, 1], signers=int(N)); star = lambda j: "*" if q[0, j] > 0 or q[1, j] < 0 else " "
                line.append("%5.1f %5.1f " % a[2:] if n == first else "%+5.1f%s%+5.1f%s" % (a[0], star(0), a[1], star(1)))
            print(f"hidden {h:.1f} {n:34s}", " | ".join(line), flush=True)
    return out


def main(k):
    V3, V30, V4, V40, M, M0 = Set("t3", (k,)), Set("t30", (k,)), Set("t4", (k,)), Set("t40", (k,)), Set("t4", (k,), "t3"), Set("t40", (k,), "t30"); every = lambda B: np.ones(len(B.w), bool); fit_ = lambda B, c: (B, *B.cross_from(c, every(B)))
    TWO = ["o_sim", "o_next", "o_same", "o_general"]
    return compare({"A  V3.1 + 3.1 as shipped": (V30, *v31(V30.d)), "A' V3.1 + 3.1's evidence refitted": fit_(V30, E31), "B  V3.1 + 4.2": fit_(V3, E42), "C  V4 L + 3.1's evidence": fit_(V40, E31), "D  V4 L + 4.2's evidence": fit_(V4, E42),
                    "F  words V3.1, personal V4 L, 3.1": fit_(M0, E31), "F  words V3.1, personal V4 L, 4.2": fit_(M, E42), "F+ both models' similarities": fit_(M, E42 + TWO)}, k)


if __name__ == "__main__": print("at 5 | 10 | 25 | 50 | 100 | 250 signs. A: taught right, never-met signs wrong, at its own limits. Others: taught right at the same share wrong, share wrong at the same taught right, as differences. * interval excludes 0"); main(int(sys.argv[1]))
