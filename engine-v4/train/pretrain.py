"""Self-supervised start: hide parts of the hands and rebuild them (the masked-landmark idea of SignBERT+ and BEST). No labels used.

  python pretrain.py --cache C --out RUN --splits train fs_train aslc_train [--kind tcn --dim 192 --epochs 20]
Writes RUN/best.pt for train4.py --init (heads are not transferred)."""
import argparse, json, os, sys, time
import numpy as np, torch, torch.nn as nn, torch.nn.functional as F
HERE = os.path.dirname(os.path.abspath(__file__)); sys.path[:0] = [HERE]
from data import C, Store, augment  # noqa: E402
from model import V4, prev  # noqa: E402
ap = argparse.ArgumentParser()
for k in ("cache", "out"): ap.add_argument(f"--{k}", required=True)
ap.add_argument("--splits", nargs="+", required=True); ap.add_argument("--kind", default="tcn"); ap.add_argument("--dim", type=int, default=192); ap.add_argument("--depth", type=int, default=2); ap.add_argument("--epochs", type=int, default=20); ap.add_argument("--bs", type=int, default=128); ap.add_argument("--lr", type=float, default=2e-3); a = ap.parse_args()
torch.set_num_threads(4); torch.manual_seed(0); g = torch.Generator().manual_seed(0); rng = np.random.default_rng(0); os.makedirs(a.out, exist_ok=True); st = [Store(a.cache, s) for s in a.splits]; x = np.concatenate([s.x for s in st]); ln = np.concatenate([s.len for s in st]); k = ln > 3; x, ln = x[k], ln[k]
net = V4(C + 1, 0, a.kind, a.dim, a.depth, drop=.1); dec = nn.Sequential(nn.LayerNorm(a.dim), nn.Linear(a.dim, 2 * a.dim), nn.SiLU(), nn.Linear(2 * a.dim, 126)); ps = [*net.parameters(), *dec.parameters()]; opt = torch.optim.AdamW(ps, lr=a.lr, weight_decay=.05, fused=True); spe = len(x) // a.bs; sch = torch.optim.lr_scheduler.OneCycleLR(opt, a.lr, total_steps=spe * a.epochs, pct_start=.1)


def target(X, V):
    """Hands in the body frame (what a hidden hand must be placed in) from the full, unmasked clip."""
    both = (V[:, :, 49] * V[:, :, 50])[..., None]; n = both.sum(1).clamp(min=1); c = ((X[:, :, 49, :2] + X[:, :, 50, :2]) / 2 * both).sum(1) / n; w = ((X[:, :, 49, :2] - X[:, :, 50, :2]).norm(dim=-1, keepdim=True) * both).sum(1) / n; w = w.clamp(min=.05)
    q = (X[:, :, :42, :2] - c[:, None, None]) / w[:, None, None]; z = (X[:, :, :42, 2:] - X[:, :, [0] * 21 + [21] * 21, 2:]) / w[:, None, None]; return torch.cat([q, z], -1).clamp(-6, 6), both.sum(1)[:, 0] > 0


for ep in range(a.epochs):
    t0 = time.time(); net.train(); tot = []; order = rng.permutation(len(x)); order = np.concatenate([o[np.argsort(ln[o] + rng.uniform(0, 6, len(o)))] for o in np.array_split(order, max(1, len(order) // (a.bs * 16)))])[:spe * a.bs].reshape(spe, a.bs)
    for b in rng.permutation(spe):
        j = order[b]; X, V, M = augment(torch.from_numpy(x[j, :max(8, int(ln[j].max()))].astype(np.float32)), torch.from_numpy(ln[j]), torch.zeros(len(j), dtype=torch.bool), g); T = max(8, int(M.sum(1).max())); X, V, M = X[:, :T], V[:, :T], M[:, :T]; B = len(j); Y, ok = target(X, V); V0 = V[:, :, :42].clone(); H = torch.zeros(B, T, 42, dtype=torch.bool); t = torch.arange(T)[None]; R = lambda *s: torch.rand(*s, generator=g); L = M.sum(1)
        for h in (0, 21):
            for _ in range(2): s = R(B) * L; e = s + 2 + R(B) * .25 * L; H[:, :, h:h + 21] |= ((t >= s[:, None]) & (t < e[:, None]) & (R(B, 1) < .6))[..., None]
        H |= R(B, T, 42) < .1; Vm = V.clone(); Vm[:, :, :42] *= ~H; hid = H[:, :, [0, 21]]; Vm[:, :, 53:] *= ~hid; Xm = X * Vm[..., None]
        with torch.autocast("cpu", torch.bfloat16): h, _ = net.frames(Xm, Vm, M); p = dec(h)
        w = (H & (V0 > 0) & ok[:, None, None])[..., None].float(); loss = (F.smooth_l1_loss(p.float().reshape(B, T, 42, 3), Y, reduction="none", beta=.2) * w).sum() / w.sum().clamp(min=1) / 3; opt.zero_grad(); loss.backward(); torch.nn.utils.clip_grad_norm_(ps, 1.); opt.step(); sch.step(); tot.append(loss.item())
    print(json.dumps({"ep": ep, "loss": round(float(np.mean(tot)), 4), "sec": round(time.time() - t0)}), flush=True); torch.save({"model": {n: v for n, v in net.state_dict().items() if not n.startswith(("head", "aux"))}, "ep": ep}, f"{a.out}/best.pt")
json.dump(vars(a), open(f"{a.out}/config.json", "w"), indent=1); print("done")
