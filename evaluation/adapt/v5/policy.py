"""The Adapt 5 policy: where to suggest, ask or stay silent.   python policy.py EXAMPLES...
The evidence is 4.2's. Limits are chosen the same way for each model, so that a better policy is not credited to a better model:
at most as many never-met signs wrong as 3.1, at least as many untaught known words right, at most PRICE as many pointless questions, and then
the most taught signs that are right or among the answers offered (an offered answer counts .6, because the person still has to tap).
Chosen on the other signers for every signer, over all sizes and shares of hidden words."""
from systems import *
PRICE = .6; GRID = dict(suggest=np.arange(.4, .86, .05), general=np.arange(.4, .76, .05), ask=np.arange(.3, .71, .05)); OPTION = .15; USE = (10, 25, 50, 100, 250)


def table(B, own, other, ks, limits, twin=(.8, .1), option=OPTION): return np.array([[per_signer(B, own, other, (B.d["k"] == k) & (B.d["hide"] == h), *limits, option=option, twin=twin) for h in (0, .5, .9)] for k in ks])      # [k, hide, size, group, signer, outcome]
def numbers(T, who):
    """[size, 6]: taught right, offered, wrong, known right, never-met wrong, pointless question. Mean over examples, hidden shares and signers."""
    T = T[..., who, :]; f = lambda g, o: np.nanmean(T[:, :, :, g][..., o].sum(-1), (0, 1, 3)); return np.stack([f(0, [0]), f(0, [3]), f(0, [1, 2]), f(1, [0]), f(2, [1, 2]), f(2, [4])], -1)


def choose(G, R, who, sizes):
    best = None; r = numbers(R, who)[sizes]
    for lim, T in G.items():
        n = numbers(T, who)[sizes]; m = n.mean(0) - r.mean(0); v = m[0] + .6 * m[1] - 5 * max(0, m[4]) - 3 * max(0, -m[3]) - 3 * max(0, n[:, 5].mean() - PRICE * r[:, 5].mean()) - 5 * max(0, m[2] - .5)
        if best is None or v > best[0]: best = (v, lim)
    return best[1]


def show(name, T, ks, sizes):
    for j, k in enumerate(ks): n = numbers(T[j:j + 1], np.arange(T.shape[-2])); print(f"{name:26s} {k} ex", " | ".join("%4.1f %4.1f %4.1f  %4.1f  %4.1f %4.1f" % tuple(n[i]) for i in sizes), flush=True)


if __name__ == "__main__":
    ks = tuple(map(int, sys.argv[1:])) or (3, 1); warnings.filterwarnings("ignore"); sizes = [SIZES.index(n) for n in USE]; V30, V3, M = Set("t30", ks), Set("t3", ks), Set("t4", ks, "t3"); V4 = Set("t4", ks); every = np.ones(len(M.w), bool); R = table(V30, *v31(V30.d), ks, (.82, .6, .62), twin=(9, 0))
    print("at", USE, "signs: taught right, offered, wrong; untaught known word right; never-met wrong, pointless question"); show("A  3.1 as shipped", R, ks, sizes)
    for name, B in (("V3.1 + new policy (A+)", V3), ("V4 L + new policy", V4), ("F + new policy (E)", M)):
        own, other = B.cross_from(E42, every); show("   4.2's limits", table(B, own, other, ks, (.5, .55, .6)), ks, sizes); G = {l: table(B, own, other, ks, l) for l in itertools.product(*GRID.values()) if l[2] <= l[0] + .101}; T = np.full_like(R, np.nan); picked = []
        for f in B.F: o = np.flatnonzero(np.isin(B.names, f)); lim = choose(G, R, np.setdiff1d(np.arange(len(B.names)), o), sizes); T[..., o, :] = G[lim][..., o, :]; picked.append(tuple(round(float(x), 2) for x in lim))
        show(name, T, ks, sizes); print("    limits by fold", picked, " all signers", [round(float(x), 2) for x in choose(G, R, np.arange(len(B.names)), sizes)])
