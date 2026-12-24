"""Paired differences between two runs on the live worker's cuts, with 95 % intervals over people.

  python pairs.py --streams PREFIX=CACHE:SPLIT ... --pairs "name:RUN_A>RUN_B" ... --out O.json        difference = B - A
Measures: live best guess right (all, two-handed, one-handed words) and right suggestions at false activations worth 5 % of the known signs.
"""
import argparse, json, os, sys
import numpy as np, torch
HERE = os.path.dirname(os.path.abspath(__file__)); sys.path[:0] = [HERE, f"{HERE}/../train"]
from livecurve import C, aspects, logp, run_logits, truth  # noqa: E402
from segments import load  # noqa: E402


def per_sign(tr, S, L, ok, budget=.05):
    q = np.exp(logp(L)); b = q[:, :C].argmax(1); s = np.where(ok, q[np.arange(len(b)), b] * (1 - q[:, C]), -np.inf); n = sum(c >= 0 for c, *_ in S); best, at = np.zeros(len(S)), np.zeros(len(S)); fa = 0
    for k in np.argsort(-s, kind="stable"):
        if not np.isfinite(s[k]): break
        m = [i for i, l in tr[k] if l == b[k]]
        for i in m: best[i] = 1
        if m and fa <= n * budget: at[next((i for i in m if not at[i]), m[0])] = 1
        elif not m: fa += 1
    return best, at


if __name__ == "__main__":
    ap = argparse.ArgumentParser(); ap.add_argument("--streams", nargs="+"); ap.add_argument("--pairs", nargs="+"); ap.add_argument("--out"); ap.add_argument("--threads", type=int, default=4); a = ap.parse_args(); torch.set_num_threads(a.threads); from data import vocabulary; ix = {c: i for i, c in enumerate(vocabulary()[0])}; two = set(json.load(open(f"{os.environ.get('SIGNRELAY_DATA', '/home/user/data')}/v4/two_handed.json"))["classes"]); out = {}
    for s in a.streams:
        pre, st = s.split("="); cache, split = st.split(":"); spec, seg, X, V, M = load(pre); tr, S = truth(spec, seg, ix); asp = aspects(tr, S, json.load(open(f"{cache}/{split}.json"))); ok = M.sum(1) > 0; memo = {}; K = np.array([c >= 0 for c, *_ in S]); w = np.array([c in two for c, *_ in S]); P = np.array([p for _, p, _ in S]); U = np.unique(P[K]); rng = np.random.default_rng(0); W = np.stack([np.bincount(rng.integers(len(U), size=len(U)), minlength=len(U)) for _ in range(4000)])
        def get(r):
            if r not in memo: memo[r] = per_sign(tr, S, np.mean([logp(run_logits(q, X, V, M, ok, asp)) for q in r.split("+")], 0), ok)
            return memo[r]
        for p in a.pairs:
            n, ab = p.split(":", 1); A, B = map(get, ab.split(">")); res = {}
            for name, d, m in (("best guess", B[0] - A[0], K), ("two-handed", B[0] - A[0], K & w), ("one-handed", B[0] - A[0], K & ~w), ("right at 5 % false", B[1] - A[1], K)):
                num, den = (np.array([(d if q else m)[m & (P == u)].sum() for u in U], float) for q in (1, 0)); b = (W @ num) / np.maximum(W @ den, 1); res[name] = [round(100 * float(v), 1) for v in (num.sum() / den.sum(), *np.quantile(b, [.025, .975]))]
            out.setdefault(n, {})[split] = res; print(f"{n:14} {split:10}", *(f"{k}: {v[0]:+.1f} [{v[1]:+.1f}, {v[2]:+.1f}]" for k, v in res.items()), sep="  ", flush=True)
    if a.out: json.dump(out, open(a.out, "w"), indent=1)
