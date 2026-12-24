"""Self-supervised pre-training of the V4.1 encoder on every track L clip, whatever its language and without its label.

  python pre41.py --cache C --out RUN [--tasks mask order contrast forecast coord] [--epochs 8]
mask      hide one hand for a stretch of frames, rebuild its points in the body frame (needs the other hand and the motion around the gap)
order     is the second half of the clip where it belongs, or were the halves swapped / the clip played backwards? (3 classes)
contrast  two views of one clip (other camera turn, speed, tracking loss, mirroring) must have near embeddings, other clips far ones
forecast  from the frames so far, the wrists' and fingertips' movement 4 frames ahead (causal: future frames are masked)
coord     how the hands work together: correlation of their speeds, distance and which one leads, computed from the clip itself
The written best.pt loads with train41.py --init. Nothing here reads a sign label.
"""
import argparse, copy, json, math, os, sys, time
import numpy as np, torch, torch.nn as nn, torch.nn.functional as F
HERE = os.path.dirname(os.path.abspath(__file__)); sys.path[:0] = [HERE]
import data41 as D  # noqa: E402
from train4 import build  # noqa: E402
TIP = [0, 4, 8, 12, 16, 20]


def body(X, V):
    """Points in the clip's body frame: origin between the shoulders, unit = shoulder width."""
    o = (V[:, :, 49] * V[:, :, 50])[..., None]; n = o.sum(1).clamp(min=1); c = ((X[:, :, 49, :2] + X[:, :, 50, :2]) / 2 * o).sum(1) / n; w = ((X[:, :, 49, :2] - X[:, :, 50, :2]).norm(dim=-1, keepdim=True) * o).sum(1) / n; w = torch.where(w > .05, w, torch.full_like(w, .4)); return ((X[..., :2] - c[:, None, None]) / w[:, None, None]).clamp(-4, 4)


class Pre(nn.Module):
    def __init__(self, enc, d): super().__init__(); self.enc = enc; self.rec = nn.Linear(d, 84); self.ordr = nn.Sequential(nn.Linear(2 * d, d), nn.SiLU(), nn.Linear(d, 3)); self.proj = nn.Sequential(nn.Linear(d, d), nn.SiLU(), nn.Linear(d, 128)); self.fut = nn.Linear(d, 24); self.co = nn.Linear(d, 5)
    def pool(self, h, m): return (h * m[..., None]).sum(1) / m.sum(1, keepdim=True).clamp(min=1)


