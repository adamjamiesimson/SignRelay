"""Do extra examples help to tell similar signs apart, and of which sign? (Priority 4)   python similar.py PREFIX
Needs many takes per sign (sprint 3's development signers have ten). Each sign's rival is the taught sign it is closest to."""
import sys
import numpy as np
from data import Cohort, unit
import representations
from whitening import apply, low_rank

C = Cohort(sys.argv[1]); representations.C, representations.E = C, C.emb; rng = np.random.default_rng(1); R = {}
plans = {"3 takes of each": (0, 0), "2 more of the sign": (2, 0), "2 more of its rival": (0, 2), "1 more of each": (1, 1), "2 more of each": (2, 2)}
for s in C.signers:
    X = apply(C.emb, low_rank(representations.within_class([o for o in C.signers if o != s]), .05, 32)); pool, tests = C.pools(s)
    names = [n for n in pool if len(pool[n]) >= 5 and tests[n]]
    for turn in range(12):
        order = {n: list(rng.permutation(pool[n])) for n in names}; P = unit(np.array([X[order[n][:3]].mean(0) for n in names])); near = P @ P.T - 2 * np.eye(len(P)); rival = near.argmax(1); closeness = near.max(1); cut = np.quantile(closeness, .75)
        for a, n in enumerate(names):
            b = rival[a]; group = "closest quarter" if closeness[a] >= cut else "other signs"
            for plan, (own, other) in plans.items():
                Q = P.copy(); Q[a] = unit(X[order[n][:3 + own]].mean(0)); Q[b] = unit(X[order[names[b]][:3 + other]].mean(0))
                for who, target in ((n, a), (names[b], b)): R.setdefault((group, plan, "itself" if who == n else "its rival"), {}).setdefault(s, []).extend((Q @ X[i]).argmax() == target for i in tests[who])
for group in ("closest quarter", "other signs"):
    print(group)
    for plan in plans: print(f"  {plan:22s}", "   ".join(f"{w} right {100 * np.mean([np.mean(v) for v in R[group, plan, w].values()]):.1f} %" for w in ("itself", "its rival")))
