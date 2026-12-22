"""Signer-clustered paired bootstrap (B = 5000) between two or more run-worker.mjs results on the same streams.

  python compare_streams.py STREAMS.json REFERENCE=EVENTS.json NAME=EVENTS.json ... [--late 2500] [--out OUT.json]
Rates are per sign (correct, wrong), per unknown sign and per motion clip; differences are in percentage points."""
import argparse, json
import numpy as np
from score_streams import score

ap = argparse.ArgumentParser(); ap.add_argument("spec"); ap.add_argument("runs", nargs="+"); ap.add_argument("--late", type=int, default=2500); ap.add_argument("--out"); a = ap.parse_args()
spec = json.load(open(a.spec)); D, rep = {}, {}
for r in a.runs:
    name, f = r.split("=", 1); d = []; s = score(spec, json.load(open(f))["events"], lambda e: True, d, a.late); rep[name] = s
    D[name] = {"correct": [(g, h) for g, _, role, h, b in d if role == "known"], "wrong": [(g, b) for g, _, role, h, b in d if role == "known"],
               "unknown accepted": [(g, b > 0) for g, _, role, h, b in d if role.startswith("unknown")], "motion accepts": [(g, b) for g, _, role, h, b in d if role == "motion"]}
ref = next(iter(D)); rng = np.random.default_rng(2)
for name, s in rep.items():
    print(f"{name:10s} correct {s['correct']}/{s['signs']} ({100 * s.get('recall', 0):.1f}%) wrong {s['wrong']} precision {s.get('precision')} duplicates {s['duplicate']} unknown {s['unknown_accepted']}/{s['unknown']} motion {s['motion_accepts']}/{s['motion_items']} stray {s['stray']} in {s['minutes']} min, delay p50/p95 {s.get('delay_p50')}/{s.get('delay_p95')}")
    if name == ref: continue
    s["vs_" + ref] = {}
    for k, v in D[name].items():
        if not v: continue
        g = np.array([x for x, _ in v]); dv = np.array([float(x) for _, x in v]) - np.array([float(x) for _, x in D[ref][k]]); S = sorted(set(g))
        t = np.array([[dv[g == q].sum(), (g == q).sum()] for q in S]); b = t[rng.integers(0, len(S), (5000, len(S)))].sum(1); ci = 100 * np.quantile(b[:, 0] / b[:, 1], [.025, .975])
        s["vs_" + ref][k] = {"points": round(100 * dv.mean(), 2), "ci95": [round(float(c), 2) for c in ci], "signers": len(S)}
        print(f"    {k:17s} {100 * dv.mean():+6.2f} points [{ci[0]:+.2f}, {ci[1]:+.2f}]")
if a.out: json.dump(rep, open(a.out, "w"), indent=1)
