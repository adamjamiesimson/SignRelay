"""Which evidence separates a right personal match from an unknown sign, and does the resulting threshold carry over to a
new signer? (Priority 1)   python evidence.py PREFIX [sizes]

Every model is a logistic regression fitted without the scored signer. The threshold is ALSO set without that signer, so
"unknown matched" is what a new user would really get, not what was asked for."""
import collections, sys, warnings
import numpy as np
from data import Cohort, CLASS, PROTO, auc, unit
from representations import wccn
warnings.filterwarnings("ignore")
from sklearn.linear_model import LogisticRegression
from sklearn.ensemble import HistGradientBoostingClassifier

C = Cohort(sys.argv[1]); E = C.emb
WHITE = {s: wccn([o for o in C.signers if o != s], .1).astype(np.float32) for s in C.signers}


def collect(sizes=(3, 8, 20), ks=(1, 3, 5), repeats=3, seed=0):
    out = collections.defaultdict(list)
    for size in sizes:
        for k in ks:
            for signer, labels, ex, queries in C.episodes(size, k, repeats if size < 20 else 2, seed):
                q = np.array([i for i, _ in queries]); T = WHITE[signer]; f = {}
                own = [CLASS.get(l, -1) for l in labels]
                for tag, X, G in (("", E, PROTO), ("w_", unit(E @ T), unit(PROTO @ T))):
                    P = unit(np.array([X[e].mean(0) for e in ex])); S = X[q] @ P.T; B = X[q] @ G.T
                    best = S.argmax(1) if tag else (unit(E[q] @ T) @ unit(np.array([unit(E[e] @ T).mean(0) for e in ex])).T).argmax(1)
                    r = np.arange(len(q)); s = S[r, best]; O = S.copy(); O[r, best] = -1; B2 = B.copy()
                    for j, b in enumerate(best):
                        if own[b] >= 0: B2[j, own[b]] = -1
                    top = np.sort(B2, 1)[:, -10:]
                    f[tag + "sim"] = s; f[tag + "next"] = np.minimum(s - O.max(1), .5) if len(labels) > 1 else np.full(len(q), .5)
                    f[tag + "general"] = s - top[:, -1]; f[tag + "lead"] = np.minimum(f[tag + "next"], f[tag + "general"])
                    f[tag + "norm"] = (s - top.mean(1)) / (B2.std(1) + 1e-6)
                    # How tightly this person's examples agree, shrunk towards the usual value while there are few.
                    loo = np.array([np.mean([X[e[a]] @ unit(X[[x for x in e if x != e[a]]].mean(0)) for a in range(len(e))]) if len(e) > 1 else np.nan for e in ex])
                    base = .6 if tag else .75; loo = np.where(np.isnan(loo), base, (loo * (k - 1) + 2 * base) / (k + 1)); f[tag + "radius"] = s - loo[best]
                    # Nearest thing to this sign among everything else the user has taught.
                    imp = np.array([max([(P[a] @ X[e].T).max() for b, e in enumerate(ex) if b != a], default=0) for a in range(len(ex))]); f[tag + "impostor"] = s - np.maximum(imp[best], 0)
                g = C.gen[q]; same = np.array([C.top[i] == labels[b] for i, b in zip(q, best)])
                f["agree"] = same * 1.; f["g_other"] = np.where(same, -4, g[:, 0]); f["g_same"] = np.where(same, g[:, 0], -4); f["g_unknown"] = g[:, 1]; f["g_proto"] = np.where(same, 0, g[:, 2])
                f["logk"] = np.full(len(q), np.log(k)); f["logn"] = np.full(len(q), np.log(size))
                for n, v in f.items(): out[n].append(v)
                out["group"] += [x for _, x in queries]; out["signer"] += [signer] * len(q); out["size"] += [size] * len(q); out["k"] += [k] * len(q); out["clip"] += list(q)
                out["ok"] += [g_ == "taught" and C.label[i] == labels[b] for (i, g_), b in zip(queries, best)]
    return {n: np.concatenate(v) if isinstance(v[0], np.ndarray) else np.array(v) for n, v in out.items()}


