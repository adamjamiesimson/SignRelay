"""A learned matching space: a small network on V3.1's frozen per-frame features.   python metric.py FOLD [epochs] [tag]
Trained on other people's signs only: one person's repeats of a sign belong together, that person's other signs do not."""
import sys, time
import torch, torch.nn as nn, torch.nn.functional as TF
from common import *
from align import aspects, unit_tokens
torch.manual_seed(0); torch.set_num_threads(1)
DIM = 128


class Head(nn.Module):
    """Adds what the averaged embedding lost: attention over time, on frame features plus hand detail."""
    def __init__(s, extra, d=128, q=4, drop=.2):
        super().__init__(); s.a = nn.Linear(384, d); s.b = nn.Linear(extra, d) if extra else None; s.n = nn.LayerNorm(d); s.c = nn.Conv1d(d, d, 5, padding=2, groups=8); s.att = nn.Linear(d, q); s.out = nn.Linear(q * d + 384, DIM); s.drop = nn.Dropout(drop); s.pos = nn.Linear(3, d)
        s.base = nn.Linear(384, DIM, bias=False)
    def forward(s, t, x, m, e):
        n = m.sum(1, keepdim=True); u = (torch.arange(m.shape[1])[None] / (n - 1).clamp(min=1)).clamp(max=1); h = s.a(t) + s.pos(torch.stack([u, (np.pi * u).sin(), (np.pi * u).cos()], -1))
        if s.b is not None: h = h + s.b(x)
        h = s.n(h) * m[..., None]; h = h + s.drop(TF.silu(s.c(h.transpose(1, 2)).transpose(1, 2))) * m[..., None]; w = s.att(h).masked_fill(m[..., None] == 0, -1e4).softmax(1)
        return TF.normalize(s.base(e) + .3 * s.out(s.drop(torch.cat([(w.transpose(1, 2) @ h).flatten(1), e], 1))), dim=-1)


def extra(D):
    A = aspects(D.pts, D.len); return np.concatenate([np.where(A[n][1][..., None], A[n][0], 0).reshape(len(D.rows), 48, -1) for n in ("bend", "spread", "palm", "place", "motion", "between", "hands")], -1).astype(np.float32)


def train(D, tok, x, idx, epochs, P=40, K=4, lr=2e-3, tau=.1, verbose=True):
    rng = np.random.default_rng(0); by = collections.defaultdict(lambda: collections.defaultdict(list))
    for i in idx: by[D.signer[i]][D.label[i]].append(i)
    by = {s: {l: v for l, v in g.items() if len(v) >= 2} for s, g in by.items()}; people = sorted(by); size = np.array([len(by[s]) for s in people]); mu, sd = x[idx][:, ::4].mean((0, 1)), x[idx][:, ::4].std((0, 1)) + 1e-3
    x = np.clip((x - mu) / sd, -4, 4); net = Head(x.shape[-1]); W0 = torch.tensor(D._white, dtype=torch.float32); net.base.weight.data = W0.T.clone()
    opt = torch.optim.AdamW([{"params": [p for n, p in net.named_parameters() if "base" not in n]}, {"params": net.base.parameters(), "lr": lr / 10}], lr=lr, weight_decay=.05); steps = int(epochs * size.sum() / P); sched = torch.optim.lr_scheduler.OneCycleLR(opt, [lr, lr / 10], total_steps=steps); t0 = time.time(); L = 0
    F_ = lambda i: (torch.from_numpy(tok[i]), torch.from_numpy(x[i]), torch.from_numpy((np.arange(48)[None] < D.len[i][:, None]).astype(np.float32)), torch.from_numpy(D.E[i]))
    for step in range(steps):
        s = people[rng.choice(len(people), p=size / size.sum())]; labels = list(by[s])
        if step % 2:   # half the batches: a sign together with its closest neighbours in the current average space
            c = labels[rng.integers(len(labels))]; Cn = D._near[s]; labels = [l for l in Cn[c] if l in by[s]][:P]
        else: labels = [labels[j] for j in rng.permutation(len(labels))[:P]]
        i = np.array([j for l in labels for j in rng.permutation(by[s][l])[:K]]); y = torch.tensor([n for n, l in enumerate(labels) for _ in by[s][l][:K]]); net.train(); z = net(*F_(i)); S = z @ z.T / tau; S.fill_diagonal_(-1e4); same = (y[:, None] == y[None]).float(); same.fill_diagonal_(0)
        loss = -((S.log_softmax(1) * same).sum(1) / same.sum(1).clamp(min=1)).mean(); opt.zero_grad(); loss.backward(); nn.utils.clip_grad_norm_(net.parameters(), 1.); opt.step(); sched.step(); L += loss.item()
        if verbose and (step + 1) % 200 == 0: print(step + 1, "of", steps, round(L / 200, 3), round(time.time() - t0), "s", flush=True); L = 0
    net.eval()
    def embed(i):
        with torch.no_grad(): return np.concatenate([net(*F_(i[a:a + 512])).numpy() for a in range(0, len(i), 512)])
    return embed, net


def prepare(D, F):
    from spaces import scatter, lda_soft, low_rank
    tr = [s for s in D.signers if s not in F]; W, B = scatter(tr); M = low_rank(W, .05, 32); X = unit(D.E @ M); w, V = np.linalg.eigh(np.cov(X[np.isin(D.signer, tr)].T)); D._white = M @ V[:, ::-1][:, :DIM]; D._near = {}
    for s in tr:
        by = collections.defaultdict(list)
        for i in np.flatnonzero(D.signer == s): by[D.label[i]].append(i)
        n = sorted(by); C = unit(np.array([X[by[l]].mean(0) for l in n])); o = np.argsort(-(C @ C.T), 1); D._near[s] = {l: [n[j] for j in o[a][:60]] for a, l in enumerate(n)}
    return M


if __name__ == "__main__":
    f, epochs, tag = int(sys.argv[1]), float(sys.argv[2]) if len(sys.argv) > 2 else 10, sys.argv[3] if len(sys.argv) > 3 else "m"
    D = Data(); F = folds(D.signers)[f]; M = prepare(D, F); tok = unit_tokens(D.tok); x = extra(D); idx = np.flatnonzero(~np.isin(D.signer, F)); embed, net = train(D, tok, x, idx, epochs); test = np.flatnonzero(np.isin(D.signer, F))
    np.savez(f"/home/user/data/c4/{tag}-{f}.npz", i=test, z=embed(test)); X = unit(D.E @ M); Z = np.zeros((len(D.rows), DIM), np.float32); Z[test] = embed(test); C = unit(D.E @ D._white); print(sum(p.numel() for p in net.parameters()), "weights")
    for size, k, rep in ((25, 3, 4), (100, 3, 2), (250, 3, 1), (100, 1, 2)):
        for n, Y in (("whitened", X), ("first 128", C), ("learned", Z)):
            v = {s: np.nanmean([detection(Y[q] @ unit(Y[ex].mean(1)).T, t) for _, ex, q, t in D.draws(s, size, k, rep)], 0) for s in F if len(D.signs(s, k)) >= .9 * size}
            if v: print(f"fold {f} {size}x{k} {n:10s}", " ".join("%5.1f" % a for a in report(v)), flush=True)
