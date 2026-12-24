"""V4 data: label harmonisation and batched, vectorised training augmentation (torch, CPU)."""
import json, os, sys
import numpy as np, torch
HERE = os.path.dirname(os.path.abspath(__file__)); sys.path[:0] = [HERE, f"{HERE}/../../engine-v3/pipeline"]
from clip4 import MIRROR, N, TMAX, prepare, span  # noqa: E402
import labels  # noqa: E402

C = 523; UNK = C
MIR = torch.tensor(MIRROR)


def vocabulary():
    signs = json.load(open(f"{HERE}/../../engine-v3/vocabulary/popsign_signs.json")); return labels.build(signs, labels.load_policy())


class Store:
    """All clips of one split, trimmed to the sign span, in one padded array [N, L, 55, 3] (NaN = missing)."""
    def __init__(self, cache, split, L=96):
        z = np.load(f"{cache}/{split}.npz"); self.meta = json.load(open(f"{cache}/{split}.json")); o, p = z["offsets"], z["pts"]
        n = len(self.meta); self.x = np.full((n, L, N, 3), np.nan, np.float16); self.len = np.zeros(n, np.int64)
        for i in range(n):
            c = p[o[i]:o[i + 1]]; s = span(c)
            if s is None: continue
            c = c[s[0]:s[1] + 1]
            if len(c) > L: c = c[np.floor(np.arange(L) * (len(c) - 1) / (L - 1) + .5).astype(int)]
            self.x[i, :len(c)] = c; self.len[i] = len(c)
        self.ok = self.len > 0


def eval_batch(cache, split, limit=None):
    """Exactly what the browser would feed the model. Returns x, v, m (numpy) and the mask of clips with a visible hand."""
    z = np.load(f"{cache}/{split}.npz"); o, p = z["offsets"], z["pts"]; n = min(len(o) - 1, limit or len(o))
    X = np.zeros((n, TMAX, N, 3), np.float32); V = np.zeros((n, TMAX, N), np.float32); M = np.zeros((n, TMAX), np.float32); ok = np.zeros(n, bool)
    for i in range(n):
        q = prepare(p[o[i]:o[i + 1]].astype(np.float32))
        if q is not None: X[i], V[i], M[i] = q; ok[i] = True
    return X, V, M, ok


def augment(x, ln, one_handed, g, second=.0, strength=1.):
    """x [B,L,55,3] float (NaN missing), ln [B]. Returns x, valid, fmask at TMAX. All randomness from torch generator g.
    one_handed [B]: clip may receive a synthetic second hand (PopSign signers hold the phone in the other hand)."""
    q, v, fm = augment_time(x, ln, g); B = len(q); R = lambda *s: torch.rand(*s, generator=g)
    # body frame of the clip, for second hands and noise
    sh = v[:, :, 49] & v[:, :, 50]; ns = sh.sum(1).clamp(min=1)[:, None]; mid = ((q[:, :, 49, :2] + q[:, :, 50, :2]) / 2 * sh[..., None]).sum(1) / ns; sw = ((q[:, :, 49, :2] - q[:, :, 50, :2]).norm(dim=-1) * sh).sum(1) / ns[:, 0]; sw = torch.where(sh.any(1), sw.clamp(min=.05), torch.full_like(sw, .3))
    if second > 0: q, v = add_hand(q, v, fm, one_handed & sh.any(1) & (R(B) < second), mid, sw, g)
    return augment_space(q, v, fm, sw, g, strength)


def augment_time(x, ln, g):
    """Random speed, edges and camera rate -> q, v (bool), fm (bool) at TMAX."""
    B, L = x.shape[:2]; R = lambda *s: torch.rand(*s, generator=g); U = lambda a, b, *s: a + (b - a) * R(*s); dev = torch.arange(B)
    # time: random speed, edge jitter, smooth local warp; long results are squeezed to TMAX exactly as at inference
    a = U(-2, 3, B).floor().clamp(min=0); b = ln - 1 - U(-2, 3, B).floor().clamp(min=0); short = b - a < 4; a = torch.where(short, torch.zeros_like(a), a); b = torch.where(short, (ln - 1).float(), b.float())
    m = ((b - a + 1) / U(.65, 1.5, B)).round().clamp(4, TMAX).long(); u = torch.arange(TMAX)[None] / (m[:, None] - 1).clamp(min=1); u = u.clamp(max=1)
    u = u + U(-.12, .12, B, 1) * torch.sin(np.pi * u) + U(-.06, .06, B, 1) * torch.sin(2 * np.pi * u)
    pos = a[:, None] + u.clamp(0, 1) * (b - a)[:, None]
    # low camera rate: hold and interpolate between sparse observations
    low = R(B) < .3; step = U(1.2, 3., B, 1); k = torch.where(low[:, None], (pos / step).floor() * step, pos.floor()); k2 = torch.where(low[:, None], k + step, k + 1); w = ((pos - k) / (k2 - k)).clamp(0, 1)
    top = (ln - 1)[:, None]; i0 = torch.minimum(k.round().long().clamp(min=0), top); i1 = torch.minimum(k2.round().long(), top)
    A, Z = x[dev[:, None], i0], x[dev[:, None], i1]; w = w[..., None, None]; q = A * (1 - w) + Z * w; near = torch.where(w <= .5, A, Z); q = torch.where(torch.isfinite(q), q, near)
    fm = (torch.arange(TMAX)[None] < m[:, None]); v = torch.isfinite(q).all(-1) & fm[..., None]; q = torch.where(v[..., None], q, torch.zeros(()))
    return q, v, fm


