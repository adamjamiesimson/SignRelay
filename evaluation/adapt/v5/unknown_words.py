"""How the ten signs that were trained as "unknown" sit in each embedding. Development signers."""
import os, sys
sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "v4"))
from common import *
D = Data(); E4 = np.load("/home/user/data/s11/dev/emb.npy"); L4 = np.load("/home/user/data/s11/dev/logit.npy"); z = L4 - L4.max(1, keepdims=True); pu4 = (np.exp(z) / np.exp(z).sum(1, keepdims=True))[:, -1]
kind = np.where(D.rejected, 2, np.where(D.known, 0, 1)); print("signs trained as unknown:", collections.Counter(D.label[D.rejected]).most_common()); print("roles of those recordings:", collections.Counter(D.role[D.rejected]))
for n, X, pu in (("V3.1", D.E, D.pu), ("V4 L", E4, pu4)):
    print(n, "chance of unknown, median:", {t: round(float(np.median(pu[kind == j])), 3) for j, t in enumerate(("known", "never met", "trained as unknown"))}); v = collections.defaultdict(list)
    for s in D.signers:
        for j in (1, 2):
            c = {l: unit(X[(D.signer == s) & (D.label == l)].mean(0)) for l in set(D.label[(D.signer == s) & (kind == j)]) if ((D.signer == s) & (D.label == l)).sum() > 2}
            if len(c) > 2: P = np.stack(list(c.values())); S = P @ P.T; v[j].append(S[np.triu_indices(len(P), 1)].mean())
    print("   similarity between different signs of one person: never met %.3f, trained as unknown %.3f" % (np.mean(v[1]), np.mean(v[2])))
