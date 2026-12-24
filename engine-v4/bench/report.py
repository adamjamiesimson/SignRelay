"""Compare systems on the same streams, signer by signer.   python report.py STREAMS.json OUT.json NAME=EVENTS ...   (first = baseline)
Intervals: 95 % bootstrap over signers of the paired difference from the baseline, in percentage points (false activations: per minute)."""
import collections, json, os, sys
import numpy as np
sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), "../../engine-v3/bench"))
from score_streams import score  # noqa: E402
spec = json.load(open(sys.argv[1])); rng = np.random.default_rng(0); out, base = {}, None; signers = sorted({s["signer"] for s in spec["streams"]}); mins = collections.Counter()
for s in spec["streams"]: mins[s["signer"]] += sum(t["clip"][1] - t["clip"][0] for t in s["truth"]) / 60000
for a in sys.argv[3:]:
    n, f = a.split("=", 1); d = []; r = score(spec, json.load(open(f))["events"], lambda e: True, d); c = collections.defaultdict(lambda: np.zeros(7))
    for sg, _, role, hit, bad in d: c[sg] += [role == "known", hit * (role == "known"), bad * (role == "known"), role == "unknown", (bad > 0) * (role == "unknown"), bad, mins[sg] * 0]
    M = np.stack([c[s] for s in signers]); m = np.array([mins[s] for s in signers]); r["false_activations_per_min"] = round(float((M[:, 5].sum() + r["stray"]) / max(1e-9, m.sum())), 3)
    def stat(M, m): S = M.sum(0); return np.array([100 * S[1] / max(S[0], 1), 100 * S[2] / max(S[0], 1), 100 * S[4] / max(S[3], 1), S[5] / m.sum()])
    if base is None: base = M
    else: W = [rng.integers(0, len(m), len(m)) for _ in range(4000)]; D = np.array([stat(M[w], m[w]) - stat(base[w], m[w]) for w in W]); p = stat(M, m) - stat(base, m); lo, hi = np.percentile(D, [2.5, 97.5], 0); r["vs_first"] = {k: [round(float(v), 2) for v in q] for k, *q in zip(("right", "wrong", "unknown_accepted", "false_per_min"), p, lo, hi)}
    r["per_signer_recall"] = {s: round(float(q[1] / q[0]), 3) for s, q in zip(signers, M) if q[0]}; out[n] = r; print(n, {k: r.get(k) for k in ("signs", "recall", "wrong_rate", "precision", "unknown_far", "false_activations_per_min", "delay_p50", "vs_first") if r.get(k) is not None})
json.dump(out, open(sys.argv[2], "w"), indent=1)
