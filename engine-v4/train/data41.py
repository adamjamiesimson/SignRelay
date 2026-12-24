"""V4.1 data for track L: one depth unit for every camera shape, a second hand taken from real two-handed signing, and a virtual camera.

Differences from data.py (which stays as it was, so V4 can be reproduced):
  z       'delivered' = MediaPipe's z in image widths (V4). 'long' = z x width / longer side, the same unit as x and y. 'none' = 0
  hands   PopSign signers hold the phone, so 97 % of training frames show one hand. add_second() gives a clip a second hand that fits
          its word (hands523.py): a mirrored partner for words where both hands move, a resting base hand for words made on a base hand.
          Base-hand shapes and their place next to the moving hand are drawn from SWL-LSE and the motion capture, not invented.
  camera  a small random turn in depth plus hand size against the body, so a selfie looks more like a laptop webcam
"""
import json, os, sys
import numpy as np, torch
HERE = os.path.dirname(os.path.abspath(__file__)); sys.path[:0] = [HERE]
import data as D4  # noqa: E402
from data import C, MIR, N, TMAX, UNK, Store, vocabulary  # noqa: E402,F401
from hands523 import table  # noqa: E402
MOCAP_Z, MOCAP_SHOULDER = .38, 1.3   # MediaPipe flattens depth, and rig shoulder joints sit inside its shoulder points (medians against SWL-LSE)


def zfactor(meta, mode):
    r = np.array([m["width"] / max(m["width"], m["height"]) for m in meta], np.float32); return np.ones_like(r) if mode == "delivered" else r if mode == "long" else r * 0


def load(cache, split, z="long"):
    s = Store(cache, split); f = zfactor(s.meta, z)
    if split == "slma_train":
        f = f * MOCAP_Z; x = s.x.astype(np.float32); mid = (x[:, :, 49] + x[:, :, 50]) / 2
        for k in (49, 50): x[:, :, k] = mid + (x[:, :, k] - mid) * MOCAP_SHOULDER
        s.x = x.astype(np.float16)
    s.x[..., 2] *= f[:, None, None].astype(np.float16); return s


def eval_batch(cache, split, limit=None, z="long"):
    X, V, M, ok = D4.eval_batch(cache, split, limit); f = zfactor(json.load(open(f"{cache}/{split}.json"))[:len(X)], z); X[..., 2] *= f[:, None, None]; return X, V, M, ok


def bank(stores, most=6000):
    """Base hands of real two-handed clips. shape [n,21,3] / palm size, as slot-1 hands; place [n,2] base palm minus moving palm in shoulder
    widths; size [n] palm / shoulder width. Slot-0 base hands are mirrored into slot 1."""
    S, P, Z = [], [], []
    for s in stores:
        for i in np.nonzero(s.ok)[0]:
            c = s.x[i, :s.len[i]].astype(np.float32); a, b = np.isfinite(c[:, 0, 0]), np.isfinite(c[:, 21, 0]); o = a & b
            if o.sum() < 6 or not np.isfinite(c[:, [49, 50], 0]).all(1).any(): continue
            sw = np.nanmedian(np.linalg.norm(c[:, 49, :2] - c[:, 50, :2], axis=-1)); q = c[o]; mv = [np.linalg.norm(np.diff(q[:, h + 9, :2], axis=0), axis=-1).sum() for h in (0, 21)]; j = int(mv[1] < mv[0])   # j = quieter hand
            if sw < .05 or mv[j] > .6 * mv[1 - j] or mv[j] / sw > 1.2: continue
            t = len(q) // 2; B, A = q[t, j * 21:j * 21 + 21], q[:, (1 - j) * 21 + 9, :2].mean(0); f = np.array([1. if j else -1., 1., 1.], np.float32); size = np.linalg.norm(B[9, :2] - B[0, :2])
            if size / sw < .08: continue
            S.append((B - B[:1]) * f / size); P.append((B[9, :2] - A) * f[:2] / sw); Z.append(size / sw)
    k = np.random.default_rng(0).permutation(len(S))[:most]; return tuple(torch.from_numpy(np.array(v, np.float32)[k]) for v in (S, P, Z))


SHARE = (.05, .65, .65, .35)


