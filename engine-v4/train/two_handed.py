"""Which signs are two-handed? Majority of ASL Citizen training signers show both hands in at least half of the hand frames.
  python two_handed.py CACHE HARMONY.json OUT.json    (reads aslc_train only)"""
import collections, json, os, sys
import numpy as np
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from data import vocabulary  # noqa: E402
c, h, out = sys.argv[1:]; z = np.load(f"{c}/aslc_train.npz"); o, p = z["offsets"], z["pts"]; m = json.load(open(f"{c}/aslc_train.json")); H = json.load(open(h)); by = collections.defaultdict(list); f = np.isfinite(p[:, [0, 21], 0])
for i, r in enumerate(m):
    q = f[o[i]:o[i + 1]]; k = H[r["aslc_gloss"]]["class"]
    if k is not None and q.any(1).sum() > 2: by[k].append((r["signer"], q.all(1).sum() / q.any(1).sum()))
two = [k for k, v in by.items() if len(v) >= 3 and np.mean([s >= .5 for _, s in v]) > .5]; names = vocabulary()[0]
json.dump({"classes": sorted(two), "judged": len([k for k, v in by.items() if len(v) >= 3])}, open(out, "w")); print(len(two), "of", len(by), [names[k] for k in sorted(two)][:60])
