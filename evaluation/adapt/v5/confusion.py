"""Which features tell look-alike signs apart, and does checking them after V4 L help?   python confusion.py OUT.json [V31_CACHE V4L_CACHE]
For every sign whose closest other sign of the same person is at least .5 similar for V3.1 or V4 L: is a test recording closer to its own
three examples or to the rival's? Each feature is compared along the best time alignment (../v4/align.py). Combinations are fitted on other people."""
import warnings; warnings.filterwarnings("ignore")
import os, sys, time
sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "v4"))
from common import *
from spaces import scatter, low_rank
import align
from align import aspects, compare, unit_tokens
from sklearn.linear_model import LogisticRegression
NAMES = {"frame": "frame features of V3.1", "bend": "finger bend", "spread": "finger spacing and touch", "shape": "whole hand shape", "palm": "palm and pointing direction", "place": "hand place on the body", "motion": "movement direction", "between": "two hands together", "hands": "which hands are used", "contact": "contact points", "path": "trajectory shape", "order": "order in time", "length": "duration"}


def more(pts, length, A):
    """Contact: fingertip distances to nose, mouth, shoulders, elbows and the other hand's palm, capped so that only near counts. Path: palm position relative to where it starts, scaled to its reach."""
    p = np.nan_to_num(np.asarray(pts, np.float32)); ok = np.isfinite(np.asarray(pts, np.float32)[..., 0]); N = len(p); h = p[:, :, :42, :2].reshape(N, 48, 2, 21, 2); seen = ok[:, :, [0, 21]]; body = p[:, :, 42:, :2]; bo = ok[:, :, 42:]; sh = np.linalg.norm(body[:, :, 7] - body[:, :, 8], axis=-1); w = np.maximum(np.where(bo[:, :, 7] & bo[:, :, 8], sh, .3), .05)
    tips = h[:, :, :, [4, 8, 12, 20]]; goal = [0, 5, 6, 7, 8, 9, 10]; d = np.linalg.norm(tips[:, :, :, :, None] - body[:, :, None, None, goal], axis=-1) / w[:, :, None, None, None]; d = np.where(bo[:, :, None, None, goal], d, 1); other = np.linalg.norm(tips - h[:, :, ::-1, 9:10], axis=-1) / w[..., None, None]; other = np.where(seen[:, :, ::-1, None], other, 1)
    c = np.concatenate([d.reshape(N, 48, 2, -1), other], -1); c = np.exp(-(c / .3) ** 2); g = A["place"][0][..., 2:4]; first = np.zeros((N, 1, 2, 2), np.float32)
    for s in (0, 1): i = seen[:, :, s].argmax(1); first[:, 0, s] = g[np.arange(N), i, s]
    r = (g - first) * seen[..., None]; r = r / np.maximum(np.linalg.norm(r, axis=-1).max(1), .15)[:, None, :, None]; return {**A, "contact": (c.astype(np.float32), seen), "path": (r.astype(np.float32), seen)}