def augment_space(q, v, fm, sw, g, strength=1.):
    """Mirror, geometry, noise and tracking loss."""
    m = fm.sum(1); B = len(q); R = lambda *s: torch.rand(*s, generator=g); U = lambda a, b, *s: a + (b - a) * R(*s)
    # mirror (left- and right-handed signers)
    f = R(B) < .5; qm, vm = q[:, :, MIR].clone(), v[:, :, MIR]; qm[..., 0] = -qm[..., 0]; q = torch.where(f[:, None, None, None], qm, q); v = torch.where(f[:, None, None], vm, v)
    # geometry: rotation, scale, shear, aspect, plus a small shift of each hand relative to the body, plus landmark noise
    th = U(-.26, .26, B) * strength; s = U(.8, 1.2, B); c_, s_ = torch.cos(th), torch.sin(th); shr = U(-.15, .15, B) * strength; asp = U(.88, 1.14, B)
    X, Y = q[..., 0], q[..., 1]; X2 = (X + shr[:, None, None] * Y); q = torch.stack([(c_[:, None, None] * X2 - s_[:, None, None] * Y) * (s * asp)[:, None, None], (s_[:, None, None] * X2 + c_[:, None, None] * Y) * s[:, None, None], q[..., 2] * (s * U(.7, 1.3, B))[:, None, None]], -1)
    n = torch.zeros_like(q); sg = sw[:, None, None, None] * strength
    for h in (0, 21): n[:, :, h:h + 21, :2] += torch.randn(B, 1, 1, 2, generator=g) * .05 * sg
    n[:, :, :42] += torch.randn(B, TMAX, 42, 3, generator=g) * .008 * sg; n[:, :, 42:] += torch.randn(B, 1, 13, 3, generator=g) * .02 * sg
    q = q + n
    # tracking loss: a hand for a run of frames, whole frames, the pose, single pose points
    t = torch.arange(TMAX)[None]; s0 = U(0, 1, B, 2) * m[:, None]; e0 = s0 + U(.05, .35, B, 2) * m[:, None]; hit = R(B, 2) < .15
    for h in (0, 1): v[:, :, h * 21:h * 21 + 21] &= ~((t >= s0[:, h, None]) & (t < e0[:, h, None]) & hit[:, h, None])[..., None]
    v &= ~((R(B, TMAX) < .1) & (R(B, 1) < .3))[..., None]; v[:, :, 42:] &= ~(R(B, 1, 13) < .04); v[:, :, 42:] &= ~(R(B) < .04)[:, None, None]
    return q * v[..., None], v.float(), fm.float()


def add_hand(q, v, fm, pick, mid, sw, g):
    """Synthetic non-dominant hand for one-handed clips: a mirrored partner (in phase or half a beat late) or a still base hand."""
    one = v[:, :, 0].sum(1) > 0; two = v[:, :, 21].sum(1) > 0; pick = pick & (one ^ two); I = torch.nonzero(pick)[:, 0]
    if not len(I): return q, v
    q, v = q.clone(), v.clone(); R = lambda *s: torch.rand(*s, generator=g); n = len(I); src = torch.where(one[I], 0, 21); idx = src[:, None] + torch.arange(21)[None]
    H = torch.gather(q[I], 2, idx[:, None, :, None].expand(-1, TMAX, -1, 3)); Hv = torch.gather(v[I], 2, idx[:, None].expand(-1, TMAX, -1))
    lag = torch.where(R(n) < .8, torch.floor(R(n) * 2), 3 + torch.floor(R(n) * 5)).long(); tt = (torch.arange(TMAX)[None] - lag[:, None]).clamp(min=0); r = torch.arange(n)[:, None]
    still = R(n) < .35; t0 = (R(n) * fm[I].sum(1)).long()[:, None].expand(-1, TMAX); tt = torch.where(still[:, None], t0, tt); K, Kv = H[r, tt].clone(), Hv[r, tt]
    K[..., 0] = 2 * mid[I, 0][:, None, None] - K[..., 0]
    base = mid[I] + torch.stack([(R(n) - .5), .3 + R(n)], -1) * sw[I][:, None]; off = torch.where(still[:, None], base - K[:, :1, 0, :2].squeeze(1), torch.randn(n, 2, generator=g) * .04 * sw[I][:, None]); K[..., :2] += off[:, None, None]
    lo = torch.where(R(n) < .3, R(n) * .6, torch.zeros(n)) * fm[I].sum(1); show = Kv & (torch.arange(TMAX)[None] >= lo[:, None])[..., None] & fm[I][..., None]; dst = 21 - src
    for j in range(2):
        z = torch.nonzero(dst == j * 21)[:, 0]
        q[I[z], :, j * 21:j * 21 + 21] = K[z] * show[z][..., None]; v[I[z], :, j * 21:j * 21 + 21] = show[z]
        seen = show[z][:, :, 0]; q[I[z], :, 53 + j] = torch.where(seen[..., None], K[z][:, :, 0], q[I[z], :, 53 + j]); v[I[z], :, 53 + j] |= seen
    return q, v
