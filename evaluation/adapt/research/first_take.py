"""Can the first take of a new sign be recognised as a sign the user already taught?   first_take.py PREFIX
Needs PREFIX.dtw.bin (variants.mjs PREFIX dtw). A take is compared with every other sign the signer taught.
genuine: the closest *other* sign must stay further away than the limit. planted: the take really is a taught sign."""
import collections, sys
import numpy as np
from data import Cohort
import representations
from whitening import apply, low_rank

C = Cohort(sys.argv[1]); representations.C, representations.E = C, C.emb
d = np.fromfile(sys.argv[1] + ".dtw.bin", np.float32).reshape(-1, 3); D = collections.defaultdict(dict)
for i, j, v in d: D[int(i)][int(j)] = v
rows = collections.defaultdict(list)
for s in C.signers:
    T = apply(C.emb, low_rank(representations.within_class([x for x in C.signers if x != s]), .05, 64)); pool, tests = C.pools(s)  # space fitted without this signer
    for label, clips in tests.items():
        for i in clips:
            near = lambda l: (lambda v: np.mean(sorted(v)[:2]) if v else np.nan)([D[i][j] for j in pool[l][:3] if j in D[i]])
            def proto(l): m = T[pool[l][:3]].mean(0); return float(T[i] @ m / np.linalg.norm(m))
            full = [l for l in pool if len(pool[l]) >= 3]
            if label not in full: continue
            rng = np.random.default_rng(i); others = list(rng.permutation([l for l in full if l != label])[:19])
            rows["signer"].append(s); rows["genuine_d"].append(np.nanmin([near(l) for l in others])); rows["planted_d"].append(near(label))
            rows["genuine_s"].append(max(proto(l) for l in others)); rows["planted_s"].append(proto(label))
R = {k: np.array(v) for k, v in rows.items()}; print(len(R["signer"]), "takes,", len(C.signers), "signers, 19 other taught signs")
for name, g, p, limits in (("landmark distance below", -R["genuine_d"], -R["planted_d"], np.arange(.1, .65, .05)), ("similarity above", R["genuine_s"], R["planted_s"], np.arange(.4, .85, .05))):
    for x in limits:
        t = -x if "distance" in name else x; print(f"{name} {x:.2f}: genuine takes questioned {100 * np.mean(g > t):5.1f} %   planted takes found {100 * np.mean(p > t):5.1f} %")
