"""How much of the false-match problem is words that share one sign?   python ceiling.py
A pair of words is a twin when the same person's recordings of the two can't be told apart: a leave-one-out nearest-mean test over everybody's
recordings gets at most 70 % right (50 % is chance), with 10 or more recordings from two or more people."""
from common import *
from spaces import scatter, low_rank
D = Data(); X = unit(D.E @ low_rank(scatter(D.signers)[0], .05, 32)); hits = collections.defaultdict(list); near = collections.defaultdict(list)
for s in D.signers:
    by = collections.defaultdict(list)
    for i in np.flatnonzero(D.signer == s): by[D.label[i]].append(i)
    names = [l for l in sorted(by) if len(by[l]) >= 2]; P = unit(np.array([X[by[l]].mean(0) for l in names])); N = P @ P.T
    for a, b in zip(*np.nonzero(np.triu(N > .55, 1))):
        for x, y in ((a, b), (b, a)):
            Z = X[by[names[x]]]; other = P[y]; n = min(len(by[names[x]]), len(by[names[y]])) - 1
            for j in range(min(len(Z), 6)): rest = np.delete(Z, j, 0)[:max(n, 1)]; hits[names[a], names[b]].append((s, Z[j] @ unit(rest.mean(0)) > Z[j] @ unit(X[by[names[y]][:max(n, 1)]].mean(0))))
        near[names[a], names[b]].append(N[a, b])
rows = [(np.mean([h for _, h in v]), len(v), len({s for s, _ in v}), np.mean(near[p]), p) for p, v in hits.items()]; rows = [r for r in rows if r[1] >= 10 and r[2] >= 2]; rows.sort(key=lambda r: r[0])
tw = [r for r in rows if r[0] <= .70]; print(len(rows), "close pairs,", len(tw), "twins"); print("; ".join("%s=%s %.0f%% (%d, %d people)" % (*p, 100 * a, n, m) for a, n, m, _, p in tw))
json.dump([sorted(r[4]) for r in tw], open("twins.json", "w")); T = {frozenset(r[4]) for r in tw}; F = folds(D.signers); fold = {s: f for f in F for s in f}
W = {id(f): low_rank(scatter([s for s in D.signers if s not in f])[0], .05, 32) for f in F}
print("share of taught signs' tests, by size, whose twin is also taught; untaught tests whose twin is taught; detection with all negatives; without twins")
for size, k, rep in ((25, 3, 4), (50, 3, 3), (100, 3, 3), (250, 3, 2), (400, 3, 1), (100, 1, 3), (250, 1, 2)):
    A, B, c = {}, {}, []
    for s in D.signers:
        Y = unit(D.E @ W[id(fold[s])]); a, b = [], []
        for names, ex, q, t in D.draws(s, size, k, rep):
            S = Y[q] @ unit(Y[ex].mean(1)).T; w = has_twin(D, q, t, names, T); inside = set(names); tt = np.array([any(len(p & inside) == 2 and D.label[i] in p for p in T) for i in q]); a.append(detection(S, t)); m = ~w & ~(tt & (t >= 0)); b.append(detection(S[m], t[m])); c.append((tt[t >= 0].mean(), w[t == -2].mean(), w[t == -1].mean()))
        if a: A[s], B[s] = np.nanmean(a, 0), np.nanmean(b, 0)
    if A: print(f"{size}x{k} n={len(A)}", (100 * np.nanmean(c, 0)).round(1), "| all", report(A).round(1), "| no twins", report(B).round(1), flush=True)
