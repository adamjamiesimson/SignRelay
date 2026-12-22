"""Build landmark streams for the pipeline benchmark from cached clips (no video, no model).

  python make_streams.py --cache CACHE --split val --kind isolated|continuous|motion|sustained --out PREFIX [--cadence camera|15hz]

isolated    each clip as recorded, then 1 s with the hands out of view
continuous  CONSTRUCTED phrases of 3-5 signs by one signer: each clip is cut to the frames where a hand is in signing
            space, shoulders are aligned, and 5 interpolated frames (~330 ms) join consecutive signs. Then 1.5 s rest.
            Concatenation approximates missing pauses; it is not natural co-articulated signing.
sustained   CONSTRUCTED: motion and unknown-sign clips joined like "continuous", 3-5 at a time, so that movement never pauses
motion      ordinary-motion or fingerspelling clips, 1 s hand-free gap between clips
camera      drops 10 % of the 15 Hz frames and jitters timestamps by up to 8 ms (~13.5 fps, the measured app rate)

Writes PREFIX.bin (float32 [n,86,3], NaN = missing) and PREFIX.json (streams, timestamps, truth).
"""
import argparse, hashlib, json, os, sys
import numpy as np
HERE = os.path.dirname(os.path.abspath(__file__)); sys.path[:0] = [f"{HERE}/../pipeline", f"{HERE}/../train"]
import labels  # noqa: E402

LS, RS, STEP = 49, 50, 1000 / 15


def signing(p):
    """Per-frame mirror of web/preprocess.mjs:signingEvidence."""
    y, x = p[..., 1], p[..., 0]
    sw = np.hypot(x[:, LS] - x[:, RS], y[:, LS] - y[:, RS]); lim = (y[:, LS] + y[:, RS]) / 2 + 1.3 * sw
    lim = np.where(np.isfinite(lim), lim, np.inf)
    with np.errstate(invalid="ignore"): return ((y[:, 0] < lim) & np.isfinite(y[:, 0])) | ((y[:, 21] < lim) & np.isfinite(y[:, 21]))


def body(p):
    s = p[:, [LS, RS], :2]; ok = np.isfinite(s).all((1, 2))
    if not ok.any(): return None
    m = np.median(s[ok], 0); return m.mean(0), max(np.linalg.norm(m[0] - m[1]), 1e-3)


def align(p, ref):
    b = body(p)
    if b is None or ref is None: return p
    q = p.copy(); k = ref[1] / b[1]; q[..., :2] = (p[..., :2] - b[0]) * k + ref[0]; q[..., 2] *= k
    return q


def bridge(a, b, n=5):
    w = (np.arange(1, n + 1) / (n + 1))[:, None, None]; w = w * w * (3 - 2 * w)
    return (a[None] * (1 - w) + b[None] * w).astype(np.float32)  # NaN where either side lacks the point


def rest(frame, n):
    f = frame.copy(); f[:42] = np.nan
    return np.repeat(f[None], n, 0)


def main():
    ap = argparse.ArgumentParser()
    for k in ("cache", "split", "kind", "out"): ap.add_argument(f"--{k}", required=True)
    ap.add_argument("--cadence", default="camera"); ap.add_argument("--limit", type=int, default=0); ap.add_argument("--signs", default="")
    a = ap.parse_args()
    z = np.load(f"{a.cache}/{a.split}.npz"); meta = json.load(open(f"{a.cache}/{a.split}.json")); off, pts = z["offsets"], z["pts"]
    signs = json.load(open(f"{HERE}/../vocabulary/popsign_signs.json")); classes, mp = labels.build(signs, labels.load_policy())
    rows = []
    for i, m in enumerate(meta):
        t = mp.get(m["sign"], "motion"); rows.append((i, m, classes[t] if isinstance(t, int) else None, t if isinstance(t, str) else "known"))
    rows.sort(key=lambda r: hashlib.sha256(("s02-stream|" + r[1]["key"]).encode()).hexdigest())
    if a.kind == "continuous": rows = [r for r in rows if r[3] == "known"]
    if a.kind == "sustained": rows = [r for r in rows if r[3] != "known"]
    if a.limit: rows = rows[:a.limit]
    by = {}
    for r in rows: by.setdefault(r[1]["signer"], []).append(r)
    rng = np.random.default_rng(20261222); streams, chunks, pos = [], [], 0
    for signer in sorted(by):
        frames, truth = [], []
        n = lambda: sum(len(f) for f in frames)
        def put(p, r):
            hv = np.nonzero(np.isfinite(p[:, :42, 0]).any(1))[0]; s0 = n()
            a0, b0 = (int(hv[0]), int(hv[-1])) if len(hv) else (0, len(p) - 1)
            truth.append({"key": r[1]["key"], "label": r[2], "role": r[3], "hands": int(len(hv)), "start": (s0 + a0) * STEP, "end": (s0 + b0) * STEP,
                          "clip": [s0 * STEP, (s0 + len(p)) * STEP]}); frames.append(p)
        if a.kind not in ("continuous", "sustained"):
            for r in by[signer]:
                p = pts[off[r[0]]:off[r[0] + 1]].astype(np.float32); p[:, 55:] = np.nan
                put(p, r); frames.append(rest(p[-1], 15))
        else:
            rs, i = by[signer], 0
            while i < len(rs):
                k = int(rng.integers(3, 6)); ref, prev = None, None
                for r in rs[i:i + k]:
                    p = pts[off[r[0]]:off[r[0] + 1]].astype(np.float32); p[:, 55:] = np.nan; e = np.nonzero(signing(p))[0]
                    if len(e) < 5: continue
                    p = p[e[0]:e[-1] + 1]; ref = ref or body(p); p = align(p, ref)
                    if prev is not None: frames.append(bridge(prev, p[0]))
                    put(p, r); prev = p[-1]; truth[-1]["phrase"] = len(streams) * 10000 + i
                if prev is not None: frames.append(rest(prev, 23))
                i += k
        if not frames: continue
        F = np.concatenate(frames); t = np.arange(len(F)) * STEP
        if a.cadence == "camera":
            keep = rng.random(len(F)) >= 0.10; keep[0] = True; F, t = F[keep], t[keep] + rng.uniform(-8, 8, keep.sum())
        chunks.append(F); streams.append({"signer": signer, "offset": pos, "n": len(F), "t": [round(float(v), 1) for v in t], "truth": truth}); pos += len(F)
    np.concatenate(chunks).astype("<f4").tofile(a.out + ".bin"); json.dump({"kind": a.kind, "split": a.split, "cadence": a.cadence, "streams": streams}, open(a.out + ".json", "w"))
    print(a.kind, a.split, len(streams), "streams", sum(len(s["truth"]) for s in streams), "items", round(pos / 13.5 / 60, 1), "min")


if __name__ == "__main__": main()
