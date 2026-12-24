"""Dump clips prepared in Python for parity.mjs.  python parity.py CACHE SPLIT PREFIX [N]"""
import json, os, sys
import numpy as np
sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "train"))
from clip4 import assign, prepare  # noqa: E402
c, s, out = sys.argv[1:4]; n = int(sys.argv[4]) if len(sys.argv) > 4 else 400; z = np.load(f"{c}/{s}.npz"); o, p = z["offsets"], z["raw"]; I = np.random.default_rng(0).permutation(len(o) - 1)[:n]; R, Q, L = [], [], []
for i in I:
    r = p[o[i]:o[i + 1]].astype(np.float32); q = prepare(assign(r)) or (np.zeros((48, 55, 3), np.float32), np.zeros((48, 55), np.float32), np.zeros(48, np.float32)); R.append(r); Q.append(q); L.append(len(r))
np.concatenate(R).tofile(out + ".raw"); json.dump(L, open(out + ".json", "w")); [np.stack([q[k] for q in Q]).astype(np.float32).tofile(f"{out}.{e}") for k, e in enumerate("xvm")]
