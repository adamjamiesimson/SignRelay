"""Embeddings compared on the same trials.   python compare.py NAME=CACHE:MODEL_DIR ...
Taught signs right, and right when 5 % (10 %) of signs that were not taught may match, for each size and number of examples.
Every matching space is fitted on the other signers. Intervals resample signers; the last columns compare with the first system."""
import subprocess, sys, json, os
if len(sys.argv) > 1 and "=" in sys.argv[1]:
    out = []
    env = lambda s: dict(os.environ, ADAPT_CACHE=s.split("=")[1].split(":")[0], ADAPT_MODEL=s.split("=")[1].split(":")[1], OMP_NUM_THREADS="1")
    ps = [subprocess.Popen([sys.executable, __file__, "one"], env=env(s), stdout=subprocess.PIPE, text=True) for s in sys.argv[1:]]
    R = {s.split("=")[0]: json.loads(p.communicate()[0].splitlines()[-1]) for s, p in zip(sys.argv[1:], ps)}
    import numpy as np
    rng = np.random.default_rng(0); first = next(iter(R))
    for cell in R[first]:
        a = np.array([R[first][cell][s] for s in R[first][cell]]); w = rng.integers(0, len(a), (4000, len(a)))
        for n in R:
            b = np.array([R[n][cell][s] for s in R[first][cell]]); d = b - a; ci = np.quantile(d[w].mean(1), [.025, .975], axis=0)
            print(f"{cell:14s} {len(a):2d} signers {n:12s}", "  ".join(f"{t} {b[:, i].mean():5.1f}" + ("" if n == first else f" ({d[:, i].mean():+.1f} [{ci[0, i]:+.1f}, {ci[1, i]:+.1f}])") for i, t in ((0, "right first"), (2, "at 5 %"), (3, "at 10 %"))))
    sys.exit()
sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "v4"))
from spaces import *

if __name__ == "__main__":
    F = folds(D.signers); fold = {s: i for i, f in enumerate(F) for s in f}; X = [unit(E @ low_rank(scatter([s for s in D.signers if s not in f])[0], .05, 32)) for f in F]; R = {}
    for k, size, rep in ((3, 10, 6), (3, 25, 4), (3, 100, 3), (3, 250, 2), (1, 25, 4), (1, 100, 3)):
        per = {}
        for s in D.signers:
            v = [detection(X[fold[s]][q] @ unit(X[fold[s]][ex].mean(1)).T, t) for _, ex, q, t in D.draws(s, size, k, rep)]
            if v: per[s] = [float(x) for x in np.nanmean(v, 0)]
        R[f"{size} x {k}"] = per
    print(json.dumps(R))
