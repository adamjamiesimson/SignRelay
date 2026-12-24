"""Statistics for benchmark-5.   python score5.py TRIALS.json OUT.json ANSWERS.json...
Means over signers. Intervals resample signers and, within each, signs; every system sees the same resamples, so differences are paired.
Each system is compared with V3.1 + Adapt 3.1 ("A") at its own limits, and at equal rates: its limit for general words is moved until as many untaught
known words are right as with A, and its limit for personal signs until as many never-met signs are answered wrongly as with A. What is left is the
difference in taught signs right. The other way round, taught signs right are made equal and never-met wrong is compared. Moving one limit alone, or both
together, would let a system buy taught signs with general words. Totals only."""
import os, sys
sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "v4"))
from common import *
from score import SIMILAR, TWINS

NAMES = {"general": "V3.1 alone", "v31-adapt31": "A V3.1 + Adapt 3.1", "v31-adapt42": "B V3.1 + Adapt 4.2", "v4l-adapt31": "C V4 L + Adapt 3.1", "v4l-adapt42": "D V4 L + Adapt 4.2", "v4l-adapt5": "E V4 L + Adapt 5", "v31-v4l-adapt5": "F V3.1 words, V4 L signs, Adapt 5", "v31-adapt5": "G V3.1 + Adapt 5"}
MEASURES = {"right": (0,), "wrong": (1, 2), "wrong personal sign": (1,), "question with the right answer": (3,), "question without it": (4,)}; R = 1000


def both_hands(D):
    """Share of the frames with hands that show both."""
    h = np.isfinite(np.array(D.pts[:, :, [0, 21], 0], np.float32)) & (np.arange(D.pts.shape[1]) < D.len[:, None])[:, :, None]; return h.all(2).sum(1) / np.maximum(1, h.any(2).sum(1))


def tables(P, D, files):
    F = [json.load(open(f)) for f in files]; A = {(r["signer"], r["size"], r["turn"]): r for f in F for r in f["records"]}; shape = (len(F[0]["suggest"]), len(F[0]["general"])); T = collections.defaultdict(list); systems = [n for n in NAMES if n in next(iter(A.values()))["answers"]]
    two = both_hands(D); D.day = np.array([bool(r.get("new_day")) for r in D.rows])
    for t in P["trials"]:
        r = A[t["signer"], t["size"], t["turn"]]; truth = np.array(t["truth"]); inside = {s["label"] for s in t["signs"]}; N = unit(np.array([D.E[s["examples"]].mean(0) for s in t["signs"]])); near = (N @ N.T - 2 * np.eye(len(N))).max(1) >= SIMILAR; q = t["queries"]
        dec = lambda s: np.frombuffer(s.encode(), np.uint8) - 48; own = np.stack([dec(r["answers"][s]) for s in systems], 1); cur = np.stack([dec(r["grid"][s]).reshape(len(q), *shape) for s in systems if s != "general"], 1); labels = [D.label[i] for i in q]
        hands = [two[i] for i in q]; T[t["size"]].append((np.full(len(q), t["signer"]), np.array(labels), np.where(truth >= 0, 0, -truth), D.rejected[q], np.array([k >= 0 and near[k] for k in truth]), np.array([bool({next(iter(p - {l})) for p in TWINS if l in p} & inside) for l in labels]), np.array(hands), D.day[q], own, cur))
    return systems, F[0], {n: [np.concatenate(x) for x in zip(*v)] for n, v in T.items()}


def resample(S, L, values, rng):
    """Means over people of `values` [tests, ...]: the point and R paired resamples, plus each person's own."""
    people = sorted(set(S)); boot = np.zeros((R, len(people), *values.shape[1:])); point = np.zeros((len(people), *values.shape[1:]))
    for a, s in enumerate(people):
        m = S == s; signs, ix = np.unique(L[m], return_inverse=True); C = np.zeros((len(signs), *values.shape[1:])); np.add.at(C, ix, values[m].astype(float)); n = np.bincount(ix).astype(float); W = rng.multinomial(len(signs), np.full(len(signs), 1 / len(signs)), R).astype(float); boot[:, a] = np.tensordot(W, C, 1) / (W @ n).reshape(-1, *[1] * (values.ndim - 1)); point[a] = C.sum(0) / n.sum()
    return point, boot


def equal(R, K, W, right, known, wrong, words=True):
    """Grids [suggest, general] of one system: taught right, known right, never-met wrong. Taught right where the other two equal the targets, and never-met wrong where taught right does."""
    line = lambda x, y, t: np.interp(t, np.maximum.accumulate(x[::-1]), y[::-1], left=np.nan, right=np.nan)
    # Outside ASL there are no general words, and only the limit for personal signs matters.
    r, w = (np.array([line(K[a], Y[a], known) for a in range(len(K))]) for Y in (R, W)) if words else (R[:, 0], W[:, 0]); ok = np.isfinite(r); r, w = r[ok], w[ok]
    return (np.nan, np.nan) if len(r) < 2 else (line(w, r, wrong), line(r, w, right))


