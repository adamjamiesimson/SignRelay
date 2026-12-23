"""Which non-linear decision, on which evidence?   python shape.py TRIALS NAME..."""
import sys, time
from fast import *
from compare import show
from sklearn.ensemble import HistGradientBoostingClassifier as Trees
from sklearn.neural_network import MLPClassifier
CORE = ["sim", "next", "general", "agree", "g", "pu", "pcos", "logn", "density"]; CROWD = CORE + ["word10", "sign10"]; ALL = CROWD + ["wordstd", "signstd", "rival", "loo", "exmax", "exmin", "votes", "post", "sametop", "margin", "sim2"]
OWN = CORE + ["exmax", "exmin", "votes", "loo"]; GEN = CORE + ["post", "sametop", "margin"]


def trees(A, y, w, additive=False): M = Trees(max_iter=120, learning_rate=.06, max_leaf_nodes=2 if additive else 12, min_samples_leaf=150, l2_regularization=5, early_stopping=False, **({"max_iter": 400} if 0 else {})).fit(A, y, sample_weight=w); return M.predict_proba


def mlp(h, epochs=12, decay=1e-3, seeds=3):
    """Small network. Weighted by resampling, since every signer and cell must count the same."""
    import torch
    torch.set_num_threads(1)
    def run(A, y, w):
        mu, sd = A.mean(0), A.std(0) + 1e-6; Z = torch.tensor(np.clip((A - mu) / sd, -4, 4), dtype=torch.float32); Y = torch.tensor(y); W = torch.tensor(w, dtype=torch.float32); nets = []
        for s in range(seeds):
            torch.manual_seed(s); L = torch.nn; N = L.Sequential(L.Linear(A.shape[1], h), L.Tanh(), L.Linear(h, 3)); opt = torch.optim.AdamW(N.parameters(), lr=1e-2, weight_decay=decay); steps = epochs * (len(Z) // 1024); sch = torch.optim.lr_scheduler.OneCycleLR(opt, 2e-2, total_steps=steps)
            for _ in range(steps): i = torch.randint(len(Z), (1024,)); l = (L.functional.cross_entropy(N(Z[i]), Y[i], reduction="none") * W[i]).mean(); opt.zero_grad(); l.backward(); opt.step(); sch.step()
            nets.append(N.eval())
        def f(Q):
            with torch.no_grad(): q = torch.tensor(np.clip((Q - mu) / sd, -4, 4), dtype=torch.float32); return sum(torch.softmax(n(q), 1) for n in nets).numpy() / seeds
        return f
    return run


JOBS = {"trees core": (trees, CORE), "trees crowd": (trees, CROWD), "trees own examples": (trees, OWN), "trees V3.1 detail": (trees, GEN), "trees all": (trees, ALL), "additive all": (lambda A, y, w: trees(A, y, w, True), ALL),
        "net 8 core": (mlp(8), CORE), "net 16 core": (mlp(16), CORE), "net 16 crowd": (mlp(16), CROWD), "net 16 all": (mlp(16), ALL), "net 32 all": (mlp(32), ALL)}


def cross(B, make, cols):
    d = B.d; A = np.stack([np.nan_to_num(d[c]) for c in cols], 1).astype(float); a, b = np.zeros(len(A)), np.zeros(len(A))
    for f in B.F: o = np.isin(d["signer"], f); p = make(A[~o], d["target"][~o], B.w[~o])(A[o]); a[o], b[o] = p[:, 0], np.where(d["agree"][o] > 0, 0, p[:, 1])
    return a, b


if __name__ == "__main__":
    B = Bench(sys.argv[1], (3,))
    for n in sys.argv[2:]: t = time.time(); show(f"{n} ({len(JOBS[n][1])})", curve(B, *cross(B, *JOBS[n]), 3))
