"""Live scores at each model's own thresholds, on the worker's cuts, with paired 95 % intervals over people (development sets).

  python devlive.py --sets PREFIX=CACHE:SPLIT ... --models NAME=DIR ... [--out O.json]     the first model is the reference
"""
import argparse, json, os, sys
import numpy as np
HERE = os.path.dirname(os.path.abspath(__file__)); sys.path[:0] = [HERE]
from fit41 import cuts, prepare  # noqa: E402


def per_person(d, pol):
    prepare(d, pol["temperature"]); A = np.nonzero((d["u"] < pol["max_unknown"]) & (d["p"] >= pol["min_top1"]) & (d["c"] >= pol["min_proto"]) & (d["hands"] >= 3))[0]; U = sorted({p for _, p, _ in d["S"]}); ix = {u: i for i, u in enumerate(U)}; R = np.zeros((len(U), 7)); hit, bad, best = set(), set(), set()
    for c, p, _ in d["S"]: R[ix[p], 0 if c >= 0 else 1] += 1
    for k, m in enumerate(d["m"]):
        for i in m: best.add(i)
    for i in best: R[ix[d["S"][i][1]], 2] += 1
    for k in A:
        if d["m"][k]: hit.add(d["m"][k][0])
        elif d["tr"][k]: i, l = d["tr"][k][0]; p = ix[d["S"][i][1]]; R[p, 4] += l >= 0; bad |= {i} if l < 0 else set()
    for i in hit: R[ix[d["S"][i][1]], 3] += 1
    for i in bad: R[ix[d["S"][i][1]], 5] += 1
    return R


def rates(S): n, u = np.maximum(S[..., 0], 1), np.maximum(S[..., 1], 1); return np.stack([S[..., 2] / n, S[..., 3] / n, S[..., 4] / n, S[..., 5] / u], -1) * 100


if __name__ == "__main__":
    ap = argparse.ArgumentParser(); ap.add_argument("--sets", nargs="+"); ap.add_argument("--models", nargs="+"); ap.add_argument("--out"); a = ap.parse_args(); out = {}; names = ("best guess", "right shown", "wrong shown", "unknown accepted")
    for s in a.sets:
        pre, st = s.split("="); cache, sp = st.split(":"); meta = json.load(open(f"{cache}/{sp}.json")); ref = None
        for m in a.models:
            n, d = m.split("="); R = per_person(cuts(pre, d, meta), json.load(open(f"{d}/policy.json"))); v = rates(R.sum(0)); row = {k: round(float(x), 1) for k, x in zip(names, v)} | {"false activations": int(R[:, 4:6].sum())}
            if ref is None: ref = R
            else: W = np.random.default_rng(0).integers(0, len(R), (4000, len(R))); D = rates(R[W].sum(1)) - rates(ref[W].sum(1)); row["difference"] = {k: [round(float(x), 1) for x in (v[i] - rates(ref.sum(0))[i], *np.quantile(D[:, i], [.025, .975]))] for i, k in enumerate(names)}
            out.setdefault(sp, {})[n] = row; print(sp, n, row, flush=True)
    if a.out: json.dump(out, open(a.out, "w"), indent=1)
