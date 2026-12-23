"""Statistics for PROTOCOL-4.0.md.   python score.py TRIALS.json OUT.json ANSWERS.json...
Means over signers. Intervals resample signers and, within each signer, signs, so repeats of one sign never count as independent; the same
resamples are used for every system, so differences are paired. Writes totals only."""
import sys
from common import *

SYSTEMS = {"general": "V3.1 alone", "old": "Adapt 3.1", "first": "Adapt 4.0", "now": "Adapt 4.2"}; COUNT = len(SYSTEMS)
MEASURES = {"right": (0,), "wrong": (1, 2), "question": (3, 4), "question with the right answer": (3,), "question without it": (4,)}
TWINS = {frozenset(p) for p in json.load(open(os.path.join(os.path.dirname(os.path.abspath(__file__)), "twins.json")))}
SIMILAR = .6      # two taught signs this close in the app's own matching space count as similar


def shipped_space(E):
    """lib/adapt/space.ts: the embedding with the directions of space-data.ts turned down."""
    import re
    t = open(os.path.join(ROOT, "lib/adapt/space-data.ts")).read(); q, scale, gain = (np.frombuffer(base64.b64decode(re.search(k + r' = "([^"]*)"', t)[1]), d).astype(np.float32) for k, d in (("DIRECTIONS", np.int8), ("SCALES", np.float32), ("GAINS", np.float32)))
    v = q.reshape(len(gain), -1) * (scale[:, None] / 127); return unit(E - (E @ v.T * gain) @ v)


R, rng = 2000, np.random.default_rng(4)


def main(plan, out, files):
    P = json.load(open(plan)); D = Data(P["cache"]); X = shipped_space(D.E); A = {(r["signer"], r["size"], r["turn"]): r for f in files for r in json.load(open(f))}; T = collections.defaultdict(list); wrong = collections.defaultdict(lambda: collections.Counter())
    for t in P["trials"]:
        r = A[t["signer"], t["size"], t["turn"]]; inside = {s["label"] for s in t["signs"]}; g = np.where(np.array(t["truth"]) >= 0, 0, -np.array(t["truth"])); c = {s: np.frombuffer(r["answers"][s].encode(), np.uint8) - 48 for s in SYSTEMS}; assert all(len(v) == len(g) for v in c.values())
        N = unit(np.array([X[s["examples"]].mean(0) for s in t["signs"]])); near = (N @ N.T - 2 * np.eye(len(N))).max(1) >= SIMILAR
        for j, i in enumerate(t["queries"]):
            l = D.label[i]; mates = {next(iter(p - {l})) for p in TWINS if l in p}; T[t["size"]].append((t["signer"], l, g[j], bool(mates & inside), l in CLASS, g[j] == 0 and bool(near[t["truth"][j]]), D.rejected[i], *(c[s][j] for s in SYSTEMS)))
            if r["shown"][j] and key(r["shown"][j]) != l: wrong[t["size"]][l, key(r["shown"][j])] += 1
    result = dict(examples=P["examples"], recordings=len({i for t in P["trials"] for i in t["queries"]} | {i for t in P["trials"] for s in t["signs"] for i in s["examples"]}), sizes={})
    for size, rows in sorted(T.items()):
        S, L, G, tw, kn, sim, rej, *codes = map(np.array, zip(*rows)); groups = {"taught": G == 0, "other known words": G == 1, "unknown signs": G == 2, "unknown signs V3.1 never met": (G == 2) & ~rej, "taught, in V3.1": (G == 0) & kn, "taught, new to V3.1": (G == 0) & ~kn, "taught, no same-sign pair": (G == 0) & ~tw, "taught, similar to another taught sign": (G == 0) & sim, "taught, similar but not a same-sign pair": (G == 0) & sim & ~tw, "unknown signs, no same-sign pair": (G == 2) & ~tw}; block = dict(signers=len(set(S)), vocabularies=sum(t["size"] == size for t in P["trials"]))
        for name, m in groups.items():
            people = sorted(set(S[m])); boot = np.zeros((R, len(people), COUNT, 6)); point = np.zeros((len(people), COUNT, 6))
            if not people: continue
            for a, s in enumerate(people):
                q = m & (S == s); signs, ix = np.unique(L[q], return_inverse=True); C = np.zeros((len(signs), COUNT, 6))
                for b in range(COUNT): np.add.at(C, (ix, b, codes[b][q]), 1)
                W = rng.multinomial(len(signs), np.full(len(signs), 1 / len(signs)), R); X = np.einsum("rs,sbc->rbc", W, C); boot[:, a] = X / X.sum(2, keepdims=True); point[a] = C.sum(0) / C.sum((0, 2))[:, None]
            pickp = rng.integers(len(people), size=(R, len(people))); Bm = boot[np.arange(R)[:, None], pickp].mean(1); out_ = dict(tests=int(m.sum()), recordings=len(set(zip(S[m], L[m]))))
            for what, cs in MEASURES.items():
                v, e, pp = Bm[:, :, cs].sum(2) * 100, point.mean(0)[:, cs].sum(1) * 100, point[:, :, cs].sum(2) * 100; ci = lambda x: [round(float(z), 1) for z in np.percentile(x, (2.5, 97.5))]
                out_[what] = {n: dict(pct=round(float(e[b]), 1), ci95=ci(v[:, b]), perSigner=[round(float(z), 1) for z in pp[:, b]]) for b, n in enumerate(SYSTEMS.values())}; 
                for old, b in (("3.1", 1), ("4.0", 2)): out_[what][f"4.2 minus {old}"] = dict(points=round(float(e[3] - e[b]), 1), ci95=ci(v[:, 3] - v[:, b]))
            block[name] = out_
        n = sum(wrong[size].values()); block["most frequent wrong suggestions for untaught signs (4.2)"] = [dict(signed=a, shown=b, share=round(100 * c / n, 1)) for (a, b), c in wrong[size].most_common(12)]; result["sizes"][size] = block
    json.dump(result, open(out, "w"), indent=1); show(result)


def show(r):
    print(r["examples"], "example(s),", r["recordings"], "recordings")
    for n, b in r["sizes"].items():
        print(f"\n{n} signs, {b['signers']} signers"); f = lambda g, w, s: "%5.1f [%4.1f-%4.1f]" % (b[g][w][s]["pct"], *b[g][w][s]["ci95"]) if g in b else "      -        "
        for s in SYSTEMS.values(): print(f"  {s:11s} taught right {f('taught', 'right', s)} question {f('taught', 'question', s)} wrong {f('taught', 'wrong', s)} worst {min(b['taught']['right'][s]['perSigner']):4.1f} | known right {f('other known words', 'right', s)} wrong {f('other known words', 'wrong', s)} | unknown wrong {f('unknown signs', 'wrong', s)} question {f('unknown signs', 'question', s)}")


if __name__ == "__main__": main(sys.argv[1], sys.argv[2], sys.argv[3:])