def main():
    ap = argparse.ArgumentParser(); ap.add_argument("--cache", required=True); ap.add_argument("--out", required=True); ap.add_argument("--tasks", nargs="+", default=["mask", "order", "contrast", "forecast", "coord"]); ap.add_argument("--epochs", type=int, default=8); ap.add_argument("--dim", type=int, default=256); ap.add_argument("--kind", default="tcn"); ap.add_argument("--bs", type=int, default=128); ap.add_argument("--lr", type=float, default=2e-3); ap.add_argument("--seed", type=int, default=0); ap.add_argument("--threads", type=int, default=4)
    a = ap.parse_args(); torch.set_num_threads(a.threads); torch.manual_seed(a.seed); g = torch.Generator().manual_seed(a.seed); rng = np.random.default_rng(a.seed); os.makedirs(a.out, exist_ok=True); st = {s: D.load(a.cache, s) for s in ("train", "fs_train", "swl_train", "slma_train")}; B = D.bank([st["swl_train"], st["slma_train"]])
    x = np.concatenate([s.x for s in st.values()]); ln = np.concatenate([s.len for s in st.values()]); one = np.concatenate([np.full(len(s.len), k == "train") for k, s in st.items()]); k = ln > 7; x, ln, one = x[k], ln[k], one[k]; kind = np.full(len(ln), 3)
    cfg = {"kind": a.kind, "dim": a.dim, "depth": 2, "k": 17, "drop": .1, "head_drop": 0., "scale": 0., "drop_feat": [], "n_aux": 0, "track": "L", "z": "long", "tasks": a.tasks}; json.dump(cfg, open(f"{a.out}/config.json", "w"), indent=1); net = Pre(build(cfg), a.dim); opt = torch.optim.AdamW(net.parameters(), a.lr, weight_decay=.05, fused=True); spe = len(ln) // a.bs; sched = torch.optim.lr_scheduler.OneCycleLR(opt, a.lr, total_steps=spe * a.epochs, pct_start=.15); print(len(ln), "clips", spe, "steps", a.tasks, flush=True); T_ = set(a.tasks)
    view = lambda j: D.augment(torch.from_numpy(x[j, :max(8, int(ln[j].max()))].astype(np.float32)), torch.from_numpy(ln[j]), torch.from_numpy(kind[j]), torch.from_numpy(one[j]), g, B, "table", .5)
    for ep in range(a.epochs):
        t0 = time.time(); net.train(); o = rng.permutation(len(ln)); o = np.concatenate([q[np.argsort(ln[q])] for q in np.array_split(o, max(1, len(o) // (a.bs * 16)))]); bs = [o[i:i + a.bs] for i in range(0, len(o) - a.bs, a.bs)]; tot = {}
        for bi in rng.permutation(len(bs)):
            j = bs[bi]; X, V, M = view(j); T = max(8, int(M.sum(1).max())); X, V, M = X[:, :T], V[:, :T], M[:, :T]; n = len(j); t = torch.arange(T)[None]; L = M.sum(1); G = body(X, V); loss = 0.; W = V
            hidden = None
            if "mask" in T_:
                h = (torch.rand(n, generator=g) < .5).long(); ln_ = (.2 + .4 * torch.rand(n, generator=g)) * L; s0 = torch.rand(n, generator=g) * (L - ln_); gap = (t >= s0[:, None]) & (t < (s0 + ln_)[:, None]); hidden = torch.stack([gap & (h == q)[:, None] for q in (0, 1)], 2); W = V.clone()
                for q in (0, 1): W[:, :, q * 21:q * 21 + 21] *= ~hidden[:, :, q, None]; W[:, :, 53 + q] *= ~hidden[:, :, q]
            with torch.autocast("cpu", torch.bfloat16): H, _ = net.enc.frames(X * W[..., None], W, M); R = net.rec(H) if hidden is not None else None; C_ = net.co(net.pool(H, M)) if "coord" in T_ else None
            if hidden is not None:
                e = F.smooth_l1_loss(R.float().reshape(n, T, 42, 2), G[:, :, :42], reduction="none", beta=.1).sum(-1); w = V[:, :, :42] * hidden.repeat_interleave(21, 2); l = (e * w).sum() / w.sum().clamp(min=1); loss = loss + 2 * l; tot["mask"] = tot.get("mask", 0) + l.item()
            if C_ is not None:
                sp = [((G[:, 1:, q] - G[:, :-1, q]).norm(dim=-1) * V[:, 1:, q] * V[:, :-1, q]) for q in (0, 21)]; both = V[:, 1:, 0] * V[:, 1:, 21] * V[:, :-1, 0] * V[:, :-1, 21]; nb = both.sum(1).clamp(min=1); mu = [(s * both).sum(1, keepdim=True) / nb[:, None] for s in sp]; c0 = [(s - m_) * both for s, m_ in zip(sp, mu)]; corr = (c0[0] * c0[1]).sum(1) / ((c0[0] ** 2).sum(1) * (c0[1] ** 2).sum(1)).sqrt().clamp(min=1e-4); dist = ((G[:, 1:, 0] - G[:, 1:, 21]).norm(dim=-1) * both).sum(1) / nb
                share = [(V[:, :, q] * M).sum(1) / L for q in (0, 21)]; y = torch.stack([corr * (nb > 3), dist * (nb > 3), torch.log1p(sp[0].sum(1)) - torch.log1p(sp[1].sum(1)), share[0], share[1]], 1).clamp(-3, 3); l = F.smooth_l1_loss(C_.float(), y); loss = loss + l; tot["coord"] = tot.get("coord", 0) + l.item()
            if "forecast" in T_:
                cutp = (L * (.4 + .4 * torch.rand(n, generator=g))).long().clamp(min=4); mm = (t < cutp[:, None]).float() * M; Vc = V * mm[..., None]; tgt = (cutp + 3).clamp(max=T - 1)
                with torch.autocast("cpu", torch.bfloat16): Hf, _ = net.enc.frames(X * Vc[..., None], Vc, mm); P = net.fut(net.pool(Hf, (mm * (t >= (cutp - 4)[:, None])).float()))
                r = torch.arange(n); ids = torch.tensor(TIP + [21 + i for i in TIP]); now, fut = G[r, cutp - 1][:, ids], G[r, tgt][:, ids]; w = V[r, cutp - 1][:, ids] * V[r, tgt][:, ids]; l = (F.smooth_l1_loss(P.float().reshape(n, 12, 2), fut - now, reduction="none", beta=.1).sum(-1) * w).sum() / w.sum().clamp(min=1); loss = loss + 2 * l; tot["forecast"] = tot.get("forecast", 0) + l.item()
            if "order" in T_:
                c = torch.randint(3, (n,), generator=g); half = (L // 2).long()[:, None]; Li = L.long()[:, None]; idx = torch.where(c[:, None] == 1, (t + half) % Li, torch.where(c[:, None] == 2, Li - 1 - t, t.expand(n, T))).clamp(0, T - 1); idx = torch.where(M > 0, idx, t.expand(n, T)); Xo, Vo = torch.gather(X, 1, idx[..., None, None].expand_as(X)), torch.gather(V, 1, idx[..., None].expand_as(V))
                with torch.autocast("cpu", torch.bfloat16): Ho, _ = net.enc.frames(Xo, Vo, M); a1, a2 = net.pool(Ho, M * (t < half)), net.pool(Ho, M * (t >= half)); z = net.ordr(torch.cat([a1, a2], -1))
                l = F.cross_entropy(z.float(), c); loss = loss + .5 * l; tot["order"] = tot.get("order", 0) + l.item(); tot["order_acc"] = tot.get("order_acc", 0) + (z.argmax(1) == c).float().mean().item()
            if "contrast" in T_:
                X2, V2, M2 = view(j); T2 = max(8, int(M2.sum(1).max()))
                with torch.autocast("cpu", torch.bfloat16): e1, e2 = net.proj(net.enc.embed(X, V, M)), net.proj(net.enc.embed(X2[:, :T2], V2[:, :T2], M2[:, :T2]))
                s = F.normalize(e1.float(), dim=-1) @ F.normalize(e2.float(), dim=-1).T / .1; l = (F.cross_entropy(s, torch.arange(n)) + F.cross_entropy(s.T, torch.arange(n))) / 2; loss = loss + .5 * l; tot["contrast"] = tot.get("contrast", 0) + l.item()
            opt.zero_grad(); loss.backward(); nn.utils.clip_grad_norm_(net.parameters(), 1.); opt.step(); sched.step()
        print(json.dumps({"ep": ep, **{k: round(v / len(bs), 4) for k, v in tot.items()}, "sec": round(time.time() - t0)}), flush=True); torch.save({"model": net.enc.state_dict(), "ep": ep}, f"{a.out}/best.pt")


if __name__ == "__main__": main()