if __name__ == "__main__":
    t0 = time.time(); dev, dev4 = Data(), np.load("/home/user/data/s11/dev/emb.npy"); other = len(sys.argv) > 2; D, E4 = (Data(sys.argv[2]), np.load(f"{sys.argv[3]}/emb.npy")) if other else (dev, dev4); F = folds(D.signers); A = more(D.pts, D.len, aspects(D.pts, D.len)); tok = unit_tokens(D.tok); X3, X4 = (unit(X @ low_rank(scatter(dev.signers, Y)[0], .05, 32)) for X, Y in ((D.E, dev.E), (E4, dev4))); Q, Ex, meta = [], [], []
    for s in D.signers:
        signs = D.signs(s, 3); names = sorted(signs); P = [unit(np.array([X[signs[l][0][:3]].mean(0) for l in names])) for X in (X3, X4)]; N = [p @ p.T - 2 * np.eye(len(p)) for p in P]
        for a, l in enumerate(names):
            for b in {int(n[a].argmax()) for n in N}:
                if max(n[a, b] for n in N) < .5: continue
                for i in signs[l][1]:
                    for c in (a, b):
                        for e in signs[names[c]][0][:3]: Q.append(i); Ex.append(e)
                    meta.append((s, l, names[b], N[0][a, b], N[1][a, b], X3[i] @ (P[0][a] - P[0][b]), X4[i] @ (P[1][a] - P[1][b])))
    Q, Ex = np.array(Q), np.array(Ex); print(len(meta), "tests", len(Q), "comparisons", round(time.time() - t0), "s", flush=True); Z = compare(tok, A, D.len, Q, Ex); back = np.array(D.len)
    rev = np.zeros_like(tok); 
    for i in np.unique(Ex): rev[i, :back[i]] = tok[i, :back[i]][::-1]
    import torch; O = np.concatenate([(lambda C: (1 - C.max(2).values.sum(1) / 2 / torch.from_numpy(back[Q[a:a + 512]]).float()).numpy())(torch.from_numpy(tok[Q[a:a + 512]]) @ torch.from_numpy(tok[Ex[a:a + 512]]).transpose(1, 2)) for a in range(0, len(Q), 512)])      # the same frames in any order
    Z = np.c_[Z[:, :-1], Z[:, 0] - O, Z[:, -1]]; print("compared", round(time.time() - t0), "s", flush=True)
    keys = ["frame", *A, "order", "length"]; Z = Z.reshape(len(meta), 2, 3, -1); m = np.nanmean(Z, 2); d = np.nan_to_num(m[:, 1] - m[:, 0]); e3, e4 = (np.array([x[j] for x in meta])[:, None] for j in (5, 6)); near = np.array([max(x[3], x[4]) for x in meta]); who = np.array([x[0] for x in meta])
    def fused(Y):
        Y = Y / (Y.std(0) + 1e-9); p = np.zeros(len(Y))
        for f in F: o = np.isin(who, f); p[o] = Y[o] @ LogisticRegression(C=1, fit_intercept=False).fit(np.r_[Y[~o], -Y[~o]], np.r_[np.ones((~o).sum()), np.zeros((~o).sum())]).coef_[0]
        return p
    lm = d[:, 1:]; rows = {"V3.1": e3[:, 0], "V4 L": e4[:, 0], **{NAMES[k]: d[:, i] for i, k in enumerate(keys)}, "V3.1 + V4 L": fused(np.c_[e3, e4]), "V4 L + all landmark checks": fused(np.c_[e4, lm]), "V3.1 + V4 L + everything": fused(np.c_[e3, e4, d]), "landmark checks alone": fused(lm)}
    bands = [(.5, .6), (.6, .7), (.7, .8), (.8, 1.1)]; out = dict(tests=[int(((near >= a) & (near < b)).sum()) for a, b in bands], bands=bands, right={}); rng = np.random.default_rng(0); sg = sorted(set(who)); print("similarity", bands, out["tests"])
    for n, v in rows.items():
        r = [100 * float((v[(near >= a) & (near < b)] > 0).mean()) for a, b in bands]; base = e4[:, 0] > 0; diff = np.array([[((v > 0) * 1. - base)[who == s].sum(), (who == s).sum()] for s in sg]); w = rng.integers(0, len(sg), (2000, len(sg))); b = 100 * diff[w, 0].sum(1) / diff[w, 1].sum(1); out["right"][n] = dict(bands=r, all=100 * float((v > 0).mean()), against_v4l=[float(x) for x in (100 * diff[:, 0].sum() / diff[:, 1].sum(), *np.quantile(b, [.025, .975]))]); print(f"{n:32s}", " ".join("%5.1f" % x for x in r), "all %5.1f  against V4 L %+.1f [%+.1f, %+.1f]" % (100 * (v > 0).mean(), *out["right"][n]["against_v4l"]))
    pairs = collections.defaultdict(list)
    for i, x in enumerate(meta): pairs["/".join(sorted(x[1:3]))].append(i)
    V = {n: v for n, v in rows.items() if n in [NAMES[k] for k in keys]}; out["pairs"] = []
    for p, I in sorted(pairs.items(), key=lambda q: -sum(e4[i, 0] <= 0 for i in q[1])):
        if len({who[i] for i in I}) < 2 or len(I) < 10: continue
        f = sorted(((100 * float((v[I] > 0).mean()), n) for n, v in V.items()), reverse=True); out["pairs"].append(dict(pair=p, tests=len(I), signers=len({who[i] for i in I}), v31=100 * float((e3[I] > 0).mean()), v4l=100 * float((e4[I] > 0).mean()), best=[(n, round(x, 1)) for x, n in f[:3]]))
    for q in out["pairs"][:30]: print("%-22s %3d tests %d people  V3.1 %3.0f  V4 L %3.0f  best:" % (q["pair"], q["tests"], q["signers"], q["v31"], q["v4l"]), ", ".join("%s %.0f" % tuple(b) for b in q["best"]))
    if other: del out["pairs"]; out["note"] = "LSFB development, French Belgian Sign Language. Totals only."
    else: out["right"].pop("two hands together", None); out["note"] = "PopSign was signed with one hand, so how two hands work together could not be measured here. See similar-signs-lsfb-dev.json."
    json.dump(out, open(sys.argv[1], "w"), indent=1)
