"""Which untaught signs match a taught sign best, and is it the same pair for everybody?   python twins.py"""
from common import *
from spaces import scatter, low_rank
D = Data(); M = low_rank(scatter(D.signers)[0], .05, 32); X = unit(D.E @ M)
hit = collections.defaultdict(lambda: collections.defaultdict(list)); per_signer = {}
gen = []
for s in D.signers:
    signs = D.signs(s, 3); names = sorted(signs); P = unit(np.array([X[signs[l][0][:3]].mean(0) for l in names])); 
    own = []; 
    q = [(i, l) for l in names for i in signs[l][1]] + [(i, D.label[i]) for i in np.flatnonzero((D.signer == s) & (D.role == "unknown"))]
    S = X[[i for i, _ in q]] @ P.T
    for (i, l), row in zip(q, S):
        r = row.copy()
        if l in signs: own.append(r[names.index(l)]); r[names.index(l)] = -1
        for j in np.argsort(-r)[:3]: hit[l, names[j]][s].append(r[j])
    per_signer[s] = np.quantile(own, [.05, .25, .5]); 
print("own similarity 5/25/50 %", np.mean(list(per_signer.values()), 0).round(2))
rows = [(np.mean([max(v) for v in p.values()]), len(p), a, b, bool(a in CLASS)) for (a, b), p in hit.items()]
for t in (.9, .85, .8, .75, .7): print(t, "queries' best rival above:", np.mean([max(max(v) for (a, b), p in hit.items() if a == l and s in p for v in [p[s]]) > t for s in D.signers[:6] for l in sorted(D.signs(s, 3))]).round(3))
rows = [r for r in rows if r[1] >= 3]; rows.sort(reverse=True)
print(len(rows)); print("\n".join("%.2f in %d signers  %s -> %s %s" % (a, n, x, y, "" if k else "(unknown to V3.1)") for a, n, x, y, k in rows[:110]))