SETS = {
    "sprint 3: similarity + lead": ["sim", "lead"], "+ separate leads": ["sim", "next", "general"], "normalised by general words": ["sim", "norm", "next"],
    "adaptive radius": ["sim", "lead", "radius"], "impostor radius": ["sim", "lead", "impostor"], "+ general model's view": ["sim", "lead", "agree", "g_other", "g_unknown"],
    "whitened similarity": ["w_sim"], "whitened + lead": ["w_sim", "w_lead"], "whitened + separate leads": ["w_sim", "w_next", "w_general"],
    "whitened, normalised": ["w_sim", "w_norm", "w_next"], "whitened + adaptive radius": ["w_sim", "w_next", "w_general", "w_radius"], "whitened + impostor radius": ["w_sim", "w_next", "w_general", "w_impostor"],
    "whitened + general view": ["w_sim", "w_next", "w_general", "agree", "g_other", "g_unknown"], "whitened + raw + general view": ["sim", "general", "w_sim", "w_next", "w_general", "agree", "g_other", "g_unknown"],
    "all": None,
}


def weights(d, mix={"taught": .5, "known": .2, "unknown": .3}):
    cell = list(zip(d["signer"], d["group"], d["size"], d["k"])); n = collections.Counter(cell)
    w = np.array([mix[c[1]] / n[c] for c in cell]); return w * len(w) / w.sum()


def model(kind="logistic"):
    return LogisticRegression(C=30, max_iter=4000) if kind == "logistic" else HistGradientBoostingClassifier(max_depth=3, learning_rate=.06, max_iter=150, min_samples_leaf=60, l2_regularization=1.)


def loso(d, cols, kind="logistic"):
    A = np.stack([d[c] for c in cols], 1); w = weights(d); p = np.zeros(len(A)); mu, sd = A.mean(0), A.std(0) + 1e-9; A = (A - mu) / sd
    for s in C.signers: m = d["signer"] == s; p[m] = model(kind).fit(A[~m], d["ok"][~m], sample_weight=w[~m]).predict_proba(A[m])[:, 1]
    return p


def at_transferred(d, p, target):
    """Threshold giving `target` unknown matches on the other signers; result on the left-out one."""
    rows = []
    for s in C.signers:
        m = d["signer"] == s; u = d["group"] == "unknown"
        others = [np.quantile(p[(d["signer"] == o) & u], 1 - target) for o in C.signers if o != s and ((d["signer"] == o) & u).sum() > 100]
        t = np.mean(others); tt = m & (d["group"] == "taught")
        rows.append([100 * (d["ok"] & (p > t))[tt].mean(), 100 * (~d["ok"] & (p > t))[tt].mean(), 100 * (p > t)[m & u].mean() if (m & u).sum() > 100 else np.nan, 100 * (p > t)[m & (d["group"] == "known")].mean()])
    return np.nanmean(rows, 0), np.array(rows)


if __name__ == "__main__":
    d = collect(); u = d["group"] == "unknown"; t = d["group"] == "taught"
    print(len(d["ok"]), "trials", collections.Counter(d["group"]), "distinct unknown clips", len(set(d["clip"][u])))
    print(f"{'evidence':32s} AUC(right vs unknown)  | at an intended 3 % unknown matched: right / wrong sign / unknown matched / other known words matched")
    for name, cols in SETS.items():
        kinds = ["logistic"] if cols else ["logistic", "trees"]; cols = cols or [c for c in d if c not in ("group", "signer", "size", "k", "clip", "ok")]
        for kind in kinds:
            p = loso(d, cols, kind); m, rows = at_transferred(d, p, .03)
            print(f"{(name + (' ' + kind if len(kinds) > 1 else '')):32s} {auc(p[t & d['ok']], p[u]):.3f}  | {m[0]:5.1f} / {m[1]:4.1f} / {m[2]:4.1f} / {m[3]:4.1f}    worst signer: right {np.nanmin(rows[:,0]):.0f}, unknown matched {np.nanmax(rows[:,2]):.0f}")
