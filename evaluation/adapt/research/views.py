"""Do a different hand labelling, a trimmed copy, or landmark distances add anything?   python views.py PREFIX"""
import base64, collections, glob, json, sys, warnings
import numpy as np
from data import Cohort, auc, unit
from representations import within_class
from whitening import low_rank, apply
warnings.filterwarnings("ignore")
from sklearn.linear_model import LogisticRegression

prefix = sys.argv[1]; C = Cohort(prefix)


def view(name):
    X = C.emb.copy()
    for f in glob.glob(f"{prefix}.{name}.[0-9]*.json"):
        for r in json.load(open(f)): X[r["i"]] = np.frombuffer(base64.b64decode(r["e"]), np.float32)
    return X


def main():
    raw = {"as shipped": C.emb, **{n: view(n) for n in ("wrist", "steady", "trim")}}
    D = np.full((len(C.rows),) * 2, np.nan, np.float32); t = np.fromfile(prefix + ".dtw.bin", np.float32).reshape(-1, 3); D[t[:, 0].astype(int), t[:, 1].astype(int)] = t[:, 2]
    keep = C.emb; white = {}
    for n, X in raw.items():
        C.emb = X; import representations; representations.C, representations.E = C, X
        white[n] = {s: apply(X, low_rank(within_class([o for o in C.signers if o != s]), .05, 64)) for s in C.signers}
    white["shipped + trimmed averaged"] = {s: unit(white["as shipped"][s] + white["trim"][s]) for s in C.signers}
    print("cosine between a sign and its trimmed copy: median %.3f" % np.median((raw["as shipped"] * raw["trim"]).sum(1)))
    for k in (1, 3):
        rows = collections.defaultdict(list)
        for signer, labels, ex, queries in C.episodes(20, k, 2):
            q = [i for i, _ in queries]; r = np.arange(len(q)); base = {}
            for n, W in white.items():
                X = W[signer]; S = X[q] @ unit(np.array([X[e].mean(0) for e in ex])).T; b = S.argmax(1); base[n] = (S, b)
                rows[n] += [(signer, g, g == "taught" and C.label[i] == labels[j], v) for (i, g), j, v in zip(queries, b, S[r, b])]
            S, b = base["as shipped"]; T = base["trim"][0]; dt = np.array([[np.sort(D[i, e])[:2].mean() for e in ex] for i in q]); dt = np.nan_to_num(dt, nan=2.)
            d_other = np.array([np.min(np.delete(dt[a], j)) for a, j in enumerate(b)])
            for a, ((i, g), j) in enumerate(zip(queries, b)):
                rows["_"].append((signer, g, g == "taught" and C.label[i] == labels[j], S[a, j], T[a, j], T[a].argmax() == j, dt[a, j], d_other[a] - dt[a, j], dt[a].argmin() == j, float((raw["as shipped"][i] * raw["trim"][i]).sum())))
        A = rows.pop("_"); X = np.array([[float(v) for v in a[3:]] for a in A]); sg = np.array([a[0] for a in A]); ok = np.array([a[2] for a in A])
        for n, cols in {"logistic: similarity": [0], "+ trimmed similarity, same winner": [0, 1, 2], "+ landmark distance": [0, 3], "+ landmark distance, lead, same winner": [0, 3, 4, 5], "+ stability of embedding": [0, 6], "+ everything": list(range(7))}.items():
            Z = (X[:, cols] - X[:, cols].mean(0)) / X[:, cols].std(0); p = np.zeros(len(Z))
            for s in C.signers: m = sg == s; p[m] = LogisticRegression(C=10, max_iter=2000, class_weight="balanced").fit(Z[~m], ok[~m]).decision_function(Z[m])
            rows[n] = [(a[0], a[1], a[2], v) for a, v in zip(A, p)]
        print(f"k={k}  first right | AUC vs unknown | right when 2 % / 5 % of unknown match (mean over signers)")
        for n, R in rows.items():
            out = []
            for s in C.signers:
                own = [a for a in R if a[0] == s]; g = np.array([a[1] for a in own]); ok_ = np.array([a[2] for a in own]); x = np.array([a[3] for a in own]); u, tt = x[g == "unknown"], g == "taught"
                few = len(u) < 40; o = np.sort(u)[::-1]
                out.append([100 * ok_[tt].mean(), np.nan if few else auc(x[ok_], u), *[np.nan if few else 100 * (ok_ & (x > o[int(f * len(o))]))[tt].mean() for f in (.02, .05)]])
            m = np.nanmean(out, 0); print(f"   {n:42s} {m[0]:5.1f}  {m[1]:.3f}  {m[2]:5.1f} {m[3]:5.1f}")


main()
