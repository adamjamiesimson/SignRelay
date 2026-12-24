"""V4 L embeddings for recordings that already have a V3.1 cache.   python embed.py LM_DIR V31_CACHE OUT
Same rows in the same order as V31_CACHE, so that every comparison between the models is paired. The input is the clip as
lib/adapt/clip.ts stores it, which has no second hand that MediaPipe labelled like the first."""
import json, os, sys, time
from concurrent.futures import ThreadPoolExecutor
import numpy as np, onnxruntime as ort
HERE = os.path.dirname(os.path.abspath(__file__)); ROOT = os.path.join(HERE, "..", "..", ".."); sys.path[:0] = [os.path.join(HERE, "..", "v4"), os.path.join(ROOT, "engine-v4", "train")]
from cache import stored  # noqa: E402
from clip4 import assign, prepare  # noqa: E402
MODEL = os.path.join(ROOT, "engine-v4/models/v4.0-l1")


def session(threads=1):
    o = ort.SessionOptions(); o.intra_op_num_threads = threads; o.log_severity_level = 3; return ort.InferenceSession(f"{MODEL}/model.onnx", o, providers=["CPUExecutionProvider"])


def run(sess, clips):
    """Stored clips [T,55,3] -> embeddings, logits. One at a time: INT8 rounding depends on what else is in a batch, and the app runs single clips."""
    E, L = [], []
    for c in clips: x, v, m = prepare(assign(np.asarray(c, np.float32))); l, e = sess.run(["logits", "embedding"], dict(x=x[None], valid=v[None], fmask=m[None])); E.append(e[0]); L.append(l[0])
    return np.array(E, np.float32), np.array(L, np.float32)


if __name__ == "__main__":
    lm, src, out = sys.argv[1:4]; t0 = time.time(); os.makedirs(out, exist_ok=True); rows = json.load(open(f"{src}/rows.json")); s = session()
    with ThreadPoolExecutor(4) as pool: parts = list(pool.map(lambda R: run(s, [stored(np.load(f"{lm}/{r['key']}.npz")) for r in R]), [rows[i:i + 64] for i in range(0, len(rows), 64)]))
    np.save(f"{out}/emb.npy", np.concatenate([p[0] for p in parts])); np.save(f"{out}/logit.npy", np.concatenate([p[1] for p in parts])); json.dump(rows, open(f"{out}/rows.json", "w"))
    for n in ("len", "pts"):
        if not os.path.exists(f"{out}/{n}.npy"): os.symlink(os.path.abspath(f"{src}/{n}.npy"), f"{out}/{n}.npy")
    print(len(rows), "recordings", round(time.time() - t0), "s")
