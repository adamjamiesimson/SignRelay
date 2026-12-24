"""What each part of the final decision contributes, and whether it carries over to vocabulary sizes it was not fitted on.
python ablation.py PREFIX parts|sizes      Coefficients and thresholds always come from the other signers. (Priority 1)"""
import collections, sys
import numpy as np
import joint
from joint import FEATURES, crossfit, fit, general_only, outcomes, pick, report, sprint3, trials
C = joint.C; limit = dict(unknown=5., wrong=1.5, ask=8., keep=.95)
# The same sign, or nearly, as a word V3.1 knows, so its "wrong" answer is close in meaning or movement. Named from development signers.
TWINS = {("ASLEEP", "SLEEP"), ("HUNGRY", "WISH"), ("STOVE", "OVEN"), ("SHORT", "LITTLE"), ("OTHER", "ANOTHER"), ("BUCKET", "BASKET")}
if sys.argv[2] == "parts":
    d = trials((20,), (1, 3), repeats=2); report("V3.1 alone", d, general_only(d)); report("sprint 3", d, sprint3(d))
    old = ["old_sim", "old_next", "old_general"] + FEATURES[3:]
    for name, cols in {"joint, sprint 3's embedding space": old, "joint, personal space": FEATURES, "  without the two leads": [c for c in FEATURES if c not in ("next", "general")], "  without agreement": [c for c in FEATURES if not c.startswith("agree")],
                       "  without V3.1's unknown score": [c for c in FEATURES if c != "pu"], "  without anything from V3.1's answer": ["sim", "next", "general", "logk"]}.items(): report(name, d, crossfit(d, cols, limit)[0])
    t = np.isin(d["truth"], [a for a, _ in TWINS]); u = d["group"] == "unknown"; O, _ = crossfit(d, FEATURES, limit); print("\nunknown signs, wrong word suggested:")
    for name, m in (("signs with a near-twin in V3.1", u & t), ("all other unknown signs", u & ~t)): print(f"  {name:34s} V3.1 {joint.rates(d, general_only(d), m)[1]:.1f}  sprint 3 {joint.rates(d, sprint3(d), m)[1]:.1f}  sprint 3.1 {joint.rates(d, O, m)[1]:.1f}   ({len(set(d['clip'][m]))} recordings, {len(set(d['truth'][m]))} signs)")
else:
    d = trials((5, 10, 20, 34), (3,), repeats=2); d["logn"] = np.log(d["size"]); R = {}
    for name, cols in {"3.1": FEATURES, "3.1 told the number of signs": FEATURES + ["logn"]}.items():
        O = R[name] = np.zeros((len(d["truth"]), 5), bool)
        for s in C.signers:  # fitted on other people AND only on small vocabularies
            m = (d["signer"] != s) & (d["size"] <= 10); P = fit(d, m, cols)(d); a = pick(d, P, m, limit); O[d["signer"] == s] = outcomes(d, P, *a)[d["signer"] == s]
    for n in (5, 10, 20, 34):
        k = d["size"] == n; sub = {x: v[k] for x, v in d.items()}; report(f"{n} signs, sprint 3", sub, sprint3(sub)); [report(f"{n} signs, {name}", sub, O[k]) for name, O in R.items()]
