"""Limits for F that keep A's error rates.   python strict.py OUT.json DEV_TRIALS:ANSWERS,ANSWERS ... -- TEST_TRIALS:ANSWERS,...
Chosen on development signers (10, 25, 50 and 100 signs): most taught signs right while never-met signs get no more wrong words than with A, and untaught known words
are right as often as with A, up to one point. Then read off, not chosen, on the test."""
from score5 import *
F = "v31-v4l-adapt5"; SIZES = (10, 25, 50, 100)


def load(spec):
    plan, files = spec.split(":"); P = json.load(open(plan)); D = Data(P["cache"]); systems, lim, T = tables(P, D, files.split(",")); out = {}
    for n in SIZES:
        S, L, G, rej, *_, own, cur = T[n]; a, f = systems.index("v31-adapt31"), systems.index(F); row = {}
        for name, m, c in (("right", G == 0, (0,)), ("wrong taught", G == 0, (1, 2)), ("known", G == 1, (0,)), ("known wrong", G == 1, (1, 2)), ("never", (G == 2) & ~rej, (1, 2)), ("asked", (G == 2) & ~rej, (4,))):
            v = np.concatenate([np.isin(own[m][:, [a, f]], c), np.isin(cur[m][:, f - 1], c).reshape(m.sum(), -1)], 1); row[name] = np.mean([v[S[m] == s].mean(0) for s in sorted(set(S[m]))], 0) * 100
        out[n] = row
    return lim, out


if __name__ == "__main__":
    k = sys.argv.index("--"); dev = [load(x) for x in sys.argv[2:k]]; lim = dev[0][0]; grid = [(s, g) for s in lim["suggest"] for g in lim["general"]]; mean = lambda name: np.mean([o[n][name] for _, o in dev for n in SIZES], 0)
    R, K, W = mean("right"), mean("known"), mean("never"); ok = (W[2:] <= W[0]) & (K[2:] >= K[0] - 1); i = int(np.where(ok, R[2:], -1).argmax()); print("chosen", grid[i], "development: A", [round(x[0], 1) for x in (R, K, W)], "own limits", [round(x[1], 1) for x in (R, K, W)], "strict", [round(x[2 + i], 1) for x in (R, K, W)])
    res = dict(limits=dict(suggest=grid[i][0], general=grid[i][1]), test={})
    for n, row in load(sys.argv[k + 1])[1].items(): res["test"][n] = {what: {m: round(float(v[j]), 1) for m, v in row.items()} for what, j in (("A", 0), ("F", 1), ("F, strict", 2 + i))}; print(n, res["test"][n])
    json.dump(res, open(sys.argv[1], "w"), indent=1)
