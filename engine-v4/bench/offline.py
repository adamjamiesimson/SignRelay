"""Models on the live worker's own cuts (segments.py): logits once, any policy afterwards.

  python offline.py STREAM_PREFIX OUT.npz MODEL        MODEL: a folder with model.onnx, or RUN[+RUN...] of train4/train41
  python offline.py check STREAM_PREFIX OUT.npz POLICY_DIR     prints the scores under POLICY_DIR/policy.json, as report.py would
"""
import base64, json, os, sys
import numpy as np
HERE = os.path.dirname(os.path.abspath(__file__)); sys.path[:0] = [HERE, f"{HERE}/../train", f"{HERE}/../../engine-v3/bench"]
from score_streams import accepted, score  # noqa: E402
from segments import load  # noqa: E402


def z_of(prefix, spec): return {s["signer"]: None for s in spec["streams"]}


def logits(prefix, model, aspect=1.):
    """aspect: width / longer side of the stream's camera, used only when the model wants z in the longer side's unit."""
    spec, seg, X, V, M = load(prefix); ok = M.sum(1) > 0; idx = np.nonzero(ok)[0]
    if os.path.exists(f"{model}/model.onnx"):
        import onnxruntime as ort; o = ort.SessionOptions(); o.intra_op_num_threads = 4; s = ort.InferenceSession(f"{model}/model.onnx", o, providers=["CPUExecutionProvider"]); meta = json.load(open(f"{model}/meta.json")); X = X.copy()
        if meta["input"]["contract"] == "clip4-3": X[..., 2] *= aspect if np.ndim(aspect) == 0 else np.asarray(aspect)[:, None, None]
        r = [s.run(["logits", "embedding"], {"x": X[idx[i:i + 32]], "valid": V[idx[i:i + 32]], "fmask": M[idx[i:i + 32]]}) for i in range(0, len(idx), 32)]; P = np.frombuffer(base64.b64decode(meta["prototypes_b64"]), np.float32).reshape(len(meta["classes"]), -1); l, e = (np.concatenate([q[k] for q in r]) for k in (0, 1))
        L = np.full((len(ok), l.shape[1]), -30., np.float32); L[idx] = l; E = np.zeros((len(ok), e.shape[1]), np.float32); E[idx] = e; return spec, seg, L, E, P
    raise SystemExit("export the run first")


def events(seg, L, E, P, classes, T):
    q = np.exp((L - L.max(1, keepdims=True)) / T); q /= q.sum(1, keepdims=True); k = q[:, :-1]; b = k.argmax(1); p2 = np.sort(k, 1)[:, -2]; c = (E * P[b]).sum(1)
    return [{"stream": int(seg["stream"][i]), "t": float(seg["t"][i]), "best": classes[b[i]], "p": float(k[i, b[i]]), "p2": float(p2[i]), "unk": float(q[i, -1]), "proto": float(c[i]), "hands": int(seg["hands"][i]), "i": i} for i in range(len(L))]


if __name__ == "__main__":
    if sys.argv[1] == "check":
        spec = json.load(open(f"{sys.argv[2]}.json")); z = np.load(sys.argv[3]); pol = json.load(open(f"{sys.argv[4]}/policy.json")); classes = json.load(open(f"{HERE}/../models/v4.0-l1/meta.json"))["classes"]
        print({k: v for k, v in score(spec, events(z, z["L"], z["E"], z["P"], classes, pol["temperature"]), lambda e: accepted(e, pol)).items() if k in ("signs", "recall", "wrong_rate", "unknown_far", "motion_accepts", "delay_p50")})
    else: spec, seg, L, E, P = logits(sys.argv[1], sys.argv[3]); np.savez(sys.argv[2], L=L, E=E, P=P, **seg); print(sys.argv[2], len(L))
