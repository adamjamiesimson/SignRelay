"""The live worker's own cuts, once, for offline comparison of models and policies.

  python segments.py cut STREAM_PREFIX               run the worker without a model (4 processes) -> STREAM_PREFIX.seg.npz
  load(prefix) -> spec, table (stream, t, hands), X, V, M     as the model receives them (raw V3 slots -> assign -> prepare)
  events(...)  -> events for score_streams.py. Same decision rule as the browser.
Exact for isolated recognition: the worker cuts signs without asking the model, and a model answers in one tick either way.
"""
import json, os, subprocess, sys
import numpy as np
HERE = os.path.dirname(os.path.abspath(__file__)); sys.path[:0] = [f"{HERE}/../train", f"{HERE}/../../engine-v3/bench"]
from clip4 import assign, prepare  # noqa: E402


def cut(prefix):
    root = f"{HERE}/../.."; ps = [subprocess.Popen(["node", "engine-v3/bench/run-worker.mjs", prefix, f"{prefix}.seg{k}.out", "--continuous", "false", "--v4", "--model", "engine-v4/models/v4.0-l1", "--segments", f"{prefix}.seg{k}", "--part", f"{k}/4"], cwd=root, stdout=subprocess.DEVNULL) for k in range(4)]
    assert all(p.wait() == 0 for p in ps); C, F = [], []
    for k in range(4): C += json.load(open(f"{prefix}.seg{k}.json")); F.append(np.fromfile(f"{prefix}.seg{k}.bin", "<f4").reshape(-1, 55, 3)); [os.remove(f"{prefix}.seg{k}{e}") for e in (".json", ".bin", ".out")]
    F = np.concatenate(F); n = np.array([c["n"] for c in C]); assert n.sum() == len(F); off = np.concatenate([[0], np.cumsum(n)]); X, V, M, H = [], [], [], []
    for a, b in zip(off[:-1], off[1:]):
        q = prepare(assign(F[a:b])); H.append(int(np.isfinite(F[a:b][:, [0, 21], 0]).any(1).sum()))
        x, v, m = q if q else (np.zeros((48, 55, 3), np.float32), np.zeros((48, 55), np.float32), np.zeros(48, np.float32)); X.append(x); V.append(v); M.append(m)
    np.savez(f"{prefix}.seg.npz", X=np.array(X), V=np.array(V), M=np.array(M), hands=H, stream=[c["stream"] for c in C], t=[c["t"] for c in C]); print(prefix, len(C), "signs cut")


def load(prefix): z = np.load(f"{prefix}.seg.npz"); return json.load(open(f"{prefix}.json")), {k: z[k] for k in ("stream", "t", "hands")}, z["X"], z["V"], z["M"]


if __name__ == "__main__": [cut(p) for p in sys.argv[2:]]
