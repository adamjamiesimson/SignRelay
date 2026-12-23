"""Is Adapt better than 3.1, or only more careful?   python curve.py TRIALS.json OUT.json ANSWERS.json...
With NEVER_MET=1, unknown signs are only those V3.1 was not trained to reject. Added after test B was scored, to describe it.
Moves the current version's limit for suggesting until it gets as many taught signs right as 3.1, then compares wrong words for unknown signs; and the other way
round. A description of the two methods, never used to choose a limit. Means over signers; intervals resample signers and move the limit each time."""
import sys, os, json, collections
import numpy as np
R, rng = 2000, np.random.default_rng(4)


def cross(x, y, at):
    """y where x passes `at`, x falling with the limit. NaN outside the range."""
    o = np.argsort(x); return np.interp(at, x[o], y[o], left=np.nan, right=np.nan)


def main(plan, out, files):
    P = json.load(open(plan)); A = {(r["signer"], r["size"], r["turn"]): r for f in files for r in json.load(open(f))}; C = {}; rejected = np.array([x.get("oov_group") == "train_as_unknown" for x in json.load(open(os.path.join(P["cache"], "rows.json")))]) if os.environ.get("NEVER_MET") else None; limits = sorted(next(iter(A.values()))["curve"], key=float)
    for t in P["trials"]:
        r = A[t["signer"], t["size"], t["turn"]]; tr = np.array(t["truth"]);
        if rejected is not None: tr = np.where((tr == -2) & rejected[t["queries"]], -9, tr)
        c = np.array([np.frombuffer(r["answers"]["old"].encode(), np.uint8)] + [np.frombuffer(r["curve"][l].encode(), np.uint8) for l in limits]) - 48
        n = C.setdefault(t["size"], collections.defaultdict(lambda: np.zeros((len(limits) + 1, 3, 2))))[t["signer"]]      # system; taught right, unknown wrong, unknown pointless question; hit and total
        for g, (m, codes) in enumerate(((tr >= 0, (0,)), (tr == -2, (1, 2)), (tr == -2, (3, 4)))): n[:, g, 0] += np.isin(c[:, m], codes).sum(1); n[:, g, 1] += m.sum()
    result = {}
    for size, people in sorted(C.items()):
        V = np.array([v for v in people.values() if v[0, 1, 1] and v[0, 0, 1]]);
        if len(V) < 2: continue
        V = 100 * V[..., 0] / V[..., 1]
        def compare(M): return M[0, 0], M[0, 1], cross(M[1:, 0], M[1:, 1], M[0, 0]), cross(M[1:, 1], M[1:, 0], M[0, 1]), M[0, 2], cross(M[1:, 0], M[1:, 2], M[0, 0])
        a = compare(V.mean(0)); b = np.array([compare(V[rng.integers(len(V), size=len(V))].mean(0)) for _ in range(R)]); ci = lambda x: None if np.isnan(x).mean() > .05 else [round(float(z), 1) for z in np.nanpercentile(x, (2.5, 97.5))]; one = lambda x: None if np.isnan(x) else round(float(x), 1)
        result[size] = {"signers": len(V), "3.1: taught right": one(a[0]), "3.1: unknown wrong": one(a[1]), "4.2 at the same share of taught signs right: unknown wrong": one(a[2]), "difference": [one(a[2] - a[1]), ci(b[:, 2] - b[:, 1])], "4.2 at the same share of unknown signs wrong: taught right": one(a[3]), "difference in taught right": [one(a[3] - a[0]), ci(b[:, 3] - b[:, 0])],
                        "pointless questions for unknown signs, 3.1 and 4.2 at the same share of taught signs right": [one(a[4]), one(a[5])], "difference in pointless questions": [one(a[5] - a[4]), ci(b[:, 5] - b[:, 4])],
                        "4.2 by limit: taught right, unknown wrong, pointless question": {l: [round(float(x), 1) for x in V.mean(0)[i + 1]] for i, l in enumerate(limits)}}
        print(size, "signs:", {k: v for k, v in result[size].items() if "by limit" not in k})
    json.dump(result, open(out, "w"), indent=1)


if __name__ == "__main__": main(sys.argv[1], sys.argv[2], sys.argv[3:])
