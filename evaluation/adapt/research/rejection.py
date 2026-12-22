"""Two more ways to reject unknown signs, against the joint model. (Priority 1)   python rejection.py PREFIX

conformal   The threshold is the quantile that keeps `alpha` of the other signers' unknown signs out. Its promise holds when
            recordings are exchangeable. People are not, so what matters is the rate for each left-out signer.
negatives   Averages of unknown signs by the *other* signers act as extra "something else" signs. The tested sign itself is
            always removed from the bank, or the experiment would only show that it had been taught."""
import collections, sys
import numpy as np
import joint
from joint import FEATURES, fit, trials
from data import auc, unit
import representations
from whitening import apply, low_rank

C = joint.C; d = trials((20,), (1, 3), repeats=2); t, u = d["group"] == "taught", d["group"] == "unknown"; right = d["best"] == d["truth"]
print(len(t), "trials,", len(set(d["clip"][u])), "unknown recordings,", len({C.label[i] for i in d["clip"][u]}), "unknown signs")

# Similarity to the closest negative, computed with a space fitted without the scored signer.
near = np.full(len(t), np.nan)
for s in C.signers:
    X = apply(C.emb, low_rank(representations.within_class([o for o in C.signers if o != s]), .05, 64)); by = collections.defaultdict(list)
    for o in C.signers:
        if o != s:
            for i in C.of[o]:
                if not C.known[i]: by[C.label[i]].append(i)
    names = [n for n in by if len(by[n]) >= 3]; N = unit(np.array([X[by[n]].mean(0) for n in names])); m = np.flatnonzero(d["signer"] == s); S = X[d["clip"][m]] @ N.T
    for a, n in enumerate(names):  # neither the tested sign nor the taught sign may stand against itself
        S[np.array([n == C.label[i] for i in d["clip"][m]]) | (d["best"][m] == n), a] = -1
    near[m] = S.max(1)
    print(f"  {s}: {len(names)} negative signs")
d["negative"] = d["sim"] - near

for name, cols in {"joint": FEATURES, "joint + negatives": FEATURES + ["negative"]}.items():
    score = np.zeros(len(t))
    for s in C.signers: m = d["signer"] != s; score[~m] = fit(d, m, cols)(d)[~m, 0]
    print(f"\n{name}: AUC of a right match against unknown signs {auc(score[t & right], score[u]):.4f}")
    for alpha in (.02, .05, .1):
        got, hit = [], []
        for s in C.signers:
            o, me = u & (d["signer"] != s), d["signer"] == s; n = o.sum()
            limit = np.sort(score[o])[min(n - 1, int(np.ceil((n + 1) * (1 - alpha))) - 1)]
            got.append(100 * (score[u & me] > limit).mean()); hit.append(100 * ((score[t & me] > limit) & right[t & me]).mean())
        print(f"  conformal, {100 * alpha:.0f} % promised: unknown signs matched {np.nanmean(got):.1f} % on average, per signer {np.round(got, 1)}   taught right {np.nanmean(hit):.1f} %")
