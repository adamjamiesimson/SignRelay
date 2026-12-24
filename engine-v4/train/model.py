"""V4 models. Every feature is computed inside the graph from [B,48,55,3] landmarks, so Python and the browser cannot drift.

Feat4 describes both hands separately (the hand in slot 1 is reflected, so one shared encoder serves both), their relation to each
other, their relation to the body, and what is visible. Kinds: conf (convolution + attention on all features), tcn (convolution
only), ms (multi-stream transformer with a shared hand encoder and cross-hand attention), gcn (spatial-temporal joint graph).
"""
import math
import torch, torch.nn as nn, torch.nn.functional as F

LS, RS, T_ = 49, 50, 48
CH = [[0, 1, 2, 3, 4], [0, 5, 6, 7, 8], [0, 9, 10, 11, 12], [0, 13, 14, 15, 16], [0, 17, 18, 19, 20]]
REF = [42, 45, 46, 47, 48, 49, 50, 51, 52]  # nose, ears, mouth corners, shoulders, elbows
norm = lambda a: (a * a).sum(-1).add(1e-8).sqrt()
unit = lambda a: a / norm(a).unsqueeze(-1)


def prev(a): return torch.cat([a[:, :1], a[:, :-1]], 1)


class Feat4(nn.Module):
    """-> hands [B,T,2,HAND], pair [B,T,PAIR], body [B,T,BODY]"""
    HAND = 42 + 63 + 42 + 20 + 15 + 4 + 6 + 4 + 27 * 2 + 1; PAIR = 2 + 2 + 25 + 4 + 2 + 1 + 1 + 3; BODY = 13 * 5

    def __init__(self, drop=()):
        super().__init__(); self.off = set(drop)
        self.register_buffer("tri", torch.tensor([(c[i], c[i + 1], c[i + 2]) for c in CH for i in range(3)]), persistent=False)
        self.register_buffer("bones", torch.tensor([(c[i], c[i + 1]) for c in CH for i in range(4)]), persistent=False)

    def forward(self, x, v, m):
        if "support" in self.off:  # ablation: keep only the hand that travels more
            w = x[:, :, [0, 21], :2]; o = v[:, :, [0, 21]]; e = ((w[:, 1:] - w[:, :-1]).abs().sum(-1) * o[:, 1:] * o[:, :-1]).sum(1) + 1e-3 * o.sum(1); q = (e >= e.flip(1)).to(v.dtype); q[:, 1] *= 1 - q[:, 0] * (e[:, 0] == e[:, 1]).to(v.dtype); v = torch.cat([v[:, :, :21] * q[:, None, :1], v[:, :, 21:42] * q[:, None, 1:], v[:, :, 42:]], -1)
        B, T = x.shape[:2]; xy = x[..., :2]; both = (v[:, :, LS] * v[:, :, RS]).unsqueeze(-1); nb = both.sum(1); c = ((xy[:, :, LS] + xy[:, :, RS]) * .5 * both).sum(1) / nb.clamp(min=1)
        w = (norm(xy[:, :, LS] - xy[:, :, RS]).unsqueeze(-1) * both).sum(1) / nb.clamp(min=1); has = (nb > 0).to(x.dtype); vv = v.unsqueeze(-1); cf = (xy * vv).sum((1, 2)) / vv.sum((1, 2)).clamp(min=1)
        c = has * c + (1 - has) * cf; s = has * w.clamp(min=1e-3) + (1 - has) * .3
        g = ((xy - c[:, None, None]) / s[:, None, None]) * vv; g = g.clamp(-6, 6); pv = prev(v); vel = ((g - prev(g)) * (v * pv).unsqueeze(-1)).clamp(-2, 2); H, NR, D3, PC = [], [], [], []
        for h in (0, 1):
            a = h * 21; r = 1. - 2. * h; fl2 = g.new_tensor([r, 1.]); fl3 = g.new_tensor([r, 1., 1.]); p = x[:, :, a:a + 21] * fl3; hv = v[:, :, a:a + 21]; ok = hv[:, :, :1]
            rel = p - p[:, :, :1]; size = norm(rel[..., :2]).amax(-1, keepdim=True).clamp(min=1e-3); loc = rel / size.unsqueeze(-1) * hv.unsqueeze(-1)
            d1 = unit(p[:, :, self.tri[:, 1]] - p[:, :, self.tri[:, 0]]); d2 = unit(p[:, :, self.tri[:, 2]] - p[:, :, self.tri[:, 1]]); bend = (d1 * d2).sum(-1)
            fing = unit(p[:, :, [4, 8, 12, 16, 20]] - p[:, :, [2, 5, 9, 13, 17]]); spread = (fing[:, :, 1:] * fing[:, :, :-1]).sum(-1)
            q1, q2 = p[:, :, 5] - p[:, :, 0], p[:, :, 17] - p[:, :, 0]
            nrm = unit(torch.stack([q1[..., 1] * q2[..., 2] - q1[..., 2] * q2[..., 1], q1[..., 2] * q2[..., 0] - q1[..., 0] * q2[..., 2], q1[..., 0] * q2[..., 1] - q1[..., 1] * q2[..., 0]], -1) * 100)
            dr = unit(p[:, :, 9] - p[:, :, 0]); palm = norm(p[:, :, 9] - p[:, :, 0]).unsqueeze(-1).clamp(min=1e-3); pinch = (norm(p[:, :, [8, 12, 16, 20]] - p[:, :, 4:5]) / palm).clamp(max=4)
            blen = (norm(p[:, :, self.bones[:, 1], :2] - p[:, :, self.bones[:, 0], :2]) / size).clamp(max=2)
            gh = g[:, :, a:a + 21]; key = gh[:, :, [0, 8, 9]]; rf = g[:, :, REF]; rv = v[:, :, REF]
            if h: ix = torch.tensor([0, 2, 1, 4, 3, 6, 5, 8, 7], device=x.device); rf, rv = rf[:, :, ix], rv[:, :, ix]  # own-side first, for both hands
            tob = ((key[:, :, :, None] - rf[:, :, None]) * rv[:, :, None, :, None] * fl2).clamp(-4, 4).reshape(B, T, 54)
            H.append(torch.cat([(gh * fl2).reshape(B, T, 42), loc.reshape(B, T, 63), (vel[:, :, a:a + 21] * fl2).reshape(B, T, 42), blen, bend, spread, nrm, dr, pinch, tob, torch.ones_like(ok)], -1) * ok)
            NR.append(nrm * fl3); D3.append(gh); PC.append(gh[:, :, [0, 5, 9, 13, 17]].mean(2))
        o2 = v[:, :, :1] * v[:, :, 21:22]; tips = [4, 8, 12, 16, 20]
        cross = norm(D3[0][:, :, tips][:, :, :, None] - D3[1][:, :, tips][:, :, None]).reshape(B, T, 25).clamp(max=4)
        n0, n1 = NR; ang = torch.cat([(n0 * n1).sum(-1, keepdim=True), n0 * n1], -1); dv = vel[:, :, 0] * vel[:, :, 21]
        P = torch.cat([(PC[1] - PC[0]).clamp(-4, 4), (D3[1][:, :, 8] - D3[0][:, :, 8]).clamp(-4, 4), cross, ang, vel[:, :, 0] - vel[:, :, 21], dv.sum(-1, keepdim=True), norm(PC[1] - PC[0]).unsqueeze(-1).clamp(max=4)], -1) * o2
        P = torch.cat([P, v[:, :, :1], v[:, :, 21:22], o2], -1); body = torch.cat([g[:, :, 42:], vel[:, :, 42:], vv[:, :, 42:]], -1).reshape(B, T, 65)
        H = torch.stack(H, 2)
        if "pair" in self.off: P = torch.cat([P[..., :-3] * 0, P[..., -3:]], -1)
        if "tobody" in self.off: H = torch.cat([H[..., :-55], H[..., -55:-1] * 0, H[..., -1:]], -1)
        if "artic" in self.off: H = torch.cat([H[..., :147], H[..., 147:-55] * 0, H[..., -55:]], -1)
        mm = m.unsqueeze(-1); return H * mm.unsqueeze(-1), P * mm, body * mm


