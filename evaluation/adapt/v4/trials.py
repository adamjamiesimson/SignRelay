"""One table of trials for every idea about the decision: python trials.py OUT.npz BLEND PRIOR [EXAMPLES [HIDDEN]]
HIDDEN is the share of taught words taken out of V3.1's vocabulary, as if it had never known them. That is how someone's own signs look to it.
Each row is one recording against one random personal vocabulary, with all evidence that could be used."""
import sys, time, itertools
from common import *
from spaces import scatter, low_rank
from align import *
PLAN = {5: 4, 10: 4, 25: 3, 50: 2, 100: 2, 250: 1, 400: 1}


def build(D, plan=PLAN, ks=(3, 1, 5, 2), verify=False, seed=0, space=None, blend=0., lam=0, hide=0.):
    F = folds(D.signers); out = collections.defaultdict(list); pairs = []; base = 0; W0 = None
    if verify: A = aspects(D.pts, D.len); tok = unit_tokens(D.tok)
    lp = np.log(np.clip(D_post(D), 1e-6, 1)); lp = unit(lp - lp.mean(1, keepdims=True))
    for f in F if space is None else [D.signers]:
        SC = scatter([s for s in D.signers if s not in f])[0] if space is None else space; M0 = low_rank(SC, .05, 32); X0 = unit(D.E @ M0); G0 = unit(PROTO @ M0)
        for s, k, (size, rep) in itertools.product(f, ks, plan.items()):
            for turn, (names, ex, q, t) in enumerate(D.draws(s, size, k, rep, seed)):
                X, G = X0, G0; known = np.array([CLASS.get(l, -1) for l in names]); rng = np.random.default_rng(int(hashlib.sha256(f"hide|{s}|{size}|{turn}|{hide}".encode()).hexdigest()[:8], 16)); gone = known[(known >= 0) & (rng.random(len(known)) < hide)]; V = without(D, q, gone, rng)
                if lam and k > 1:      # how this person varies, learned from all their signs together
                    e = D.E[ex]; e = (e - e.mean(1, keepdims=True)).reshape(-1, SIZE) * np.sqrt(k / (k - 1)); m = len(ex) * (k - 1); M = low_rank((SC * lam + m * e.T @ e / len(e)) / (m + lam), .05, 32); X = unit(D.E @ M); G = unit(PROTO @ M)
                Q = X[q]; Ex = X[ex]; own = np.where(np.isin(known, gone), -1, known); w = np.ones((len(ex), k))
                if k > 2: a = (np.einsum("nkd,njd->nkj", Ex, Ex).sum(2) - 1) / (k - 1); w = np.exp(8 * (a - a.max(1, keepdims=True)))
                w = w / w.sum(1, keepdims=True); P = (w[..., None] * Ex).sum(1)
                if blend: near = (unit(P) * G[own]).sum(1); P = P + (np.where(own >= 0, blend / k, 0) * np.clip((near - .2) / .3, 0, 1))[:, None] * G[own]      # the general word as one more example, if it is the same sign
                P = unit(P); S = Q @ P.T; B = Q @ G.T; B[:, gone] = -1; n = len(q); r = np.arange(n); o = np.argsort(-S, 1)[:, :3]; b = o[:, 0]; sim = S[r, b]
                own_word = own[b]; B2 = B.copy(); has = own_word >= 0; B2[r[has], own_word[has]] = -1; tb = -np.sort(-B2, 1)[:, :20]; ts = -np.sort(-S, 1)[:, 1:11]
                PP = P @ P.T - 2 * np.eye(len(P)); PG = P @ G.T; PG[:, gone] = -1; PG[has_own := np.flatnonzero(own >= 0), own[has_own]] = -1; rival = np.maximum(PP.max(1), PG.max(1)); dens = np.sort(np.c_[PP, PG], 1)[:, -10:].mean(1)
                loo = np.array([np.mean([e[j] @ unit(np.delete(e, j, 0).mean(0)) for j in range(k)]) for e in Ex]) if k > 1 else np.full(len(Ex), np.nan)
                each = np.einsum("nd,nkd->nk", Q, Ex[b]); allx = Q @ Ex.reshape(-1, SIZE).T; ow = np.repeat(np.arange(len(P)), k); nn = -np.sort(-allx, 1)[:, :5]; ni = ow[np.argsort(-allx, 1)[:, :5]]
                d = dict(sim=sim, next=np.minimum(sim - ts[:, 0], .5), general=sim - tb[:, 0], best=np.array(names)[b], second=np.array(names)[o[:, 1]], sim2=S[r, o[:, 1]], word10=tb[:, :10].mean(1), word20=tb.mean(1), wordstd=B2.std(1), wordmean=B2.mean(1), sign10=ts.mean(1), signmean=S.mean(1), signstd=S.std(1),
                         rival=rival[b], nextout=np.minimum(sim - np.where(PP[b] > .7, -1, np.where(np.arange(len(P))[None] == b[:, None], -1, S)).max(1), .5), many=np.log1p((PP[b] > .7).sum(1)), pair=PP[b, o[:, 1]], density=dens[b], loo=loo[b], exmax=each.max(1), exmin=each.min(1), votes=(ni[:, :3] == b[:, None]).mean(1), post=np.einsum("nd,nkd->nk", lp[q], lp[ex[b]]).mean(1), sametop=(D.top[q][:, None] == D.top[ex[b]]).mean(1),
                         top=np.array(CLASSES)[V["top"]], g=logit(V["p1"]), pu=V["pu"], pcos=V["pcos"], margin=V["margin"], accepted=V["accepted"], hide=np.full(n, hide), noword=(own[b] < 0) * 1., tnew=np.array([c >= 0 and own[c] < 0 for c in t]), truth=D.label[q], group=np.where(t >= 0, 0, -t), okrank=np.array([(o_ == t_).argmax() if t_ in o_ else -1 for o_, t_ in zip(o, t)]),
                         signer=np.full(n, s), size=np.full(n, size), k=np.full(n, k), turn=np.full(n, turn), clip=q, twin=has_twin(D, q, t, names, D.twins), mate=np.array([any(len(p & set(names)) == 2 and D.label[i] in p for p in D.twins) for i in q]))
                d["agree"] = (d["top"] == d["best"]) * 1.
                for c in range(2):
                    d[f"p{c}"] = np.arange(base, base + n) if False else np.full(n, len(pairs)); pairs.append((np.repeat(q, k), ex[o[:, c]].reshape(-1), k)); 
                for a_, v in d.items(): out[a_].append(v)
    d = {a: np.concatenate(v) for a, v in out.items()}
    if verify:
        key_ = np.concatenate([a.astype(np.int64) * 10 ** 6 + b for a, b, _ in pairs]); u, inv = np.unique(key_, return_inverse=True); print(len(key_), "comparisons,", len(u), "different", flush=True); Z = compare(tok, A, D.len, u // 10 ** 6, u % 10 ** 6)[inv]; at = 0; V = {0: [], 1: []}
        for m, (a, b, k) in enumerate(pairs): v = Z[at:at + len(a)].reshape(-1, k, Z.shape[1]); at += len(a); V[m % 2].append(np.concatenate([np.nanmean(v, 1), np.nanmin(v[..., :1], 1)], 1))
        for c in (0, 1): d[f"v{c}"] = np.concatenate(V[c])
    del d["p0"], d["p1"]; return d


def without(D, q, gone, rng):
    """V3.1's answer for these recordings if it had never known the classes in `gone`. The same policy as in Data. What it thinks of the other words
    keeps its proportions. How strongly it says "unknown" to a hidden word is drawn from what it says to signs it really does not know."""
    if not len(gone): return {a: getattr(D, a)[q] for a in ("top", "p1", "pu", "pcos", "margin", "accepted")}
    z = np.array(np.load(f"{D.folder}/logit.npy", mmap_mode="r")[q]) / POLICY["temperature"]; z = z[:, :-1]; z[:, gone] = -np.inf; k = np.exp(z - z.max(1, keepdims=True)); real = D.pu[(D.role == "unknown") | (~D.known & (D.role == "test"))]
    pu = np.where(np.isin(D.cls[q], gone), rng.choice(real, len(q)), D.pu[q]); k *= ((1 - pu) / k.sum(1))[:, None]
    o = np.argsort(-k, 1)[:, :2]; r = np.arange(len(k)); p1, p2 = k[r, o[:, 0]], k[r, o[:, 1]]; pcos = (D.E[q] * PROTO[o[:, 0]]).sum(1); P = POLICY
    return dict(top=o[:, 0], p1=np.clip(p1, 1e-9, 1 - 1e-7), pu=pu, pcos=pcos, margin=p1 - p2, accepted=(pu < P["max_unknown"]) & (p1 >= P["min_top1"]) & (p1 - p2 >= (P["min_margin"] or 0)) & (pcos >= P["min_proto"]))


def D_post(D):
    z = np.array(np.load(f"{D.folder}/logit.npy")); z = z - z.max(1, keepdims=True); p = np.exp(z); return (p / p.sum(1, keepdims=True))[:, :-1]


def load():
    D = Data(); D.folder = CACHE; X = unit(D.E @ low_rank(scatter(D.signers)[0], .05, 32)); D.twins = {frozenset(p) for p in json.load(open(os.path.join(os.path.dirname(os.path.abspath(__file__)), "twins.json")))}; return D


if __name__ == "__main__":
    import warnings; warnings.filterwarnings("ignore"); t0 = time.time(); D = load(); print(len(D.twins), "twin pairs:", ", ".join(sorted("/".join(sorted(p)) for p in D.twins)))
    d = build(D, blend=float(sys.argv[2]), lam=float(sys.argv[3]), ks=tuple(map(int, (sys.argv[4] if len(sys.argv) > 4 else "3,1,5,2").split(","))), hide=float(sys.argv[5]) if len(sys.argv) > 5 else 0.); np.savez(sys.argv[1], **d); print(len(d["truth"]), "trials", collections.Counter(d["group"]), round(time.time() - t0), "s")
