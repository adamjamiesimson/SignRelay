"""Could a non-linear decision do better? Boosted trees with every piece of evidence, against the logistic rule.   python trees.py TRIALS"""
import sys
from fast import *
from compare import show
from points import COLS
from sklearn.ensemble import HistGradientBoostingClassifier as Trees
X = ["sim", "next", "general", "agree", "g", "pu", "pcos", "logn", "density", "word10", "sign10", "wordstd", "signstd", "rival", "loo", "exmax", "exmin", "votes", "post", "sametop", "margin", "sim2"]
B = Bench(sys.argv[1], (3,)); d = B.d; A = np.stack([np.nan_to_num(d[c]) for c in X], 1); a, b = np.zeros(len(A)), np.zeros(len(A))
for f in B.F:
    o = np.isin(d["signer"], f); M = Trees(max_iter=120, learning_rate=.06, max_leaf_nodes=12, min_samples_leaf=150, l2_regularization=5, early_stopping=False).fit(A[~o], d["target"][~o], sample_weight=B.w[~o]); p = M.predict_proba(A[o]); a[o], b[o] = p[:, 0], np.where(d["agree"][o] > 0, 0, p[:, 1])
show("logistic, 13 features", curve(B, *B.cross(COLS), 3)); show("trees, 22 features", curve(B, a, b, 3))
