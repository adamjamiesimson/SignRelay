"""Shared by the 4.0 research. Development signers only."""
import base64, collections, hashlib, json, os
import numpy as np

ROOT = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "..", "..")
CACHE = os.environ.get("ADAPT_CACHE", "/home/user/data/c4/dev")
key = lambda s: "".join(c for c in s.upper() if c not in " -_'’")
MODEL = os.environ.get("ADAPT_MODEL", os.path.join(ROOT, "public/models/asl-v31"))      # folder with meta.json and policy-strict.json of the model being fitted
_meta = json.load(open(f"{MODEL}/meta.json"))
PROTO = np.frombuffer(base64.b64decode(_meta["prototypes_b64"]), np.float32).reshape(len(_meta["classes"]), -1); SIZE = PROTO.shape[1]
CLASSES = [key(c) for c in _meta["classes"]]; CLASS = {c: i for i, c in enumerate(CLASSES)}
POLICY = json.load(open(f"{MODEL}/policy-strict.json"))
unit = lambda a: a / (np.linalg.norm(a, axis=-1, keepdims=True) + 1e-9)
logit = lambda p: np.log(np.clip(p, 1e-4, 1 - 1e-4) / (1 - np.clip(p, 1e-4, 1 - 1e-4)))


class Data:
    def __init__(self, folder=CACHE, tokens=False):
        self.rows = json.load(open(f"{folder}/rows.json")); load = lambda n: np.load(f"{folder}/{n}.npy", mmap_mode="r")
        self.E = np.array(load("emb")); self.len = np.array(load("len")); self.tok, self.pts = (load(n) if os.path.exists(f"{folder}/{n}.npy") else None for n in ("tok", "pts"))
        z = np.array(load("logit")) / POLICY["temperature"]; z = np.exp(z - z.max(1, keepdims=True)); z /= z.sum(1, keepdims=True)
        self.pu, k = z[:, -1], z[:, :-1]; o = np.argsort(-k, 1)[:, :2]; r = np.arange(len(k)); self.top = o[:, 0]; self.p1, p2 = k[r, o[:, 0]], k[r, o[:, 1]]
        self.pcos = (self.E * PROTO[self.top]).sum(1); self.margin = self.p1 - p2; P = POLICY
        self.accepted = (self.pu < P["max_unknown"]) & (self.p1 >= P["min_top1"]) & (self.margin >= (P["min_margin"] or 0)) & (self.pcos >= P["min_proto"])
        self.label = np.array([key(r["label"]) for r in self.rows]); self.signer = np.array([r["signer"] for r in self.rows]); self.role = np.array([r["role"] for r in self.rows])
        self.known = np.array([bool(r["known_to_general"]) for r in self.rows]); self.rejected = np.array([r.get("oov_group") == "train_as_unknown" for r in self.rows])      # V3.1 was trained to call these signs unknown
        self.order = np.array([r["order"] for r in self.rows]); self.signers = sorted(set(self.signer))
        self.cls = np.array([CLASS.get(l, -1) for l in self.label])

    def signs(self, s, k):
        """Signs of one person with k examples and a test: {label: (example rows, test rows)}."""
        ex, te = collections.defaultdict(list), collections.defaultdict(list)
        for i in np.flatnonzero(self.signer == s):
            if self.role[i] == "enrol": ex[self.label[i]].append(i)
            elif self.role[i] == "test": te[self.label[i]].append(i)
        return {l: (sorted(v, key=lambda i: self.order[i]), te[l]) for l, v in sorted(ex.items()) if len(v) >= k and te[l]}

    def draws(self, s, size, k, repeats, seed=0, others=150):
        """Yields (labels, examples [n, k], queries, truth) where truth is a column, -1 for another word V3.1 knows, -2 for a sign nobody knows."""
        signs = self.signs(s, k); names = np.array(sorted(signs))
        if len(names) < .9 * size: return
        rng = np.random.default_rng(int(hashlib.sha256(f"{s}|{size}|{seed}".encode()).hexdigest()[:8], 16)); unknown = np.flatnonzero((self.signer == s) & (self.role == "unknown")); spare = np.flatnonzero((self.signer == s) & (self.role == "untaught"))
        for _ in range(repeats):
            chosen = sorted(rng.permutation(names)[:size]); inside = set(chosen); X = np.array([signs[l][0][:k] for l in chosen])
            q = [(i, c) for c, l in enumerate(chosen) for i in signs[l][1]]
            rest = [signs[l][1][-1] for l in names if l not in inside] + [i for i in spare if self.label[i] not in inside]
            q += [(i, -1 if self.known[i] else -2) for i in rng.permutation(np.array(rest, int))[:others]] + [(i, -2) for i in unknown]
            yield chosen, X, np.array([i for i, _ in q]), np.array([c for _, c in q])


def folds(signers, n=6):
    """Signer-disjoint groups with a mix of large and small vocabularies."""
    o = sorted(signers, key=lambda s: hashlib.sha256(("fold" + s).encode()).hexdigest()); return [o[i::n] for i in range(n)]


def report(per):
    """per: {signer: [first right %, recall at 2 % false matches, at 5 %, at 10 %, AUC]} averaged over signers"""
    return np.nanmean(np.array(list(per.values())), 0)


def detection(S, truth, negatives=None):
    """S [queries, signs]. Negatives: every sign that was not taught."""
    b = S.argmax(1); m = S.max(1); t = truth >= 0; ok = t & (b == truth); n = np.sort(m[~t])[::-1]
    if len(n) < 20: return [100 * ok[t].mean()] + [np.nan] * 4
    at = [100 * (ok & (m > n[int(p * len(n))]))[t].mean() for p in (.02, .05, .1)]
    from scipy.stats import rankdata
    r = rankdata(np.r_[n, m[ok]]); auc = (r[len(n):].sum() - ok.sum() * (ok.sum() + 1) / 2) / (ok.sum() * len(n)); return [100 * ok[t].mean(), *at, 100 * auc]


def twin_pairs(D, X, least=.8):
    """Word pairs that several people sign alike: average similarity of their own averages. Found on development signers, and used only to
    explain results: twins always stay in the headline numbers."""
    pair = collections.defaultdict(list)
    for s in D.signers:
        by = collections.defaultdict(list)
        for i in np.flatnonzero(D.signer == s): by[D.label[i]].append(i)
        names = [l for l in sorted(by) if len(by[l]) >= 2]; P = unit(np.array([X[by[l]].mean(0) for l in names])); N = np.triu(P @ P.T, 1)
        for a, b in zip(*np.nonzero(N > .3)): pair[names[a], names[b]].append(N[a, b])
        seen = {n for n in names}
        for (a, b), v in pair.items():
            if a in seen and b in seen: v.extend([0.] * 0)
    return {frozenset(p): float(np.mean(v)) for p, v in pair.items() if len(v) >= 2 and np.mean(v) >= least}


def has_twin(D, q, truth, chosen, twins):
    """Untaught queries whose twin was taught."""
    inside = set(chosen); near = collections.defaultdict(set)
    for p in twins: a, b = tuple(p); near[a].add(b); near[b].add(a)
    return np.array([t < 0 and bool(near[D.label[i]] & inside) for i, t in zip(q, truth)])
