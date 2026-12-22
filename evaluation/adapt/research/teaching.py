"""How many takes, which take to replace, and what a wrong label does. (Priorities 4 and 5)   python teaching.py PREFIX

Uses the whitened average with one threshold, set on the other signers so that 4 % of their unknown clips match."""
import collections, sys
import numpy as np
from data import Cohort, CLASS, PROTO, unit
import representations
from representations import within_class
from whitening import low_rank, apply

C = Cohort(sys.argv[1]); representations.C, representations.E = C, C.emb
T = {s: low_rank(within_class([o for o in C.signers if o != s]), .05, 32) for s in C.signers}
X = {s: apply(C.emb, T[s]) for s in C.signers}; G = {s: apply(PROTO, T[s]) for s in C.signers}
mean = lambda Z: unit(Z.mean(0))


def weighted(Z, power=8):
    if len(Z) < 3: return mean(Z)
    a = (Z @ Z.T).sum(1) - 1; return unit((np.exp(power * (a - a.max()) / (len(Z) - 1))[:, None] * Z).sum(0))


def setup(s):
    pool, tests = C.pools(s); labels = [l for l in sorted(pool) if len(pool[l]) >= 5 and tests[l]]
    unknown = [i for i in C.of[s] if C.rows[i]["role"] == "unknown"]; return pool, tests, labels, unknown


def fill(few):
    """Unknown-heavy signers set the level for signers with too few unknown clips."""
    return np.nanmean([v for v in few if v is not None]) if any(v is not None for v in few) else np.nan


def matcher(s, sets, combine=mean): return np.array([combine(X[s][e]) for e in sets])


def score(policy):
    """policy(signer) -> (labels, example lists, prototypes). Returns right / wrong / unknown matched / examples per sign."""
    S = {}
    for s in C.signers:
        labels, sets, P = policy(s); _, tests, _, unknown = setup(s)
        q = [i for l in labels for i in tests[l]]; A = X[s][q] @ P.T; b = A.argmax(1); S[s] = (np.array([C.label[i] == labels[j] for i, j in zip(q, b)]), A.max(1), (X[s][unknown] @ P.T).max(1), np.mean([len(e) for e in sets]))
    rows = []
    for s in C.signers:
        t = np.quantile(np.concatenate([S[o][2] for o in C.signers if o != s]), .96); ok, x, u, n = S[s]
        rows.append([100 * (ok & (x > t)).mean(), 100 * (~ok & (x > t)).mean(), 100 * (u > t).mean() if len(u) > 15 else np.nan, n])
    return np.nanmean(rows, 0)


def show(name, r): print(f"  {name:58s} right {r[0]:5.1f}  wrong {r[1]:4.1f}  unknown matched {r[2]:4.1f}  examples per sign {r[3]:.2f}", flush=True)


def stats(s, takes, others):
    """What the teaching screen can measure: agreement between takes, and lead over the closest other sign or word."""
    Z = X[s][takes]; own = [mean(np.delete(Z, i, 0)) for i in range(len(Z))]; agree = np.array([z @ o for z, o in zip(Z, own)]); rival = (Z @ others.T).max(1); return agree, agree - rival


def rivals(s, l, labels, pool, k=3):
    w = np.delete(G[s], [CLASS[l]] if l in CLASS else [], 0); return np.concatenate([w, np.array([mean(X[s][pool[o][:k]]) for o in labels if o != l])])


def fixed(k, offset=0):
    def f(s): pool, _, labels, _ = setup(s); sets = [pool[l][offset:offset + k] for l in labels]; return labels, sets, matcher(s, sets)
    return f


def adaptive(agree_min, lead_min, most=5, least=2):
    def f(s):
        pool, _, labels, _ = setup(s); sets = []
        for l in labels:
            others = rivals(s, l, labels, pool); k = least
            while k < min(most, len(pool[l])):
                a, m = stats(s, pool[l][:k], others)
                if a.mean() >= agree_min and m.mean() >= lead_min: break
                k += 1
            sets.append(pool[l][:k])
        return labels, sets, matcher(s, sets)
    return f


def replace(how, first=3):
    def f(s):
        pool, _, labels, _ = setup(s); sets = []
        for l in labels:
            e = list(pool[l][:first]); a, m = stats(s, e, rivals(s, l, labels, pool)); worst = int(np.argmin(a))
            if how == "add": e = pool[l][:first + 1]
            if how == "drop": e.pop(worst)
            if how == "replace least typical": e[worst] = pool[l][first]
            if how == "replace a random one": e[hash(l) % first] = pool[l][first]
            if how.startswith("replace if below"): e = [i for j, i in enumerate(e) if j != worst] + [pool[l][first]] if a[worst] < float(how.split()[-1]) else e
            sets.append(e)
        return labels, sets, matcher(s, sets)
    return f


def poisoned(k, protect):
    """One of every sign's k takes really shows another sign the person taught."""
    rng = np.random.default_rng(3); found = collections.Counter()
    def f(s):
        pool, _, labels, _ = setup(s); sets, bad = [], []
        for n, l in enumerate(labels): o = labels[(n + 1 + int(rng.integers(len(labels) - 1))) % len(labels)]; e = list(pool[l][:k]); e[int(rng.integers(k))] = pool[o][-1]; sets.append(e); bad.append(pool[o][-1])
        clean = [list(e) for e in sets]; P = matcher(s, sets)
        if protect in ("leave out", "flag"):
            for n, l in enumerate(labels):
                others = np.concatenate([np.delete(G[s], [CLASS[l]] if l in CLASS else [], 0), np.delete(P, n, 0)]); a, m = stats(s, sets[n], others)
                j = int(np.argmin(m)); hit = m[j] < 0
                found["wrong labels"] += 1; found["found"] += bool(hit and sets[n][j] == bad[n]); found["wrong take blamed"] += bool(hit and sets[n][j] != bad[n])
                if hit: clean[n].pop(j)
        return labels, sets if protect != "leave out" else clean, matcher(s, clean, weighted if protect == "outlier weighting" else mean)
    return f, found


if __name__ == "__main__":
    print(len(C.rows), "clips", C.signers); print("Fixed number of takes")
    for k in (1, 2, 3, 4, 5, 7, 10):
        if all(sum(len(setup(s)[0][l]) >= k for l in setup(s)[2]) > 5 for s in C.signers): show(f"{k} takes", score(fixed(k)))
    print("Stop when the takes agree and stand apart (2 to 5 takes)")
    for a in (.5, .6, .7):
        for m in (.0, .1, .2, .3): show(f"agreement >= {a}, lead >= {m}", score(adaptive(a, m)))
    print("One more recording after three")
    for how in ("nothing", "add", "drop", "replace a random one", "replace least typical", "replace if below 0.5", "replace if below 0.6"): show(how, score(replace(how)))
    print("One mislabelled take per sign")
    for k in (3, 5):
        show(f"{k} clean takes", score(fixed(k)))
        for p in ("no protection", "outlier weighting", "leave out"): f, found = poisoned(k, p); show(f"{k} takes, one wrong: {p}", score(f)); print("    ", dict(found)) if found else None
    flagged = [(stats(s, setup(s)[0][l][:k], rivals(s, l, setup(s)[2], setup(s)[0]))[1].min() < 0) for k in (3, 5) for s in C.signers for l in setup(s)[2]]
    print(f"  signs with correct labels where a take would be questioned: {100 * np.mean(flagged):.1f} %")