def add_second(q, v, fm, kind, mid, sw, g, B, share=SHARE):
    """q [B,T,55,3] with one visible hand, kind [B] from hands523 (0 one, 1 both move, 2 base, 3 unsure). share: chance of a second hand."""
    R = lambda *s: torch.rand(*s, generator=g); one, two = v[:, :, 0].sum(1) > 0, v[:, :, 21].sum(1) > 0; I = torch.nonzero((one ^ two) & (R(len(q)) < torch.tensor(share)[kind]))[:, 0]
    if not len(I): return q, v
    q, v = q.clone(), v.clone(); n = len(I); T = q.shape[1]; src = torch.where(one[I], 0, 21); idx = src[:, None] + torch.arange(21)[None]; r = torch.arange(n)[:, None]; tt = torch.arange(T)[None].expand(n, T)
    H = torch.gather(q[I], 2, idx[:, None, :, None].expand(-1, T, -1, 3)); Hv = torch.gather(v[I], 2, idx[:, None].expand(-1, T, -1)); k = kind[I]; base = (k == 2) & (R(n) < .85) | ((k == 0) | (k == 3)) & (R(n) < .5)
    # partner: mirrored about the body midline, in phase, slightly late or half a beat late (alternating), with its own offset
    lag = torch.where(R(n) < .75, torch.floor(R(n) * 2), 3 + torch.floor(R(n) * 5)).long(); u = (tt - lag[:, None]).clamp(min=0); K, Kv = H[r, u].clone(), Hv[r, u]; K[..., 0] = 2 * mid[I, 0][:, None, None] - K[..., 0]; K[..., :2] += (torch.randn(n, 2, generator=g) * .05 * sw[I][:, None])[:, None, None]
    # base hand: a real shape at a real distance from the moving palm, almost still, drifting a little with it
    if len(B[0]):
        j = torch.randint(len(B[0]), (n,), generator=g); side = torch.where(src == 0, 1., -1.); f3 = torch.stack([side, torch.ones(n), torch.ones(n)], -1)[:, None]; seen = Hv[:, :, 9:10].float(); palm = (H[:, :, 9, :2] * seen).sum(1) / seen.sum(1).clamp(min=1); own = ((H[:, :, 9, :2] - H[:, :, 0, :2]).norm(dim=-1) * seen[..., 0]).amax(1)
        size = (B[2][j] * sw[I] * .5 + own * .5 * (.8 + .3 * R(n))); shape = B[0][j] * f3 * size[:, None, None]; c, s = torch.cos((R(n) - .5) * .5), torch.sin((R(n) - .5) * .5); shape = torch.stack([c[:, None] * shape[..., 0] - s[:, None] * shape[..., 1], s[:, None] * shape[..., 0] + c[:, None] * shape[..., 1], shape[..., 2]], -1)
        centre = palm + B[1][j] * f3[:, 0, :2] * sw[I][:, None]; path = palm[:, None] + (torch.where(seen > 0, H[:, :, 9, :2], palm[:, None]) - palm[:, None]) * (R(n, 1, 1) * .2) + (centre - palm)[:, None]
        S = shape[:, None].expand(-1, T, -1, -1).clone(); S[..., :2] += (path - shape[:, 9, :2][:, None])[:, :, None]; K = torch.where(base[:, None, None, None], S, K); Kv = torch.where(base[:, None, None], torch.ones_like(Kv), Kv)
    lo = torch.where(R(n) < .2, R(n) * .5, torch.zeros(n)) * fm[I].sum(1); show = Kv & (tt >= lo[:, None])[..., None] & fm[I][..., None]; dst = 21 - src
    for h in range(2):
        z = torch.nonzero(dst == h * 21)[:, 0]; q[I[z], :, h * 21:h * 21 + 21] = K[z] * show[z][..., None]; v[I[z], :, h * 21:h * 21 + 21] = show[z]; s = show[z][:, :, 0]; w = q[I[z], :, 53 + h].clone(); w[..., :2] = K[z][:, :, 0, :2]; q[I[z], :, 53 + h] = torch.where(s[..., None], w, q[I[z], :, 53 + h]); v[I[z], :, 53 + h] |= s
    return q, v


def camera(q, v, g, share, yaw=.4, pitch=.25):
    """Turn every hand about its wrist and the body about the shoulder midpoint; needs z in the unit of x and y. Hand depth is flattened by
    MediaPipe, so this is an approximation and kept small."""
    B = len(q); R = lambda *s: torch.rand(*s, generator=g); on = (R(B) < share).float(); a, b = (R(B) * 2 - 1) * yaw * on, (R(B) * 2 - 1) * pitch * on; ca, sa, cb, sb = a.cos(), a.sin(), b.cos(), b.sin()
    f = lambda t: t[:, None, None]
    def turn(p): x, y, z = p.unbind(-1); x, z = f(ca) * x + f(sa) * z, -f(sa) * x + f(ca) * z; return torch.stack([x, f(cb) * y - f(sb) * z, f(sb) * y + f(cb) * z], -1)
    s = 1 + (R(B, 2) * .35 - .2) * on[:, None]; out = q.clone(); c = q[:, :, [49, 50]].mean(2, keepdim=True)
    for h in (0, 21): w = q[:, :, h:h + 1]; k = f(ca); out[:, :, h:h + 21] = turn((q[:, :, h:h + 21] - w) * s[:, h // 21][:, None, None, None]) + w * torch.tensor([1., 1., 0.]); out[..., h:h + 21, 0] = out[..., h:h + 21, 0] + (w[..., 0] - c[..., 0]) * (k - 1)
    out[:, :, 42:, 0] = (q[:, :, 42:, 0] - c[..., 0]) * f(ca) + c[..., 0]; return out * v[..., None]


def augment(x, ln, kind, synth, g, B, hands="table", cam=0., strength=1., share=SHARE):
    """data.augment with the second hand and the camera replaced. synth [B]: clip may receive a second hand."""
    if hands == "v4": X, V, M = D4.augment(x, ln, synth, g, .35, strength)
    else:
        q, v, fm = D4.augment_time(x, ln, g); sh = v[:, :, 49] & v[:, :, 50]; ns = sh.sum(1).clamp(min=1)[:, None]; mid = ((q[:, :, 49, :2] + q[:, :, 50, :2]) / 2 * sh[..., None]).sum(1) / ns; sw = ((q[:, :, 49, :2] - q[:, :, 50, :2]).norm(dim=-1) * sh).sum(1) / ns[:, 0]; sw = torch.where(sh.any(1), sw.clamp(min=.05), torch.full_like(sw, .3))
        if hands == "table": J = torch.nonzero(synth & sh.any(1))[:, 0]; q[J], v[J] = add_second(q[J], v[J], fm[J], kind[J], mid[J], sw[J], g, B, share)
        X, V, M = D4.augment_space(q, v, fm, sw, g, strength)
    return (camera(X, V, g, cam) if cam else X), V, M
