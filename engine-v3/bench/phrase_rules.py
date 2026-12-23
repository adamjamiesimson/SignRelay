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


def dp(rows, P, I, th=.85, pr=.64, mu=.3, look=6, tol=2, base=.5, power=.5, agree=1, pen=0., latency=50):
    """Weighted interval scheduling over all windows since the last committed sign; the first sign of the best path is
    committed once its end is `look` frames old. Overlap up to `tol` frames is allowed between consecutive signs."""
    q = quality(P, th, pr, mu); w = np.where(q > 0, (q - base) * (rows[:, 2] - rows[:, 1]) ** power - pen, 0); ev = []
    for si in np.unique(rows[:, 0]):
        idx = np.nonzero(rows[:, 0] == si)[0]; ends = rows[idx, 2]; steps = np.unique(ends); last = -10**9; act = []
        for e in np.append(steps, [steps[-1] + 100]):
            act += [(int(rows[j, 2]), int(rows[j, 1]), float(w[j]), int(I[j, 0]), float(P[j, 0])) for j in idx[ends == e] if w[j] > 0]
            while True:
                A = sorted(x for x in act if x[1] >= last - tol)
                if not A: break
                V = [0.] * (len(A) + 1); ch = [None] * (len(A) + 1); E = [x[0] for x in A]
                for i, x in enumerate(A, 1):
                    k = np.searchsorted(E, x[1] + tol, side="right"); k = min(int(k), i - 1); V[i] = V[i - 1]
                    if V[k] + x[2] > V[i]: V[i] = V[k] + x[2]; ch[i] = k
                i, path = len(A), []
                while i > 0:
                    if ch[i] is None: i -= 1
                    else: path.append(A[i - 1]); i = ch[i]
                f = path[-1]
                if e - f[0] < look: break
                n = sum(1 for x in act if x[3] == f[3] and min(x[0], f[0]) - max(x[1], f[1]) >= .5 * min(x[0] - x[1], f[0] - f[1]))
                if n >= agree: ev.append({"stream": int(si), "t": min(e, f[0] + look) * STEP_MS + latency, "best": f[3], "p": f[4]})
                last = f[0]
            act = [x for x in act if x[1] >= last - tol]
    return ev


def run(spec, rows, P, I, classes, rule="greedy", **k):
    ev = {"greedy": greedy, "dp": dp}[rule](rows, P, I, **k)
    for e in ev: e["best"] = classes[e["best"]]
    return score(spec, ev, lambda e: True)


if __name__ == "__main__":
    classes = json.load(open(os.path.join(os.path.dirname(os.path.abspath(__file__)), "../models/v3.1/meta.json")))["classes"]
    spec, rows, P, I = load(sys.argv[1], sys.argv[2]); base = dict()
    def show(name, **k):
        r = run(spec, rows, P, I, classes, **k); print(f"{name:42s} recall {r['recall']:.3f} wrong/sign {r['wrong_rate']:.3f} prec {r['precision']:.3f} dup {r['duplicate']} delay {r['delay_p50']}/{r['delay_p95']}", flush=True)
    import itertools
    out = []
    grid = dict(rule=["greedy", "dp"], look=[4, 6], tol=[1, 3, 5], agree=[1, 2, 3], power=[0, .5], base=[.5, .7], th=[.85, .95], pr=[.64, .75, .81])
    for v in itertools.product(*grid.values()):
        k = dict(zip(grid, v)); r = run(spec, rows, P, I, classes, **k); out.append((r["recall"], r["wrong_rate"], r["duplicate"] / r["signs"], r["delay_p50"], k))
    for cap in (.05, .08, .12, .16):
        for rule in grid["rule"]:
            c = [o for o in out if o[1] + o[2] <= cap and o[4]["rule"] == rule]
            if c: b = max(c, key=lambda o: o[0]); print(f"errors<={cap} {rule:7s} recall {b[0]:.3f} wrong {b[1]:.3f} dup {b[2]:.3f} delay {b[3]} {b[4]}")
