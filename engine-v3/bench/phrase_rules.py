"""Online phrase-decoding rules over a window lattice (research; see lattice.py)."""
import json, sys, os
import numpy as np
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from score_streams import score
STEP_MS = 1000 / 15


def load(prefix, lat):
    spec = json.load(open(prefix + ".json")); z = np.load(lat); return spec, z["rows"], z["P"], z["I"]


def quality(P, th, pr, mu):
    """Window weight: 0 unless it passes the gates."""
    ok = (P[:, 0] >= th) & (P[:, 5] < mu) & (P[:, 6] >= pr)
    return np.where(ok, P[:, 0] * (1 - P[:, 5]), 0)


def greedy(rows, P, I, th=.85, pr=.64, mu=.3, look=6, tol=4, agree=1, base=.5, power=.5, latency=50):
    """Best-scoring window so far is emitted once `look` frames passed without a better overlapping one.
    weight = (p*(1-unk) - base) * duration**power. `agree`: windows of the same label overlapping the winner by half."""
    q = quality(P, th, pr, mu); w = np.where(q > 0, (q - base) * (rows[:, 2] - rows[:, 1]) ** power, 0); ev = []
    for si in np.unique(rows[:, 0]):
        idx = np.nonzero(rows[:, 0] == si)[0]; ends = rows[idx, 2]; last = -10**9; best = None; hist = []
        steps = np.unique(ends)
        for e in np.append(steps, steps[-1] + 100):
            if best is not None and e - best[2] >= look:
                n = sum(1 for (l, a, b) in hist if l == best[3] and min(b, best[2]) - max(a, best[1]) >= .5 * (min(b - a, best[2] - best[1])))
                if n >= agree:
                    ev.append({"stream": int(si), "t": min(e, best[2] + look) * STEP_MS + latency, "best": best[3], "p": best[4]}); last = best[2]
                best = None
            for j in idx[ends == e]:
                if w[j] <= 0: continue
                a, b, l = int(rows[j, 1]), int(rows[j, 2]), int(I[j, 0]); hist.append((l, a, b))
                if a < last - tol: continue
                if best is None or w[j] > best[0] : best = (w[j], a, b, l, float(P[j, 0]))
    return ev


def run(spec, rows, P, I, classes, **k):
    ev = greedy(rows, P, I, **k)
    for e in ev: e["best"] = classes[e["best"]]
    return score(spec, ev, lambda e: True)


if __name__ == "__main__":
    classes = json.load(open(os.path.join(os.path.dirname(os.path.abspath(__file__)), "../models/v3.1/meta.json")))["classes"]
    spec, rows, P, I = load(sys.argv[1], sys.argv[2]); base = dict()
    def show(name, **k):
        r = run(spec, rows, P, I, classes, **k); print(f"{name:42s} recall {r['recall']:.3f} wrong/sign {r['wrong_rate']:.3f} prec {r['precision']:.3f} dup {r['duplicate']} delay {r['delay_p50']}/{r['delay_p95']}", flush=True)
    show("base"); 
    for k, vs in dict(look=[3, 4, 8, 10], tol=[0, 2, 6, 8], agree=[2, 3], th=[.7, .8, .9, .95], pr=[0, .75, .81], base=[0, .3, .7], power=[0, .25, 1]).items():
        for v in vs: show(f"{k}={v}", **{k: v})
