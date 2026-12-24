"""Fragments of development clips: the first 30-60 % of the frames that show a hand, as the live segmenter cuts them when tracking
drops out inside a sign.   python partials.py CACHE SPLIT ...   -> CACHE/<split>_part.npz"""
import json, os, sys
import numpy as np
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from clip4 import assign  # noqa: E402
for s in sys.argv[2:]:
    z = {k: v for k, v in np.load(f"{sys.argv[1]}/{s}.npz").items() if k != "pts"}; o = z["offsets"]; m = json.load(open(f"{sys.argv[1]}/{s}.json")); rng = np.random.default_rng(6); R, P, D, O, M = [], [], [], [0], []
    for i, r in enumerate(m):
        x = z["raw"][o[i]:o[i + 1]]; h = np.nonzero(np.isfinite(x[:, [0, 21], 0]).any(1))[0]
        if len(h) < 8: continue
        e = h[0] + max(4, int((h[-1] - h[0] + 1) * rng.uniform(.3, .6))); x = x[:e]; R.append(x); P.append(assign(x.astype(np.float32)).astype(np.float16)); D.append(z["dropped"][o[i]:o[i] + e]); O.append(O[-1] + e); M.append({**r, "frames": int(e), "hand_frames": int((h < e).sum())})
    np.savez(f"{sys.argv[1]}/{s}_part.npz", raw=np.concatenate(R), pts=np.concatenate(P), dropped=np.concatenate(D), offsets=np.array(O, np.int64)); json.dump(M, open(f"{sys.argv[1]}/{s}_part.json", "w")); print(s, len(M))
