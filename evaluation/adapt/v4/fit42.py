"""The joint decision and the limits of 4.2 in lib/adapt/tuning-v31.ts, fitted on every development signer.   python fit42.py [TUNING.ts]
Needs trials.py for 1, 2, 3 and 5 examples and 0, .5 and .9 hidden, as tH<examples>-<hidden>.npz in $ADAPT_TRIALS.
The space and the numbers for languages without general words stay those of 4.0 (fit.py, space_file.py)."""
import re, sys
from honest import *
from fit import NAMES, ts
CHOSEN = OPTIONS["similarities"]; SUGGEST, WORD = .50, .55      # limits42.py

if __name__ == "__main__":
    B = Mixed((3, 1, 2, 5)); own, other = fit(B.d, np.ones(len(B.w), bool), CHOSEN, B.w); p = sys.argv[1] if len(sys.argv) > 1 else os.path.join(ROOT, "lib/adapt/tuning-v31.ts"); t = open(p).read(); i, j = t.index("  joint: {"), t.index("  personalOnly: {")
    t = t[:i] + f"""  joint: {{
    features: [{", ".join('"%s"' % NAMES[x] for x in CHOSEN)}],
    own: {ts(*own)},
    other: {ts(*other)},
  }},
""" + t[j:]; open(p, "w").write(re.sub(r"suggest: [\d.]+, general: [\d.]+", "suggest: %.2f, general: %.2f" % (SUGGEST, WORD), t)); print(len(B.w), "trials"); print(t[i:t.index("  personalOnly: {")])
