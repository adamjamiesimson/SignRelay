"""Learning curves over repeated corrections. (Priority 5)   python cycles.py PREFIX
Everyone starts with one take per sign. Each cycle uses every sign once more, in recorded order, and learns by a policy."""
import collections, sys
import numpy as np
from teaching import C, X, G, setup, mean, weighted

WRONG_LABEL = .1
start_threshold = {}


def level():
    """One matching threshold per signer from the others' unknown clips, with 3 takes per sign."""
    U = {s: (X[s][setup(s)[3]] @ np.array([mean(X[s][setup(s)[0][l][:3]]) for l in setup(s)[2]]).T).max(1) for s in C.signers}
    return {s: np.quantile(np.concatenate([U[o] for o in C.signers if o != s]), .96) for s in C.signers}


def run(s, t, learn, mislabel=0., check=False, skip=None, cap=None, combine=mean, seed=0):
    pool, tests, labels, unknown = setup(s); rng = np.random.default_rng(seed); have = {l: [pool[l][0]] for l in labels}; curve, count = [], collections.Counter()
    q = [i for l in labels for i in tests[l]]; truth = np.array([C.label[i] for i in q]); first = None
    for cycle in range(10):
        P = np.array([combine(X[s][have[l]]) for l in labels])
        if cycle:
            for l in labels:
                if cycle >= len(pool[l]): continue
                i = pool[l][cycle]; z = X[s][i]; S = P @ z; right = labels[S.argmax()] == l and S.max() > t
                if learn == "corrections" and right: continue
                target = l
                if rng.random() < mislabel: target = labels[int(rng.integers(len(labels)))]
                n = labels.index(target); wrong = target != l; count["approved"] += 1; count["mislabelled"] += wrong
                if check and np.delete(S, n).max() - S[n] > WRONG_LABEL and len(have[target]) > 1: count["questioned, was wrong" if wrong else "questioned, was right"] += 1; continue
                if skip and S[n] > skip: count["skipped as redundant"] += 1; continue
                have[target].append(i)
                if cap and len(have[target]) > cap:  # forget the take that the others represent best
                    Z = X[s][have[target]]; have[target].pop(int(np.argmax((Z @ Z.T).sum(1)))); count["rotated out"] += 1
            P = np.array([combine(X[s][have[l]]) for l in labels])
        A = X[s][q] @ P.T; b = np.array(labels)[A.argmax(1)]; m = A.max(1) > t; ok = m & (b == truth); first = ok if first is None else first
        u = (X[s][unknown] @ P.T).max(1) > t; curve.append([100 * ok.mean(), 100 * (m & ~ok).mean(), 100 * u.mean() if len(u) > 15 else np.nan, np.mean([len(v) for v in have.values()]), 100 * (first & ~ok).mean()])
    return np.array(curve), count


if __name__ == "__main__":
    t = level(); print("cycle:".ljust(44), "0     1     3     5     9   | at the end: wrong, unknown matched, examples per sign, right at first but lost")
    for name, o in {"corrections only": dict(learn="corrections"), "every approved take": dict(learn="all"), "corrections, skip near copies (0.85)": dict(learn="corrections", skip=.85), "every take, skip near copies (0.85)": dict(learn="all", skip=.85), "every take, at most 5 varied": dict(learn="all", cap=5),
                    "corrections, outlier weighting": dict(learn="corrections", combine=weighted), "corrections, checked": dict(learn="corrections", check=True), "20 % wrong labels": dict(learn="corrections", mislabel=.2), "20 % wrong labels, outlier weighting": dict(learn="corrections", mislabel=.2, combine=weighted),
                    "20 % wrong labels, checked": dict(learn="corrections", mislabel=.2, check=True), "every take, 20 % wrong labels": dict(learn="all", mislabel=.2), "every take, 20 % wrong labels, checked": dict(learn="all", mislabel=.2, check=True)}.items():
        R = [run(s, t[s], seed=k, **o) for s in C.signers for k in (range(4) if o.get("mislabel") else [0])]; m = np.nanmean([r[0] for r in R], 0); c = sum((r[1] for r in R), collections.Counter())
        print(f"{name:44s} " + " ".join(f"{m[i, 0]:5.1f}" for i in (0, 1, 3, 5, 9)) + f"  | {m[9, 1]:4.1f} {m[9, 2]:5.1f} {m[9, 3]:5.2f} {m[9, 4]:4.1f}   {dict(c)}", flush=True)
