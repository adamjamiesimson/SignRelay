"""Can fine detail tell one person's look-alike signs apart?   python pairs.py
For every sign whose closest other sign is at least 0.6 similar: is the test closer to its own three examples or to the rival's?"""
import time
from common import *
from spaces import scatter, low_rank
from align import *
D = Data(); F = folds(D.signers); t0 = time.time(); A = aspects(D.pts, D.len); tok = unit_tokens(D.tok); M = low_rank(scatter(D.signers)[0], .05, 32); X = unit(D.E @ M); print("features", round(time.time() - t0), "s", flush=True)
Q, Ex, meta = [], [], []
for s in D.signers:
    signs = D.signs(s, 3); names = sorted(signs); P = unit(np.array([X[signs[l][0][:3]].mean(0) for l in names])); N = P @ P.T - 2 * np.eye(len(P))
    for a, l in enumerate(names):
        for b in np.argsort(-N[a])[:2]:
            if N[a, b] < .6: continue
            for i in signs[l][1]:
                for side, c in ((0, a), (1, b)):
                    for e in signs[names[c]][0][:3]: Q.append(i); Ex.append(e)
                meta.append((s, l, names[b], N[a, b], X[i] @ P[a] - X[i] @ P[b]))
Z = compare(tok, A, D.len, np.array(Q), np.array(Ex)); print(len(Q), "comparisons", round(time.time() - t0), "s"); np.savez("/home/user/data/c4/pairs.npz", Z=Z)
Z = Z.reshape(len(meta), 2, 3, -1); m = np.nanmean(Z, 2); d = np.nan_to_num(m[:, 1] - m[:, 0]); d = np.c_[[x[4] for x in meta], d]; near = np.array([x[3] for x in meta]); who = np.array([x[0] for x in meta])
from sklearn.linear_model import LogisticRegression
def fused(cols):
    p = np.zeros(len(d)); Y = d[:, cols] / (d[:, cols].std(0) + 1e-9)
    for f in F:
        o = np.isin(who, f); p[o] = Y[o] @ LogisticRegression(C=1, fit_intercept=False).fit(np.r_[Y[~o], -Y[~o]], np.r_[np.ones((~o).sum()), np.zeros((~o).sum())]).coef_[0]
    return p
names = ["embedding", "frame features", *CHANNELS, "length"]; rows = {n: d[:, i] for i, n in enumerate(names)}; rows["embedding + frame features"] = fused([0, 1]); rows["all"] = fused(range(d.shape[1])); rows["all but embedding"] = fused(range(1, d.shape[1])); rows["landmarks only"] = fused(range(2, d.shape[1]))
bands = [(.6, .7), (.7, .8), (.8, .9), (.9, 1.1)]; print("tests", [int(((near >= a) & (near < b)).sum()) for a, b in bands])
for n, v in rows.items(): print(f"{n:28s}", " ".join("%5.1f" % (100 * (v[(near >= a) & (near < b)] > 0).mean()) for a, b in bands), "all %5.1f" % (100 * (v > 0).mean()))
