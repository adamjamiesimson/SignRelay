"""Learned spaces on the averaged embedding, with twins left out of the negatives.   python nonlinear.py"""
import sys, time, itertools
import torch, torch.nn as nn, torch.nn.functional as TF
from common import *
from spaces import scatter, low_rank
torch.set_num_threads(2); D = Data(); F = folds(D.signers); TW = {frozenset(p) for p in json.load(open("twins.json"))}
mate = collections.defaultdict(set)
for p in TW: a, b = tuple(p); mate[a].add(b); mate[b].add(a)


class Net(nn.Module):
    def __init__(s, kind, W, dim=256, h=512, drop=.3):
        super().__init__(); s.kind = kind; s.L = nn.Linear(384, 384, bias=False); s.L.weight.data = torch.tensor(W.T, dtype=torch.float32); s.f = nn.Sequential(nn.Linear(384, h), nn.GELU(), nn.Dropout(drop), nn.Linear(h, 384)); nn.init.zeros_(s.f[3].weight); nn.init.zeros_(s.f[3].bias)
    def forward(s, x): z = s.L(x); return TF.normalize(z + s.f(TF.normalize(z, dim=-1) * 8) if s.kind == "mlp" else z, dim=-1)


def train(tr, kind, W, steps=1500, lr=5e-4, tau=.07, hard=.5, noise=.0, seed=0):
    torch.manual_seed(seed); rng = np.random.default_rng(seed); net = Net(kind, W); opt = torch.optim.AdamW(net.parameters(), lr=lr, weight_decay=.01); X = unit(D.E @ W); B = {}
    for s in tr:
        by = collections.defaultdict(list)
        for i in np.flatnonzero(D.signer == s): by[D.label[i]].append(i)
        n = [l for l in sorted(by) if len(by[l]) >= 2]; C = unit(np.array([X[by[l]].mean(0) for l in n])); B[s] = ([np.array(by[l]) for l in n], n, np.argsort(-(C @ C.T), 1)[:, :40])
    for t in range(steps):
        s = tr[rng.integers(len(tr))]; rec, n, near = B[s]
        if rng.random() < hard: c = np.unique(np.concatenate([near[j][:12] for j in rng.permutation(len(n))[:14]]))
        else: c = rng.permutation(len(n))[:120]
        i = np.concatenate([rng.permutation(rec[j])[:4] for j in c]); y = np.concatenate([[j] * min(4, len(rec[j])) for j in c]); lab = np.array(n)[y]
        same = torch.tensor(y[:, None] == y[None]); tw = torch.tensor(np.array([[b in mate[a] for b in lab] for a in lab])) if any(l in mate for l in lab) else torch.zeros_like(same)
        net.train(); z = net(torch.from_numpy(D.E[i])); G = torch.from_numpy(PROTO); g = net(G); own = torch.tensor(D.cls[i]); S = z @ z.T / tau; S.fill_diagonal_(-1e4); S = S.masked_fill(tw, -1e4); K = z @ g.T / tau; r = torch.arange(len(i)); K[r[own >= 0], own[own >= 0]] = -1e4
        # prototypes from the sign's other recordings compete with everything else the person signs, and with the general words
        pos = same.float(); pos.fill_diagonal_(0); den = torch.logsumexp(torch.cat([S, K], 1), 1, keepdim=True); loss = -(((S - den) * pos).sum(1) / pos.sum(1).clamp(min=1))[pos.sum(1) > 0].mean(); opt.zero_grad(); loss.backward(); opt.step()
        for gr in opt.param_groups: gr["lr"] = lr * (1 - t / steps)
    net.eval()
    with torch.no_grad(): return net(torch.from_numpy(D.E)).numpy()


if __name__ == "__main__":
    W = {id(f): low_rank(scatter([s for s in D.signers if s not in f])[0], .05, 32) for f in F}; tr = {id(f): [s for s in D.signers if s not in f] for f in F}
    jobs = {"whitened": None, "linear": ("linear",), "mlp": ("mlp",), "mlp, tau .15": ("mlp", dict(tau=.15)), "mlp, no hard negatives": ("mlp", dict(hard=0.))}
    for name, j in jobs.items():
        t0 = time.time(); Z = {id(f): unit(D.E @ W[id(f)]) if j is None else train(tr[id(f)], j[0], W[id(f)], **(j[1] if len(j) > 1 else {})) for f in F}; out = []
        for size, k, rep in ((25, 3, 4), (100, 3, 3), (250, 3, 2), (100, 1, 3)):
            per = {}
            for f in F:
                Y = Z[id(f)]
                for s in f:
                    v = []
                    for names, ex, q, t in D.draws(s, size, k, rep): m = ~has_twin(D, q, t, names, TW); v.append(detection(Y[q[m]] @ unit(Y[ex].mean(1)).T, t[m]))
                    if v: per[s] = np.nanmean(v, 0)
            out.append(" ".join("%5.1f" % x for x in report(per)))
        print(f"{name:24s}", " | ".join(out), round(time.time() - t0), "s", flush=True)
