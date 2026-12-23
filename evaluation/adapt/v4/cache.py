"""Everything the 4.0 research needs from each recording, computed once.   python cache.py PLAN LM_DIR OUT_DIR
Resumable: rerun while an extraction is still going. Uses the stored-clip rounding of lib/adapt/clip.ts, so what is measured is
what the app would match.

OUT_DIR/rows.json  one row per recording        emb.npy   [N, 384]     V3.1 embedding
tok.npy  [N, 48, 384] float16: the network's features per frame, just before it averages them over time
pts.npy  [N, 48, 55, 3] float16, NaN = missing  len.npy   [N]          frames
logit.npy [N, 524]"""
import glob, json, os, sys
from concurrent.futures import ThreadPoolExecutor
import numpy as np
import onnx, onnxruntime as ort

ROOT = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "..", "..")
sys.path.insert(0, os.path.join(ROOT, "engine-v3", "pipeline"))
from build_cache import gather  # noqa: E402
T, P, S = 48, 55, 8192


def stored(z):
    """packClip + unpackClip: span of visible hands with two frames around it, at most 48 frames, int16."""
    p = gather(z)[:, :P]; ok = np.isfinite(p).all(-1); hand = np.isfinite(p[:, :42, 0]).any(1)
    if not hand.any(): return None
    i = np.flatnonzero(hand); seg = p[max(0, i[0] - 2):i[-1] + 3]
    if len(seg) > T: seg = seg[np.floor(np.arange(T) * (len(seg) - 1) / (T - 1) + .5).astype(int)]
    return np.clip(np.round(seg * S), -32767, 32767) / S


def session():
    m = onnx.load(os.path.join(ROOT, "public/models/asl-v31/model.onnx")); g = m.graph; by = {o: n for n in g.node for o in n.output}; names = []
    for n in g.node:
        if n.op_type == "LayerNormalization" and n.name.startswith("/norm"): names.append(by[by[n.input[0]].input[0]].input[0])   # LN <- Div <- ReduceSum <- features * mask
    assert len(names) == 2, names
    for n in names: g.output.append(onnx.helper.make_tensor_value_info(n, onnx.TensorProto.FLOAT, None))
    o = ort.SessionOptions(); o.intra_op_num_threads = 1; o.log_severity_level = 3
    return ort.InferenceSession(m.SerializeToString(), o, providers=["CPUExecutionProvider"]), names


def batch(clips):
    x = np.zeros((len(clips), T, 86, 3), np.float32); v = np.zeros((len(clips), T, 86), np.float32); f = np.zeros((len(clips), T), np.float32)
    for i, c in enumerate(clips): n = len(c); ok = np.isfinite(c).all(-1); x[i, :n, :P] = np.where(ok[..., None], c, 0); v[i, :n, :P] = ok; f[i, :n] = 1
    return dict(x=x, valid=v, fmask=f)


def main(plan, lm, out):
    os.makedirs(out, exist_ok=True); status = {}
    for name in glob.glob(f"{lm}/status-*.jsonl"):
        for line in open(name):
            r = json.loads(line); status[r["key"]] = r
    old = json.load(open(f"{out}/rows.json")) if os.path.exists(f"{out}/rows.json") else []; have = {r["key"] for r in old}; todo, seen = [], {r["sha"] for r in old}
    for r in json.load(open(plan)):
        key = f"{r['split']}/{r['sign']}/{r['file'][:-4]}"; s = status.get(key)
        if key in have or not s or s["status"] != "ok" or s["sha256"] in seen: continue
        seen.add(s["sha256"]); todo.append({**{k: r.get(k) for k in ("signer", "label", "role", "order", "known_to_general", "confusable", "new_day", "primary", "oov_group", "recorded")}, "key": key, "sha": s["sha256"]})
    sess, names = session(); want = ["embedding", "logits", *names]
    def work(rows):
        clips = [stored(np.load(f"{lm}/{r['key']}.npz")) for r in rows]; keep = [i for i, c in enumerate(clips) if c is not None and np.isfinite(c[:, :42, 0]).any(1).sum() >= 4]
        if not keep: return None
        c = [clips[i] for i in keep]; o = sess.run(want, batch(c)); pts = np.full((len(c), T, P, 3), np.nan, np.float16)
        for i, a in enumerate(c): pts[i, :len(a)] = a
        return [rows[i] for i in keep], o[0], o[1], np.concatenate(o[2:], -1).astype(np.float16), pts, np.array([len(a) for a in c])
    with ThreadPoolExecutor(4) as pool: parts = [p for p in pool.map(work, [todo[i:i + 32] for i in range(0, len(todo), 32)]) if p]
    rows = old + [r for p in parts for r in p[0]]
    for j, n in enumerate(("emb", "logit", "tok", "pts", "len"), 1):
        a = [np.load(f"{out}/{n}.npy")] if old else []; np.save(f"{out}/{n}.npy", np.concatenate(a + [p[j] for p in parts]))
    json.dump(rows, open(f"{out}/rows.json", "w")); print(len(rows), "recordings,", len(todo) - sum(len(p[0]) for p in parts), "unusable, of", len(todo), "new")


if __name__ == "__main__": main(*sys.argv[1:4])