def rates(systems, ref, S, L, own, cur, t, k, u, ci):
    """Every system at A's rates, for the taught recordings `t`. The limits come from the same people's untaught recordings, whatever `t` is."""
    words = k.any(); both = set(S[t]) & set(S[u]) & (set(S[k]) if words else set(S[t])); there = np.isin(S, sorted(both)); t, k, u = t & there, k & there, u & there      # a person without tests of one kind can't be compared at equal rates
    if len(both) < 3: return None
    w = np.random.default_rng(9).integers(len(both), size=(R, len(both))); V = {}; e = {}; n = len(systems) - 1
    for name, m, c in (("right", t, (0,)), ("known", k if words else t, (0,)), ("wrong", u, (1, 2))):
        every = np.concatenate([np.isin(own[m][:, ref], c)[:, None], np.isin(cur[m], c).reshape(m.sum(), -1)], 1); p, bo = resample(S[m], L[m], every, np.random.default_rng(10)); V[name] = np.concatenate([p.mean(0)[None], bo[np.arange(R)[:, None], w].mean(1)])      # row 0 is the point
    G3 = {x: V[x][:, 1:].reshape(R + 1, n, *cur.shape[2:]) for x in V}; A = {x: V[x][:, 0] for x in V}
    for i, name in enumerate(systems[1:]):
        v = np.array([equal(*(G3[x][b_, i] for x in ("right", "known", "wrong")), *(A[x][b_] for x in ("right", "known", "wrong")), words) for b_ in range(R + 1)]); d = v - np.stack([A["right"], A["wrong"]], 1)
        one = lambda j: dict(pct=round(float(v[0, j]) * 100, 1), minusA=round(float(d[0, j]) * 100, 1), minusA95=ci(d[1:, j]), found=round(float(np.isfinite(d[1:, j]).mean()), 2))
        e[name] = {"taught right": one(0), "never met wrong": one(1)}
    return len(both), e


def main(plan, out, files):
    P = json.load(open(plan)); D = Data(P["cache"]); systems, limits, T = tables(P, D, files); ref = systems.index("v31-adapt31"); res = dict(examples=P["examples"], sizes={}); ci = lambda x: [round(float(z) * 100, 1) for z in np.nanpercentile(x, (2.5, 97.5))]
    for size, (S, L, G, rej, sim, tw, hands, day, own, cur) in sorted(T.items()):
        rng = np.random.default_rng(5); b = dict(signers=len(set(S)), tests=len(S)); groups = {"taught": G == 0, "taught, similar to another": (G == 0) & sim, "taught, similar, not one movement": (G == 0) & sim & ~tw, "taught, two hands": (G == 0) & (hands > .5), "taught, one hand": (G == 0) & (hands < .2), "taught, another day": (G == 0) & day, "other known words": G == 1, "never met": (G == 2) & ~rej, "trained as unknown": (G == 2) & rej}
        for name, m in groups.items():
            if m.sum() < 20: continue
            g = b[name] = dict(tests=int(m.sum()))
            for what, cs in MEASURES.items():
                p, bo = resample(S[m], L[m], np.isin(own[m], cs), np.random.default_rng(7)); w = np.random.default_rng(8).integers(p.shape[0], size=(R, p.shape[0])); bm = bo[np.arange(R)[:, None], w].mean(1)
                g[what] = {n: dict(pct=round(float(p[:, i].mean()) * 100, 1), ci95=ci(bm[:, i]), **({} if i == ref else dict(minusA=round(float((p[:, i] - p[:, ref]).mean()) * 100, 1), minusA95=ci(bm[:, i] - bm[:, ref]))), people=[round(float(z) * 100, 1) for z in np.percentile(p[:, i], (0, 25, 50, 75, 100))]) for i, n in enumerate(systems)}
        k, u = groups["other known words"], groups["never met"]; b["at A's rates"] = {}
        for name in ("taught", "taught, two hands", "taught, one hand", "taught, another day", "taught, similar to another"):
            r = rates(systems, ref, S, L, own, cur, groups[name], k, u, ci)
            if r and name == "taught": b["people compared at equal rates"], b["at A's rates"] = r
            elif r: b.setdefault("at A's rates, by kind of sign", {})[name] = dict(people=r[0], **{n: v["taught right"] for n, v in r[1].items()})
        res["sizes"][size] = b
    write(clean(res), out); show(res)


def clean(x):
    """NaN becomes null: this system can't reach A's rates with any limit."""
    return {k: clean(v) for k, v in x.items()} if isinstance(x, dict) else [clean(v) for v in x] if isinstance(x, list) else None if isinstance(x, float) and x != x else x


def write(r, out):
    """One line per vocabulary size and group, or a diff has 30,000 lines."""
    line = lambda x: json.dumps(x, allow_nan=False, separators=(",", ":")); sizes = ",\n".join(f' "{n}": {{\n' + ",\n".join(f"  {line(k)}: {line(v)}" for k, v in b.items()) + "}" for n, b in r["sizes"].items()); open(out, "w").write(f'{{"examples": {r["examples"]}, "sizes": {{\n{sizes}\n}}}}\n')


def show(r):
    print(r["examples"], "example(s)")
    for n, b in r["sizes"].items():
        print(f"\n{n} signs, {b['signers']} signers"); v = lambda g, w, s: "%5.1f" % b[g][w][s]["pct"] if g in b else "  -  "
        for s, name in NAMES.items():
            if s not in b["taught"]["right"]: continue
            d = b["taught"]["right"][s]; m = b.get("at A's rates", {}).get(s, {}).get("taught right"); m2 = b.get("at A's rates", {}).get(s, {}).get("never met wrong")
            print(f"  {name:36s} taught right {v('taught','right',s)}{' (%+.1f)' % d['minusA'] if 'minusA' in d else '       '} offered {v('taught','question with the right answer',s)} wrong {v('taught','wrong',s)} | known right {v('other known words','right',s)} wrong {v('other known words','wrong',s)} | never met wrong {v('never met','wrong',s)} asked {v('never met','question without it',s)}" + (f" | equal rates: right {m['minusA']:+.1f} [{m['minusA95'][0]:+.1f},{m['minusA95'][1]:+.1f}] or never met wrong {m2['minusA']:+.1f} [{m2['minusA95'][0]:+.1f},{m2['minusA95'][1]:+.1f}]" if m else ""))


if __name__ == "__main__": main(sys.argv[1], sys.argv[2], sys.argv[3:])
