"""Telling a wrong label from natural variation. (Priorities 4 and 5)   python wrong_label.py PREFIX
Each genuine take, and each take planted from another sign, is compared with the sign's other takes and with everything else."""
import sys
import numpy as np
from teaching import C, X, G, CLASS, setup, rivals, mean
from data import auc


def features(s, l, labels, pool, take, rest):
    """Agreement with the other takes; closeness to the best other personal sign and to the best other word; spread of the others."""
    z = X[s][take]; own = float(z @ mean(X[s][rest])); others = [o for o in labels if o != l]
    personal = np.array([z @ mean(X[s][[i for i in pool[o][:3] if i != take]]) for o in others]); word = z @ np.delete(G[s], [CLASS[l]] if l in CLASS else [], 0).T
    return own, personal.max(), word.max(), int(C.accepted[take] is not None and C.accepted[take] != l)


def rows(k, seed):
    rng = np.random.default_rng(seed); good, bad = [], []
    for s in C.signers:
        pool, _, labels, _ = setup(s)
        for l in labels:
            for _ in range(3):
                e = list(rng.permutation(pool[l])[:k]); good.append(features(s, l, labels, pool, e[0], e[1:]))
                o = labels[int(rng.integers(len(labels)))]
                if o != l: bad.append(features(s, l, labels, pool, int(rng.choice(pool[o][3:])), e[1:]))
    return np.array(good), np.array(bad)


for k in (2, 3, 5):
    g, b = rows(k, 1); print(f"{k - 1} other take(s): genuine {len(g)}, planted {len(b)}")
    for name, f in {"low agreement": lambda a: -a[:, 0], "closer to another taught sign": lambda a: a[:, 1] - a[:, 0], "closer to another word": lambda a: a[:, 2] - a[:, 0], "closer to either": lambda a: a[:, 1:3].max(1) - a[:, 0]}.items():
        x, y = f(g), f(b); at = [100 * (y > np.quantile(x, 1 - q)).mean() for q in (.01, .02, .05)]
        print(f"   {name:32s} AUC {auc(y, x):.3f}   found when 1 / 2 / 5 % of genuine takes are questioned: {at[0]:5.1f} {at[1]:5.1f} {at[2]:5.1f}   limits {np.quantile(x, .99):.2f} {np.quantile(x, .98):.2f} {np.quantile(x, .95):.2f}")