class Conv(nn.Module):
    def __init__(self, d, k=17, e=2, drop=.2, dil=1):
        super().__init__(); self.ln = nn.LayerNorm(d); self.i = nn.Linear(d, d * e); self.dw = nn.Conv1d(d * e, d * e, k, padding=k // 2 * dil, dilation=dil, groups=d * e); self.bn = nn.BatchNorm1d(d * e); self.o = nn.Linear(d * e, d); self.dp = drop
    def forward(self, x, m):
        y = F.silu(self.i(self.ln(x))) * m.unsqueeze(-1); y = F.silu(self.bn(self.dw(y.transpose(1, 2)))).transpose(1, 2)
        return x + path(drop(self.o(y), self.dp, self.training), self.dp / 2, self.training) * m.unsqueeze(-1)


def drop(y, p, on):
    """Dropout with one mask per clip and channel, shared over time (and joints): cheap on CPU, and stronger than per-frame dropout."""
    if not on or p == 0: return y
    return y * (torch.rand(y.shape[0], *[1] * (y.ndim - 2), y.shape[-1]) >= p).to(y.dtype) / (1 - p)


def path(y, p, on):
    if not on or p == 0: return y
    return y * (torch.rand(y.shape[0], *[1] * (y.ndim - 1), device=y.device) >= p).to(y.dtype) / (1 - p)


class Attn(nn.Module):
    """Self-attention over the second-to-last axis. mask broadcasts to [..., 1, 1, L]."""
    def __init__(self, d, heads=4, drop=.2, ff=2):
        super().__init__(); self.h = heads; self.l1, self.l2 = nn.LayerNorm(d), nn.LayerNorm(d); self.q = nn.Linear(d, 3 * d); self.p = nn.Linear(d, d); self.f1, self.f2 = nn.Linear(d, ff * d), nn.Linear(ff * d, d); self.dp = drop
    def forward(self, x, mask):
        *B, L, D = x.shape; q, k, v = [a.reshape(*B, L, self.h, D // self.h).transpose(-3, -2) for a in self.q(self.l1(x)).chunk(3, -1)]
        a = (q @ k.transpose(-1, -2)) / math.sqrt(D // self.h) + (1 - mask) * -1e4; y = (a.softmax(-1) @ v).transpose(-3, -2).reshape(*B, L, D)
        x = x + path(drop(self.p(y), self.dp, self.training), self.dp / 2, self.training); return x + path(drop(self.f2(F.silu(self.f1(self.l2(x)))), self.dp, self.training), self.dp / 2, self.training)


class GCN(nn.Module):
    """Joint graph over 55 points: bones, wrist-to-pose-wrist and fingertip-to-fingertip edges, plus a learned adjacency."""
    def __init__(self, d, out, layers=5, drop=.1):
        super().__init__(); E = [(h + c[i], h + c[i + 1]) for h in (0, 21) for c in CH for i in range(4)] + [(0, 53), (21, 54), (0, 21), (9, 30), (8, 29), (4, 25)] + [(49, 50), (49, 51), (50, 52), (51, 53), (52, 54), (42, 43), (42, 44), (43, 45), (44, 46), (47, 48), (42, 47), (42, 48), (42, 49), (42, 50)]
        A = torch.eye(55); 
        for a, b in E: A[a, b] = A[b, a] = 1
        self.register_buffer("A", A / A.sum(1, keepdim=True)); self.B = nn.ParameterList([nn.Parameter(torch.zeros(55, 55)) for _ in range(layers)]); dims = [d, d, d * 2, d * 2, d * 4][:layers]
        self.inp = nn.Linear(8, d); self.g, self.r, self.t, self.n1, self.n2 = (nn.ModuleList() for _ in range(5)); p = d
        for q in dims:
            self.g.append(nn.Linear(p, q)); self.r.append(nn.Linear(p, q)); self.n1.append(nn.LayerNorm(q)); self.n2.append(nn.LayerNorm(q)); self.t.append(nn.Conv1d(q, q, 9, padding=4, groups=q)); p = q
        self.out = nn.Linear(p * 5, out); self.dp = drop
    def forward(self, x, v, g, vel, loc, m):
        B, T = x.shape[:2]; h = self.inp(torch.cat([g, vel, loc, v.unsqueeze(-1)], -1)); mm = m[:, :, None, None]
        for i in range(len(self.g)):
            if i == 2:  # halve the frame rate: most of the cost is joints x frames
                mp = m[:, :T // 2 * 2].reshape(B, -1, 2); n = mp.sum(2).clamp(min=1); h = (h[:, :T // 2 * 2].reshape(B, T // 2, 2, 55, -1)).sum(2) / n[:, :, None, None]
                w2 = v[:, :T // 2 * 2].reshape(B, -1, 2, 55); v = w2.amax(2); m = mp.amax(2); mm = m[:, :, None, None]; T = T // 2
            y = torch.einsum("jk,btkc->btjc", self.A + self.B[i], self.r[i](h)) + self.g[i](h); y = F.silu(self.n1[i](y)); q = y.shape[-1]
            z = self.t[i]((y * mm).permute(0, 2, 3, 1).reshape(B * 55, q, T)).reshape(B, 55, q, T).permute(0, 3, 1, 2); y = drop(self.n2[i](y + z), self.dp, self.training); h = (h + y if h.shape[-1] == q else y) * mm
        w = v.unsqueeze(-1); pool = lambda a, b: (h[:, :, a:b] * w[:, :, a:b]).sum(2) / w[:, :, a:b].sum(2).clamp(min=1)
        return self.out(torch.cat([pool(0, 21), pool(21, 42), pool(42, 55), (h[:, :, [4, 8, 12, 16, 20]]).amax(2), (h[:, :, [25, 29, 33, 37, 41]]).amax(2)], -1)), m


class V4(nn.Module):
    def __init__(self, n_out=524, n_aux=0, kind="conf", d=256, depth=2, k=17, drop=.2, head_drop=.4, scale=0., drop_feat=()):
        super().__init__(); self.kind, self.scale = kind, scale; self.feat = Feat4(drop_feat); hd = d // 2 if kind != "ms" else d
        self.hand = nn.Sequential(nn.Linear(Feat4.HAND, hd), nn.LayerNorm(hd), nn.SiLU(), nn.Linear(hd, hd)); self.rest = nn.Sequential(nn.Linear(Feat4.PAIR + Feat4.BODY, hd), nn.LayerNorm(hd), nn.SiLU(), nn.Linear(hd, hd))
        if kind == "gcn": self.gcn = GCN(32, d)
        if kind == "ms":
            self.side = nn.Parameter(torch.randn(3, d) * .02); self.sc = nn.ModuleList([Conv(d, 9, 1, drop) for _ in range(2)]); self.bc = nn.ModuleList([Conv(d, 9, 1, drop) for _ in range(2)]); self.xa = nn.ModuleList([Attn(d, 4, drop) for _ in range(2)])
        self.fuse = nn.Sequential(nn.Linear(3 * hd if kind != "gcn" else d, d), nn.LayerNorm(d)); B = []
        for i in range(depth):
            if kind == "tcn": B += [Conv(d, 9, 2, drop, 1), Conv(d, 9, 2, drop, 2), Conv(d, 9, 2, drop, 4)]
            elif kind in ("ms",): B += [Conv(d, k, 2, drop), Attn(d, 4, drop)]
            else: B += [Conv(d, k, 2, drop), Conv(d, k, 2, drop), Conv(d, k, 2, drop), Attn(d, 4, drop)]
        self.blocks = nn.ModuleList(B); self.score = nn.Linear(d, 1); self.norm = nn.LayerNorm(2 * d); self.emb = nn.Linear(2 * d, d); self.hdp = head_drop
        self.head = nn.Linear(d, n_out, bias=not scale); self.aux = nn.Linear(d, n_aux, bias=not scale) if n_aux else None

    def frames(self, x, v, m):
        """Per-frame features before pooling, and their mask."""
        H, P, Bd = self.feat(x, v, m); mm = m.unsqueeze(-1)
        if self.kind == "gcn":
            h, m = self.gcn(*self.joints(x, v, m), m); h = self.fuse(h); mm = m.unsqueeze(-1)
        else:
            hh, r = self.hand(H), self.rest(torch.cat([P, Bd], -1))
            if self.kind == "ms":
                B, T, _, d = hh.shape; tok = torch.stack([hh[:, :, 0], hh[:, :, 1], r], 2) + self.side; vis = torch.stack([v[:, :, 0], v[:, :, 21], torch.ones_like(m)], 2)
                for sc, bc, xa in zip(self.sc, self.bc, self.xa):
                    a = sc(tok[:, :, :2].transpose(1, 2).reshape(2 * B, T, d), m.repeat_interleave(2, 0)).reshape(B, 2, T, d).transpose(1, 2); tok = torch.cat([a, bc(tok[:, :, 2], m).unsqueeze(2)], 2); tok = xa(tok, vis[:, :, None, None])
                hh, r = tok[:, :, :2], tok[:, :, 2]
            h = self.fuse(torch.cat([hh[:, :, 0], hh[:, :, 1], r], -1))
        h = h * mm
        for b in self.blocks: h = b(h, m) if isinstance(b, Conv) else b(h, m[:, None, None]) * mm
        return h, m

    def embed(self, x, v, m):
        h, m = self.frames(x, v, m); mm = m.unsqueeze(-1); w = (self.score(h) - (1 - mm) * 1e4).softmax(1); e = torch.cat([(h * mm).sum(1) / mm.sum(1).clamp(min=1), (h * w).sum(1)], -1); return self.emb(self.norm(e))

    def joints(self, x, v, m):
        """Per-joint inputs of the graph model: body-frame position, velocity, wrist-relative shape."""
        xy = x[..., :2]; both = (v[:, :, LS] * v[:, :, RS]).unsqueeze(-1); nb = both.sum(1).clamp(min=1); c = ((xy[:, :, LS] + xy[:, :, RS]) * .5 * both).sum(1) / nb; s = ((norm(xy[:, :, LS] - xy[:, :, RS]).unsqueeze(-1) * both).sum(1) / nb).clamp(min=.05); vv = v.unsqueeze(-1)
        g = ((xy - c[:, None, None]) / s[:, None, None] * vv).clamp(-6, 6); vel = ((g - prev(g)) * (v * prev(v)).unsqueeze(-1)).clamp(-2, 2); L = []
        for a in (0, 21): r = x[:, :, a:a + 21] - x[:, :, a:a + 1]; L.append(r / norm(r[..., :2]).amax(-1, keepdim=True).clamp(min=1e-3).unsqueeze(-1) * vv[:, :, a:a + 21])
        return x, v, g, vel, torch.cat(L + [torch.zeros_like(x[:, :, 42:])], 2)

    def classify(self, e, head=None):
        head = head or self.head
        return self.scale * F.linear(F.normalize(e, dim=-1), F.normalize(head.weight, dim=-1)) if self.scale else head(e)

    def forward(self, x, v, m):
        e = self.embed(x, v, m); d = F.dropout(e, self.hdp, self.training); return self.classify(d), (self.classify(d, self.aux) if self.aux else None), e


class Export(nn.Module):
    def __init__(self, m): super().__init__(); self.m = m
    def forward(self, x, valid, fmask): e = self.m.embed(x, valid, fmask); return self.m.classify(e), F.normalize(e, dim=-1)
