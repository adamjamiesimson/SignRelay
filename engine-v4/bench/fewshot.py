"""Few-shot test of the embeddings that SignRelay Adapt depends on: teach signs from a signer's earlier recordings, test on later ones.

  python fewshot.py --cache C NAME=SPEC ...      (specs as in evaluate4.py; split adapt_dev2 = Adapt's development cohort)
The last measure sets, per signer, the similarity limit at which 5 % of untaught signs would pass. Intervals resample signers.
Nearest class mean with cosine similarity: Adapt's own matching adds more rules, so this compares representations, not products."""
import argparse, collections, json, os, sys
import numpy as np
HERE = os.path.dirname(os.path.abspath(__file__)); sys.path[:0] = [f"{HERE}/../train"]
from evaluate4 import system  # noqa: E402
from knownmap import D  # noqa: E402
ap = argparse.ArgumentParser(); ap.add_argument("systems", nargs="+"); ap.add_argument("--cache", required=True); ap.add_argument("--out", required=True); a = ap.parse_args(); sp = "adapt_dev2"
plan = {r["file"][:-4]: r for r in json.load(open(f"{D}/v4/plans/adapt-dev2.json"))}; meta = json.load(open(f"{a.cache}/{sp}.json")); R = [plan[m["key"].split("/")[-1]] for m in meta]; by = collections.defaultdict(list); out = {}
for i, r in enumerate(R): by[r["signer"]].append(i)
for s in a.systems:
    n, spec = s.split("=", 1); Z, ok = system(spec, a.cache, sp)[1:3]; Z = Z / np.linalg.norm(Z, axis=1, keepdims=True).clip(1e-6); out[n] = {}
    for k in (1, 3, 5):
        acc, tpr, new = [], [], []
        for sg, I in by.items():
            T = collections.defaultdict(list)
            for i in I:
                if R[i]["role"] == "enrol" and ok[i]: T[R[i]["label"]].append(i)
            names = sorted(T); P = np.stack([Z[sorted(T[q], key=lambda i: R[i]["order"])[:k]].mean(0) for q in names]); P /= np.linalg.norm(P, axis=1, keepdims=True); t = [i for i in I if R[i]["role"] == "test" and R[i]["label"] in T]; u = [i for i in I if R[i]["role"] in ("unknown", "untaught") and R[i]["label"] not in T and ok[i]]
            S = Z[t] @ P.T; hit = np.array([names[j] == R[i]["label"] for i, j in zip(t, S.argmax(1))]) & ok[t]; th = np.quantile((Z[u] @ P.T).max(1), .95); acc.append(hit.mean()); tpr.append((hit & (S.max(1) > th)).mean()); q = np.array([not R[i]["known_to_general"] for i in t])
            if q.any(): new.append(hit[q].mean())
        out[n][k] = {"right_among_taught": float(np.mean(acc)), "right_when_5pct_untaught_accepted": float(np.mean(tpr)), "signs_outside_vocabulary": float(np.mean(new)), "per_signer": [[round(float(x), 4), round(float(y), 4)] for x, y in zip(acc, tpr)]}
        q0 = np.array(out[next(iter(out))][k]["per_signer"]); d = np.array(out[n][k]["per_signer"]) - q0; w = np.random.default_rng(0).integers(0, len(d), (4000, len(d))); out[n][k]["vs_first"] = {m: [round(100 * float(v), 1) for v in (d[:, j].mean(), *np.quantile(d[w].mean(1)[:, j], [.025, .975]))] for j, m in enumerate(("right_among_taught", "right_when_5pct_untaught_accepted"))}
        print(n, k, {q: v if q == "vs_first" else round(v, 3) for q, v in out[n][k].items() if q != "per_signer"}, flush=True)
json.dump(out, open(a.out, "w"), indent=1)
