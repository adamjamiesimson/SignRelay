"""The numbers in lib/adapt/tuning-v31.ts.   python fit.py TRIALS... [--write [TUNING.ts]]
First every signer is scored with numbers fitted on the others, then one fit on all development signers is written."""
import re, sys
from fast import *
from points import show, COLS
from sklearn.linear_model import LogisticRegression
LIMITS = (.60, .60, .60)      # limits.py
NAMES = {"sim": "similarity", "next": "leadOverSigns", "general": "leadOverWords", "agree": "agrees", "g": "top", "pu": "pUnknown", "pcos": "proto", "agree_g": "agrees*top", "logk": "logExamples", "logn": "logSigns", "logn_sim": "logSigns*similarity", "logn_next": "logSigns*leadOverSigns", "density": "signDensity"}
ALONE = ["sim", "next", "general", "logk", "logn", "logn_sim", "logn_next", "density"]


def load(paths):
    parts = [dict(np.load(p, allow_pickle=True)) for p in paths]; np.savez("/tmp/adapt-all.npz", **{a: np.concatenate([q[a] for q in parts]) for a in parts[0]}); return Bench("/tmp/adapt-all.npz")


def alone(d, m, w):
    """For languages the general model has no words for: is the best personal sign right? Every sign that was not taught is a negative."""
    A = np.stack([d[c] for c in ALONE], 1); mu, sd = A[m].mean(0), A[m].std(0); M = LogisticRegression(C=10, max_iter=3000).fit((A[m] - mu) / sd, d["target"][m] == 0, sample_weight=w[m]); return float(M.intercept_[0] - (M.coef_[0] / sd * mu).sum()), M.coef_[0] / sd


def ts(bias, weights): return "{ bias: %.4f, weights: [%s] }" % (bias, ", ".join("%.4f" % x for x in weights))


if __name__ == "__main__":
    at = sys.argv.index("--write") if "--write" in sys.argv else len(sys.argv); B = load(sys.argv[1:at]); d = B.d; a, b = B.cross(COLS); print("taught: right asked wrong | known: right wrong | unknown: wrong pointless-question")
    for k in sorted(set(d["k"])): print(k, "examples, 3.1"); show(B, *v31(d), (.82, .6, .62), k, twin=(9, 0)); print(k, "examples, 4.0"); show(B, a, b, LIMITS, k)
    print("answer rate when sure: calibration of the personal chance"); [print("   %.1f-%.1f: said %.2f, was %.2f" % (x, x + .1, np.average(a[m], weights=B.w[m]), np.average(d["target"][m] == 0, weights=B.w[m]))) for x in np.arange(0, 1, .1) if (m := (a >= x) & (a < x + .1)).sum()]
    c = np.zeros(len(a))
    for f in B.F: o = np.isin(d["signer"], f); q = alone(d, ~o, B.w); c[o] = 1 / (1 + np.exp(-(q[0] + np.stack([d[x] for x in ALONE], 1)[o] @ q[1])))
    for n in (10, 25, 50, 100, 250): m = (d["k"] == 3) & (d["size"] == n); cc, w = B.cells(np.flatnonzero(m)); s = c[m] >= LIMITS[0]; best = d["_best"][m]; g = d["group"][m]; print("no general words, %3d signs: taught right %.1f wrong %.1f, untaught suggested %.1f" % (n, *(100 * w[q].sum() for q in (s & best, s & ~best & (g == 0))), 100 * w[s & (g > 0)].sum() / 2))
    m = np.ones(len(a), bool); own, other = fit(d, m, COLS, B.w); one = alone(d, m, B.w)
    text = f"""  joint: {{
    features: [{", ".join('"%s"' % NAMES[x] for x in COLS)}],
    own: {ts(*own)},
    other: {ts(*other)},
  }},
  personalOnly: {{ features: [{", ".join('"%s"' % NAMES[x] for x in ALONE)}],
    {ts(*one)[2:]},"""
    print(text)
    if "--write" in sys.argv:
        p = sys.argv[at + 1] if len(sys.argv) > at + 1 else os.path.join(ROOT, "lib/adapt/tuning-v31.ts"); t = open(p).read(); i, j = t.index("  joint: {"), t.index("  general: {"); t = t[:i] + text + "\n" + t[j:]; t = re.sub(r"limits: \{.*?\}", "limits: { suggest: %.2f, general: %.2f, ask: %.2f, option: 0.15 }" % LIMITS, t); open(p, "w").write(t)
