"""Other embeddings of the same recordings.   python embeddings.py compute | score
views: the same recording mirrored, faster, slower, tilted, trimmed.  v30: the V3.0 network, a second frozen provider."""
import sys, time
from concurrent.futures import ThreadPoolExecutor
import onnxruntime as ort
from common import *
sys.path.insert(0, os.path.join(ROOT, "engine-v3", "pipeline")); from points import MIRROR  # noqa: E402
OUT = os.environ.get("ADAPT_VIEWS", "/home/user/data/c4/views.npz")
MI = np.array(MIRROR[:55])


def times(p, n, m):
    """Stretch the first n frames to m."""
    q = np.full_like(p, np.nan); i = np.linspace(0, n - 1, m); a = np.floor(i).astype(int); b = np.minimum(a + 1, n - 1); w = (i - a)[:, None, None]; v = p[a] * (1 - w) + p[b] * w
    q[:m] = np.where(np.isfinite(v), v, np.where(w < .5, p[a], p[b])); return q


def tilt(p, deg):
    a = np.deg2rad(deg); q = p.copy(); c = np.nanmean(p[..., :2], (0, 1)); x, y = p[..., 0] - c[0], p[..., 1] - c[1]; q[..., 0] = c[0] + x * np.cos(a) - y * np.sin(a); q[..., 1] = c[1] + x * np.sin(a) + y * np.cos(a); return q


def mirror(p): q = p[:, MI].copy(); q[..., 0] = 1 - q[..., 0]; return q


VIEWS = {"mirror": lambda p, n: (mirror(p), n), "fast": lambda p, n: (times(p, n, max(6, int(n * .8))), max(6, int(n * .8))), "slow": lambda p, n: (times(p, n, min(48, int(n * 1.25))), min(48, int(n * 1.25))),
         "tilt+": lambda p, n: (tilt(p, 8), n), "tilt-": lambda p, n: (tilt(p, -8), n), "trim": lambda p, n: (np.concatenate([p[2:n - 2], np.full((48 - n + 4, 55, 3), np.nan, p.dtype)]) if n > 12 else p, n - 4 if n > 12 else n)}


def run(sess, pts, length):
    ok = np.isfinite(pts).all(-1); x = np.zeros((len(pts), 48, 86, 3), np.float32); v = np.zeros((len(pts), 48, 86), np.float32); x[:, :, :55] = np.where(ok[..., None], pts, 0); v[:, :, :55] = ok
    return sess.run(["embedding"], dict(x=x, valid=v, fmask=(np.arange(48)[None] < length[:, None]).astype(np.float32)))[0]


def compute():
    D = Data(); o = ort.SessionOptions(); o.intra_op_num_threads = 1; load = lambda p: ort.InferenceSession(os.path.join(ROOT, p), o); a, b = load("public/models/asl-v31/model.onnx"), load("engine-v3/models/v3.0/model.onnx"); res = {}
    def job(i):
        P = np.array(D.pts[i], np.float32); n = D.len[i]; r = {"v30": run(b, P, n)}
        for name, f in VIEWS.items(): V = [f(p, int(m)) for p, m in zip(P, n)]; r[name] = run(a, np.stack([x for x, _ in V]), np.array([m for _, m in V]))
        return r
    with ThreadPoolExecutor(4) as pool: parts = list(pool.map(job, [np.arange(i, min(i + 64, len(D.E))) for i in range(0, len(D.E), 64)]))
    np.savez(OUT, **{k: np.concatenate([p[k] for p in parts]) for k in parts[0]})


def score():
    from spaces import scatter, low_rank
    D = Data(); V = dict(np.load(OUT)); F = folds(D.signers); fold = {s: f for f in F for s in f}; E = D.E; avg = lambda *k: unit(E + sum(V[n] for n in k)); cat = lambda *a: unit(np.concatenate(a, 1))
    sets = {"one view": E, "all seven views": avg(*VIEWS), "V3.0 alone": V["v30"], "V3.1 with V3.0": cat(E, V["v30"])}
    for name, X in sets.items():
        T = {id(f): low_rank(scatter([s for s in D.signers if s not in f], X)[0], .05, 32 if X.shape[1] == 384 else 64) for f in F}; out = []
        for size, k, rep in ((25, 3, 4), (100, 3, 3), (250, 3, 2), (100, 1, 3)):
            per = {}
            for s in D.signers:
                Y = unit(X @ T[id(fold[s])]); v = [detection(Y[q] @ unit(Y[ex].mean(1)).T, t) for _, ex, q, t in D.draws(s, size, k, rep)]
                if v: per[s] = np.nanmean(v, 0)
            out.append(" ".join("%5.1f" % x for x in report(per)))
        print(f"{name:28s}", " | ".join(out), flush=True)


if __name__ == "__main__": t0 = time.time(); {"compute": compute, "score": score}[sys.argv[1]](); print(round(time.time() - t0), "s")
