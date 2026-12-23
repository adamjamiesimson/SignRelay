"""Second look at a candidate: line the recording up in time with one example, then compare every aspect of the two along that line."""
import numpy as np, torch
torch.set_num_threads(2)
T, LS, RS = 48, 42 + 7, 42 + 8
BONES = [(0, 1, 2), (1, 2, 3), (2, 3, 4), (0, 5, 6), (5, 6, 7), (6, 7, 8), (0, 9, 10), (9, 10, 11), (10, 11, 12), (0, 13, 14), (13, 14, 15), (14, 15, 16), (0, 17, 18), (17, 18, 19), (18, 19, 20)]
nrm = lambda a: a / (np.linalg.norm(a, axis=-1, keepdims=True) + 1e-6)
CHANNELS = ["bend", "spread", "shape", "palm", "place", "motion", "between", "hands"]


def aspects(pts, length):
    """[N, 48, 55, 3] with NaN -> {aspect: ([N, 48, parts, d], seen [N, 48, parts])}. A part is one hand, or the pair."""
    p = np.asarray(pts, np.float32); N = len(p); hands = p[:, :, :42].reshape(N, T, 2, 21, 3); seen = np.isfinite(hands[..., 0, 0])
    sh = np.stack([p[:, :, LS, :2], p[:, :, RS, :2]], 2); ok = np.isfinite(sh).all((-1, -2)); n = ok.sum(1)[:, None]
    c = np.where(ok[..., None], np.nan_to_num(sh).mean(2), 0).sum(1) / np.maximum(n, 1); w = (np.where(ok, np.linalg.norm(np.nan_to_num(sh[:, :, 0] - sh[:, :, 1]), axis=-1), 0).sum(1) / np.maximum(n[:, 0], 1))
    h = np.nan_to_num(hands); any_ = seen.any(2); fb = (h[..., 0, :2] * seen[..., None]).sum((1, 2)) / np.maximum(seen.sum((1, 2)), 1)[:, None]
    c = np.where(n > 0, c, fb); w = np.where(n[:, 0] > 0, np.maximum(w, 1e-2), .3)[:, None, None, None, None]
    rel = h - h[..., :1, :]; size = np.maximum(np.linalg.norm(rel[..., :2], axis=-1).max(-1), 1e-3)[..., None, None]; local = rel / size
    bend = np.stack([(nrm(h[..., b, :] - h[..., a, :]) * nrm(h[..., d, :] - h[..., b, :])).sum(-1) for a, b, d in BONES], -1)
    tips = [4, 8, 12, 16, 20]; knuckles = [5, 9, 13, 17]; dirs = nrm(h[..., tips, :] - h[..., [2, 5, 9, 13, 17], :]); spread = np.concatenate([(dirs[..., i:i + 1, :] * dirs[..., i + 1:, :]).sum(-1) for i in range(4)], -1)
    touch = np.linalg.norm(local[..., 4:5, :2] - local[..., [8, 12, 16, 20], :2], axis=-1)
    a, b = nrm(h[..., 5, :] - h[..., 0, :]), nrm(h[..., 17, :] - h[..., 0, :]); normal = nrm(np.cross(a, b)); point = nrm(h[..., 9, :] - h[..., 0, :])
    g = (h[..., :2] - c[:, None, None, None]) / w; place = np.concatenate([g[..., 0, :], g[..., 9, :], g[..., 8, :]], -1)
    v = np.zeros_like(g[..., 9, :]); v[:, 1:-1] = (g[:, 2:, :, 9] - g[:, :-2, :, 9]); mv = np.zeros_like(seen); mv[:, 1:-1] = seen[:, 2:] & seen[:, :-2]
    both = seen.all(2); d = (g[:, :, 0, [0, 9, 8, 4, 20]] - g[:, :, 1, [0, 9, 8, 4, 20]]).reshape(N, T, 1, -1); s = seen
    return {"bend": (bend, s), "spread": (np.concatenate([spread, touch], -1), s), "shape": (local[..., 1:, :].reshape(N, T, 2, -1), s), "palm": (np.concatenate([normal, point], -1), s), "place": (place, s),
            "motion": (v * 3, mv), "between": (d, both[..., None]), "hands": (seen[..., None].astype(np.float32), np.ones_like(seen))}


def path(C, la, lb):
    """Batched dynamic time warping. C [B, T, T] -> weights [B, T, T] marking the best line, normalised to sum 1."""
    B = len(C); inf = 1e9; D = torch.full((B, T + 1, T + 1), inf); D[:, 0, 0] = 0
    for s in range(2, 2 * T + 1):                 # one anti-diagonal at a time
        i = torch.arange(max(1, s - T), min(T, s - 1) + 1); j = s - i
        D[:, i, j] = C[:, i - 1, j - 1] + torch.minimum(D[:, i - 1, j - 1], torch.minimum(D[:, i - 1, j], D[:, i, j - 1]) )
    W = torch.zeros(B, T, T); i, j = la.clone(), lb.clone(); r = torch.arange(B); live = torch.ones(B, dtype=torch.bool)
    for _ in range(2 * T):
        W[r[live], i[live] - 1, j[live] - 1] = 1
        o = torch.stack([D[r, i - 1, j - 1], D[r, i - 1, j], D[r, i, j - 1]], 1).argmin(1); ni, nj = i - (o != 2).long(), j - (o != 1).long()
        i, j = torch.where(live, ni, i), torch.where(live, nj, j); live = live & (i > 0) & (j > 0)
        i, j = i.clamp(min=1), j.clamp(min=1)
        if not live.any(): break
    return W / W.sum((1, 2), keepdim=True)


def compare(tok, asp, length, q, e, chunk=1024):
    """q, e: recordings to compare pairwise. tok [N, 48, d] unit per network. Returns [pairs, 1 + aspects]: feature distance, then each aspect's."""
    out = []
    for a in range(0, len(q), chunk):
        i, j = q[a:a + chunk], e[a:a + chunk]; A, B = torch.from_numpy(tok[i]), torch.from_numpy(tok[j]); C = 1 - A @ B.transpose(1, 2) / 2; la, lb = torch.from_numpy(length[i]).long(), torch.from_numpy(length[j]).long()
        W = path(C, la, lb); r = [(C * W).sum((1, 2))]
        for x, seen in asp.values():
            X, Y = torch.from_numpy(x[i]), torch.from_numpy(x[j]); s, t = torch.from_numpy(seen[i]).float(), torch.from_numpy(seen[j]).float(); tot = 0; norm = 0
            for p in range(X.shape[2]):
                d = torch.cdist(X[:, :, p], Y[:, :, p]); m = s[:, :, p, None] * t[:, None, :, p] * W; tot = tot + (d * m).sum((1, 2)); norm = norm + m.sum((1, 2))
            r.append(torch.where(norm > .05, tot / norm.clamp(min=1e-6), torch.tensor(float("nan"))))
        r.append((la.float() / lb).log().abs()); out.append(torch.stack(r, 1).numpy())
    return np.concatenate(out)


def unit_tokens(tok):
    """Each network's features to unit length, so their dot product runs from -2 to 2."""
    t = np.array(tok, np.float32).reshape(len(tok), T, 2, 192); return (t / (np.linalg.norm(t, axis=-1, keepdims=True) + 1e-6)).reshape(len(tok), T, 384)
