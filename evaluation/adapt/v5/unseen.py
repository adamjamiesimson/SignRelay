"""Why is V4 L better on signs that neither network knows?   python unseen.py CACHE31 CACHE4 LM_DIR OUT.json
Right sign first among a person's signs (average of 3 examples), LSFB development. V3.1 is also given V4's steadier assignment of hands to body sides
(engine-v4/train/clip4.py), once in each slot order, because that needs no new model."""
from embed import *
import cache as C, warnings
from common import Data, unit
from concurrent.futures import ThreadPoolExecutor
warnings.filterwarnings("ignore")


def score(D, E, least=8, pick=None):
    out = {}
    for s in D.signers:
        g = D.signs(s, 3); n = sorted(g)
        if len(n) < least: continue
        P = unit(np.array([E[g[l][0][:3]].mean(0) for l in n])); q = [(i, k) for k, l in enumerate(n) for i in g[l][1] if pick is None or pick[i]]
        if q: out[s] = (len(n), len(q), 100 * float(np.mean([(E[i] @ P.T).argmax() == k for i, k in q])))
    return out


if __name__ == "__main__":
    c31, c4, lm, out = sys.argv[1:5]; D = Data(c31); E4 = np.load(f"{c4}/emb.npy"); s3, _ = C.session(); use = np.flatnonzero(D.role != "unknown"); P = np.array(D.pts, np.float32)
    clip = [P[i, :D.len[i]] for i in range(len(D.rows))]; two = np.array([(lambda h: h.all(1).sum() / max(1, h.any(1).sum()))(np.isfinite(c[:, [0, 21], 0])) for c in clip]); swap = list(range(21, 42)) + list(range(21)) + list(range(42, 55)); swaps = np.zeros(len(clip))
    sides = [None] * len(clip)
    for i in use: sides[i] = assign(clip[i]); a, b = np.isfinite(clip[i][:, 0, 0]), np.isfinite(sides[i][:, 0, 0]); swaps[i] = min((a != b).mean(), (a == b).mean() if (np.isfinite(clip[i][:, [0, 21], 0]).any(1)).all() else (a != b).mean())
    def read(cs): return np.concatenate([s3.run(["embedding"], C.batch(cs[k:k + 32]))[0] for k in range(0, len(cs), 32)])
    E = {"V3.1": D.E, "V4 L": E4}
    for name, order in (("V3.1 with V4's hand assignment", list(range(55))), ("the same, slots swapped", swap)):
        X = np.zeros_like(D.E); parts = np.array_split(use, 4)
        with ThreadPoolExecutor(2) as pool:
            for k, v in zip(parts, pool.map(lambda k: read([sides[i][:, order] for i in k]), parts)): X[k] = v
        E[name] = X
    res = dict(two_hands_over_half=round(float((two[use] > .5).mean()) * 100, 1), right={})
    for n, X in E.items():
        a = score(D, X); m = lambda r: round(float(np.mean([v[2] for v in r.values()])), 1); res["right"][n] = dict(all=m(a), one_hand=m(score(D, X, pick=two < .2)), two_hands=m(score(D, X, pick=two > .5)), another_day=m(score(D, X, pick=np.array([bool(r["new_day"]) for r in D.rows]))), per_person={s: [v[0], round(v[2])] for s, v in a.items()})
        print(n, {k: v for k, v in res["right"][n].items()})
    X = unit(np.concatenate([D.E, E4], 1)); print("both", round(np.mean([v[2] for v in score(D, X).values()]), 1)); json.dump(res, open(out, "w"), indent=1)
