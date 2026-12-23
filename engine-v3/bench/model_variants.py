"""Accuracy, size and native latency of ONNX variants of one model (float, INT8, one ensemble member) on cached clips.

  python model_variants.py --cache CACHE --split val --policy POLICY.json --protos PROTOS.npy [--limit N] NAME=PATH ...
Browser latency is measured separately (run-streams.mjs without --native, one WASM thread)."""
import argparse, json, os, sys, time
import numpy as np, onnxruntime as ort
HERE = os.path.dirname(os.path.abspath(__file__)); sys.path[:0] = [f"{HERE}/../pipeline", f"{HERE}/../train"]
import labels  # noqa: E402
from v3model import prepare_clip  # noqa: E402

ap = argparse.ArgumentParser(); ap.add_argument("models", nargs="+"); ap.add_argument("--limit", type=int, default=0)
for k in ("cache", "split", "policy", "protos"): ap.add_argument(f"--{k}", required=True)
a = ap.parse_args(); z = np.load(f"{a.cache}/{a.split}.npz"); meta = json.load(open(f"{a.cache}/{a.split}.json")); o, p = z["offsets"], z["pts"]
_, mp = labels.build(json.load(open(f"{HERE}/../vocabulary/popsign_signs.json")), labels.load_policy()); pol = json.load(open(a.policy)); P = np.load(a.protos).astype(np.float32)
y, X = [], []
for i, m in enumerate(meta):
    c = p[o[i]:o[i + 1]].astype(np.float32); c[:, 55:] = np.nan; q = prepare_clip(c); t = mp.get(m["sign"])
    if q is not None: X.append(q); y.append(t if isinstance(t, int) else -1)
if a.limit: X, y = X[:a.limit], y[:a.limit]
y = np.array(y); K = y >= 0
for spec in a.models:
    name, path = spec.split("=", 1); so = ort.SessionOptions(); so.intra_op_num_threads = 1; s = ort.InferenceSession(path, so, providers=["CPUExecutionProvider"]); L, E, ms = [], [], []
    for x, v, f in X:
        t0 = time.perf_counter(); l, e = s.run(None, {"x": x[None], "valid": v[None], "fmask": f[None]}); ms.append(time.perf_counter() - t0); L.append(l[0]); E.append(e[0])
    L, E = np.array(L), np.array(E); q = np.exp((L - L.max(1, keepdims=True)) / pol["temperature"]); q /= q.sum(1, keepdims=True); C = q.shape[1] - 1; b = q[:, :C].argmax(1)
    ok = (q[:, C] < pol["max_unknown"]) & (q[:, :C].max(1) >= pol["min_top1"])
    if E.shape[1] == P.shape[1]: ok &= (E * P[b]).sum(1) >= pol["min_proto"]
    print(f"{name:14s} {os.path.getsize(path) / 1e6:5.1f} MB  top1 {(b == y)[K].mean():.4f}  accepted correct {(ok & (b == y))[K].mean():.4f} wrong {(ok & (b != y))[K].mean():.4f} unknown accepted {ok[~K].mean() if (~K).any() else 0:.4f}  native p50 {np.median(ms) * 1e3:.1f} p95 {np.quantile(ms, .95) * 1e3:.1f} ms")
