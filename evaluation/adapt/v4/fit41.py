"""The joint decision and the limits of 4.1 in lib/adapt/tuning-v31.ts, fitted on every development signer.   python fit41.py
The space and the numbers for languages without general words stay those of 4.0 (fit.py, space_file.py)."""
import re
from revise import *
from fit import NAMES, ts
CHOSEN = SETS_41["no word x V3.1"]; SUGGEST = .55      # limits41.py
NAMES = {**NAMES, "noword": "ownWord", "noword_g": "ownWord*top", "noword_pu": "ownWord*pUnknown"}

if __name__ == "__main__":
    B = Mixed((3, 1, 2, 5)); own, other = fit(B.d, np.ones(len(B.w), bool), CHOSEN, B.w); p = os.path.join(ROOT, "lib/adapt/tuning-v31.ts"); t = open(p).read(); i, j = t.index("  joint: {"), t.index("  personalOnly: {")
    t = t[:i] + f"""  joint: {{
    features: [{", ".join('"%s"' % NAMES[x] for x in CHOSEN)}],
    own: {ts(*own)},
    other: {ts(*other)},
  }},
""" + t[j:]; open(p, "w").write(re.sub(r"suggest: [\d.]+", "suggest: %.2f" % SUGGEST, t)); print(len(B.w), "trials"); print(t[i:t.index("  personalOnly: {")])
