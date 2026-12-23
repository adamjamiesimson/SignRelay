"""Fit the decision between "your sign", "the general word" and "neither", and write it into lib/adapt/calibration.ts.
python fit_decision.py PREFIX [--write] [--unknown LIMIT] [--keep SHARE]      Development signers only.

Prints what a new user would get (coefficients and thresholds both from the other signers), then fits on everyone.
--keep is the share of V3.1's right suggestions for other words that must survive. It outranks the limit on unknown signs."""
import collections, os, re, sys
import numpy as np
here = os.path.dirname(os.path.abspath(__file__)); sys.path.insert(0, os.path.join(here, "research"))
import joint
from joint import FEATURES, crossfit, fit, general_only, pick, report, sprint3, trials
from sklearn.linear_model import LogisticRegression

limit = dict(unknown=float(sys.argv[sys.argv.index("--unknown") + 1]) if "--unknown" in sys.argv else 5., wrong=1.5, ask=8., keep=float(sys.argv[sys.argv.index("--keep") + 1]) if "--keep" in sys.argv else .95)
d = trials((5, 10, 20, 30), (1, 2, 3, 5), repeats=1); everyone = np.ones(len(d["truth"]), bool); C = joint.C
print(len(everyone), "trials", collections.Counter(d["group"]), "unknown recordings", len(set(d["clip"][d["group"] == "unknown"])))
report("V3.1 alone", d, general_only(d)); report("sprint 3", d, sprint3(d)); O, chosen = crossfit(d, FEATURES, limit); report("sprint 3.1, left-out signer", d, O, True)
print("thresholds without each signer (suggest, ask, general):", [tuple(float(v) for v in c) for c in chosen])


def raw(A, y, w, cls=None):
    """Logistic coefficients for untransformed inputs. With `cls`, log-odds against class 2 (neither)."""
    mu, sd = A.mean(0), A.std(0) + 1e-9; m = LogisticRegression(C=10, max_iter=3000).fit((A - mu) / sd, y, sample_weight=w)
    k = m.coef_ - m.coef_[2] if cls is not None else m.coef_; b = m.intercept_ - m.intercept_[2] if cls is not None else m.intercept_
    return [(float(b[i] - (k[i] / sd * mu).sum()), (k[i] / sd).tolist()) for i in (range(2) if cls is not None else [0])]


w = joint.weights(d, {"taught": .5, "known": .25, "unknown": .25}); A = np.stack([d[c] for c in FEATURES], 1); own, other = raw(A, d["target"], w, True)
only = ["sim", "next", "general", "logk"]; (single,) = raw(np.stack([d[c] for c in only], 1), d["target"] == 0, w)
z = lambda c: np.exp(c[0] + A @ np.array(c[1])); a, b = z(own), z(other); P = np.stack([a, b * (d["agree"] == 0), np.ones(len(a))], 1) / (1 + a + b)[:, None]
suggest, ask, general = (float(v) for v in pick(d, P, everyone, limit)); print("final thresholds: suggest %.2f, ask %.2f, general %.2f" % (suggest, ask, general))
if "--write" in sys.argv:
    path = os.path.join(here, "..", "..", "lib", "adapt", "calibration.ts"); s = open(path).read(); num = lambda c: "{ bias: %.4f, weights: [%s] }" % (c[0], ", ".join("%.4f" % v for v in c[1]))
    for name, c in (("own", own), ("other", other), ("personalOnly", single)): s, n = re.subn(r"(\n\s+%s: )\{[^}]*\}" % name, lambda m: m[1] + num(c), s); assert n == 1, name
    for name, v in (("suggest", suggest), ("ask", ask), ("general", general)): s, n = re.subn(r"(\n  %s: )[\d.]+," % name, lambda m: m[1] + "%.2f," % v, s); assert n == 1, name
    open(path, "w").write(s); print("wrote calibration.ts")
