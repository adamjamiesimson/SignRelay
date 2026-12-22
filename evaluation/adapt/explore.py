"""Compare learning methods on DEVELOPMENT signers. python explore.py PREFIX EXPLORE_OUT"""
import collections, json, sys
import numpy as np

prefix, out = sys.argv[1:3]
rows = json.load(open(prefix + ".embedded.json"))
emb = np.fromfile(prefix + ".emb.bin", np.float32).reshape(-1, 384)
pairs = np.fromfile(out + ".pairs.bin", np.int32).reshape(-1, 2)
names = json.load(open(out + ".names.json"))
dist = np.fromfile(out + ".dist.bin", np.float32).reshape(-1, len(names))
D = {n: np.full((len(rows), len(rows)), np.inf, np.float32) for n in names}
for j, n in enumerate(names):
    D[n][pairs[:, 0], pairs[:, 1]] = dist[:, j]; D[n][pairs[:, 1], pairs[:, 0]] = dist[:, j]
C = emb @ emb.T


def draws(k):
    """Deterministic enrolment subsets of the 10-recording pool."""
    return {1: [[0], [4], [9]], 3: [[0, 1, 2], [3, 4, 5], [7, 8, 9]], 5: [[0, 1, 2, 3, 4], [5, 6, 7, 8, 9]], 10: [list(range(10))]}[k]


signers = sorted({r["signer"] for r in rows})
def cases(k):
    for s in signers:
        idx = [i for i, r in enumerate(rows) if r["signer"] == s]
        pool = collections.defaultdict(dict)
        for i in idx:
            if rows[i]["role"] == "enrol": pool[rows[i]["label"]][rows[i]["order"]] = i
        for d in draws(k):
            enrolled = {l: [p[o] for o in d if o in p] for l, p in pool.items()}
            enrolled = {l: e for l, e in enrolled.items() if e}
            labels = sorted(enrolled)
            for i in idx:
                if rows[i]["role"] != "enrol": yield i, labels, [enrolled[l] for l in labels]


def methods(i, ex):
    m = {}
    for n in names: m["1nn-" + n] = -np.array([D[n][i, e].min() for e in ex])
    m["dtw-mean2"] = -np.array([np.sort(D["base"][i, e])[:2].mean() for e in ex])
    m["emb-1nn"] = np.array([C[i, e].max() for e in ex])
    proto = np.array([emb[e].mean(0) for e in ex]); proto /= np.linalg.norm(proto, axis=1, keepdims=True) + 1e-9
    m["emb-proto"] = proto @ emb[i]
    m["emb-mean"] = np.array([C[i, e].mean() for e in ex])
    for w in (0.1, 0.2, 0.4, 0.8): m[f"fuse{w}"] = m["emb-proto"] + w * m["1nn-base"]
    m["fuse-nn0.2"] = m["emb-1nn"] + 0.2 * m["1nn-base"]
    return m


def auc(pos, neg):
    pos, neg = np.asarray(pos), np.asarray(neg)
    order = np.argsort(np.r_[neg, pos]); rank = np.empty(len(order)); rank[order] = np.arange(1, len(order) + 1)
    return (rank[len(neg):].sum() - len(pos) * (len(pos) + 1) / 2) / (len(pos) * len(neg))


if __name__ == "__main__":
    print(len(rows), "clips;", collections.Counter(r["role"] for r in rows))
    for k in (1, 3, 5, 10):
        top, pos, neg, marg = (collections.defaultdict(list) for _ in range(4))
        for i, labels, ex in cases(k):
            for n, s in methods(i, ex).items():
                s = np.where(np.isfinite(s), s, -99); o = np.argsort(-s)
                if rows[i]["role"] == "test":
                    ok = labels[o[0]] == rows[i]["label"]; top[n].append(ok)
                    if ok: pos[n].append(s[o[0]])
                else: neg[n].append(s[o[0]])
        print(f"k={k}  method: closed-set top-1 % | AUC(correct match vs unrelated clip)")
        for n in top: print(f"   {n:12s} {100*np.mean(top[n]):5.1f} | {auc(pos[n], neg[n]):.3f}")
