"""PR #80's few-shot test, repeated on clips as Adapt stores them.   python handoff.py PLAN_DEV2 OUT.json"""
import os, sys
sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "v4"))
from common import *
D = Data(); E4 = np.load("/home/user/data/s11/dev/emb.npy"); at = {r["key"].split("/")[-1]: i for i, r in enumerate(D.rows)}; plan = json.load(open(sys.argv[1])); R = [(r, at[r["file"][:-4]]) for r in plan if r["file"][:-4] in at]; print(len(plan), "planned,", len(R), "in the cache")
by = collections.defaultdict(list)
for r, i in R: by[r["signer"]].append((r, i))
def run(X, k, neg=lambda r, i: True, q=.95):
    out = []
    for s, I in sorted(by.items()):
        T = collections.defaultdict(list)
        for r, i in I:
            if r["role"] == "enrol": T[r["label"]].append((r["order"], i))
        names = sorted(T); P = unit(np.stack([X[[i for _, i in sorted(T[n])[:k]]].mean(0) for n in names])); t = [(r, i) for r, i in I if r["role"] == "test" and r["label"] in T]; u = [i for r, i in I if r["role"] in ("unknown", "untaught") and r["label"] not in T and neg(r, i)]
        if len(u) < 5: continue
        S = X[[i for _, i in t]] @ P.T; hit = np.array([names[j] == r["label"] for (r, _), j in zip(t, S.argmax(1))]); th = np.quantile((X[u] @ P.T).max(1), q); out.append((hit.mean() * 100, (hit & (S.max(1) > th)).mean() * 100, len(names), len(u)))
    return np.array(out)
res = {}
for what, neg in (("all untaught", lambda r, i: True), ("never met", lambda r, i: not D.rejected[i]), ("known words", lambda r, i: D.known[i]), ("trained as unknown", lambda r, i: D.rejected[i])):
    for k in (1, 3, 5):
        a, b = run(D.E, k, neg), run(E4, k, neg); d = b[:, 1] - a[:, 1]; print(f"{what:20s} {k}  V3.1 {a[:,1].mean():.1f}  V4 L {b[:,1].mean():.1f}  per person", d.round(0), " signs", a[:, 2].astype(int), "untaught", a[:, 3].astype(int)); res.setdefault(what, {})[k] = {"V3.1": round(float(a[:, 1].mean()), 1), "V4 L": round(float(b[:, 1].mean()), 1), "people": len(a)}
json.dump(dict(what="Taught signs right (%) when 5 % of the negatives named on the left are matched", results=res), open(sys.argv[2], "w"), indent=1)
