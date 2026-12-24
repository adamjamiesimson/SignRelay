"""Compare networks on the live worker's own cuts, threshold-free: known signs suggested correctly (%) when the threshold lets through
false activations (wrong word, or any word for an unknown sign) worth 2, 3.5, 5 and 10 % of the known signs.

  python livecurve.py --streams PREFIX=CACHE:SPLIT ... --runs A B+C ...     A+B = mean log-probability of the two runs (an ensemble)
Prints: live best guess right (all / two-handed / one-handed words), then the four points. Score = p(best word) x (1 - p(unknown)).
"""
import argparse, bisect, json, os, sys
import numpy as np, torch
HERE = os.path.dirname(os.path.abspath(__file__)); sys.path[:0] = [HERE, f"{HERE}/../train", f"{HERE}/../../engine-v3/bench"]
from segments import load  # noqa: E402
C, BUDGET = 523, (.02, .035, .05, .1)


def truth(spec, seg, ix):
    """For every cut the open signs [(sign id, class or -1)], and for every sign (class or -1, signer)."""
    out, S = [[] for _ in seg["t"]], []
    for si, s in enumerate(spec["streams"]):
        T = s["truth"]; hi = [max(t["end"] + 1000, (T[i + 1]["start"] + 500) if i + 1 < len(T) else 0) for i, t in enumerate(T)]; st = [t["start"] for t in T]; b = len(S)
        for k in np.nonzero(seg["stream"] == si)[0]:
            j = bisect.bisect_right(st, seg["t"][k]) - 1; out[k] = [(b + i, ix.get(T[i]["label"], -1)) for i in range(max(0, j - 4), j + 1) if seg["t"][k] <= hi[i]]
        S += [(ix.get(t["label"], -1), s["signer"], t["key"]) for t in T]
    return out, S


def aspects(open_signs, S, meta):
    w = {m["key"]: m["width"] / max(m["width"], m["height"]) for m in meta}; med = float(np.median(list(w.values()))); return np.array([w.get(S[o[-1][0]][2], med) if o else med for o in open_signs], np.float32)


def curve(tr, S, best, s, budget=BUDGET):
    n = sum(c >= 0 for c, *_ in S); lim = [int(n * f) for f in budget]; hit, fa, r = set(), 0, []
    for k in np.argsort(-s, kind="stable"):
        if not np.isfinite(s[k]): break
        m = [i for i, l in tr[k] if l == best[k]]; new = [i for i in m if i not in hit]
        if new: hit.add(new[0])
        elif not m: fa += 1
        while len(r) < len(lim) and fa > lim[len(r)]: r.append(len(hit) / n * 100)
        if len(r) == len(lim): break
    return [round(v, 1) for v in r + [len(hit) / n * 100] * (len(lim) - len(r))]


def run_logits(run, X, V, M, ok, asp):
    from train4 import build, predict
    c = json.load(open(f"{run}/config.json")); m = build(c); m.load_state_dict(torch.load(f"{run}/best.pt", weights_only=False)["model"]); z = c.get("z", "delivered"); X = X.copy()
    if z == "long": X[..., 2] *= asp[:, None, None]
    if z == "none": X[..., 2] = 0
    return predict(m, (X, V, M, ok))[0]


def logp(L): return L - np.logaddexp.reduce(L, 1, keepdims=True)


if __name__ == "__main__":
    ap = argparse.ArgumentParser(); ap.add_argument("--streams", nargs="+", required=True); ap.add_argument("--runs", nargs="+", required=True); ap.add_argument("--threads", type=int, default=4); ap.add_argument("--out"); a = ap.parse_args(); torch.set_num_threads(a.threads)
    from data import vocabulary
    ix = {c: i for i, c in enumerate(vocabulary()[0])}; two = set(json.load(open(f"{os.environ.get('SIGNRELAY_DATA', '/home/user/data')}/v4/two_handed.json"))["classes"]); res = {}
    for s in a.streams:
        pre, store = s.split("="); cache, split = store.split(":"); spec, seg, X, V, M = load(pre); tr, S = truth(spec, seg, ix); asp = aspects(tr, S, json.load(open(f"{cache}/{split}.json"))); ok = M.sum(1) > 0; memo = {}
        for r in a.runs:
            P = []
            for q in r.split("+"):
                if q not in memo: memo[q] = logp(run_logits(q, X, V, M, ok, asp))
                P.append(memo[q])
            q = np.exp(logp(np.mean(P, 0))); b = q[:, :C].argmax(1); p = np.where(ok, q[np.arange(len(b)), b] * (1 - q[:, C]), -np.inf); hit = {i for k, o in enumerate(tr) for i, l in o if l == b[k] and ok[k]}; g = lambda f: round(100 * np.mean([i in hit for i, (c, *_) in enumerate(S) if c >= 0 and f(c)]), 1)
            v = [g(lambda c: True), g(lambda c: c in two), g(lambda c: c not in two)] + curve(tr, S, b, p); res.setdefault(split, {})["+".join(os.path.basename(z) for z in r.split("+"))] = v; print(f"{split:10} {'+'.join(os.path.basename(z) for z in r.split('+')):28}", *(f"{x:5.1f}" for x in v), flush=True)
    if a.out: json.dump(res, open(a.out, "w"), indent=1)
