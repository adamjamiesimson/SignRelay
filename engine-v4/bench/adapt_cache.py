"""V4 embeddings in the folder format Adapt's own fitting scripts read (evaluation/adapt/v4/common.py, PR 79).

  python adapt_cache.py MODEL_DIR PLAN.json LM_DIR OUT_DIR

MODEL_DIR  engine-v4/models/v4.0-l1 or v4.1-l1 (which also gets the camera's shape, kept as "aspect" in rows.json). PLAN and LM_DIR: any Adapt plan and the landmarks extracted for it.
Every recording is read the way the app would read a SAVED example: Adapt's stored clip (V3 slots, 48 frames at most, 1/8192 rounding),
then V4's own hand assignment. OUT_DIR gets rows.json, emb.npy, logit.npy, len.npy, pts.npy, meta.json and policy-strict.json, so
ADAPT_MODEL=OUT_DIR ADAPT_CACHE=OUT_DIR is all their scripts need. Prints how far a saved clip is from the live one.
"""
import glob, json, os, shutil, sys
import numpy as np, onnxruntime as ort
HERE = os.path.dirname(os.path.abspath(__file__)); sys.path[:0] = [f"{HERE}/../train"]
from clip4 import TMAX, assign, gather, prepare  # noqa: E402
sys.path[:0] = [f"{HERE}/../../engine-v3/pipeline"]
import build_cache  # noqa: E402
S = 8192


def stored(z):
    p = build_cache.gather(z)[:, :55]; hand = np.isfinite(p[:, :42, 0]).any(1); i = np.flatnonzero(hand)
    if not len(i): return None
    c = p[max(0, i[0] - 2):i[-1] + 3]
    if len(c) > TMAX: c = c[np.floor(np.arange(TMAX) * (len(c) - 1) / (TMAX - 1) + .5).astype(int)]
    return np.clip(np.round(c * S), -32767, 32767) / S


def main(model, plan, lm, out):
    os.makedirs(out, exist_ok=True); st = {}
    for f in glob.glob(f"{lm}/status-*.jsonl"):
        for line in open(f): r = json.loads(line); st[r["key"]] = r
    o = ort.SessionOptions(); o.intra_op_num_threads = 4; net = ort.InferenceSession(f"{model}/model.onnx", o, providers=["CPUExecutionProvider"])
    shape = json.load(open(f"{model}/meta.json"))["input"]["contract"] == "clip4-3"
    def run(clips, asp):
        q = [prepare(c.astype(np.float32)) for c in clips]; l, e = net.run(["logits", "embedding"], {"x": np.stack([a[0] for a in q]), "valid": np.stack([a[1] for a in q]), "fmask": np.stack([a[2] for a in q]), **({"aspect": np.array(asp, np.float32)} if shape else {})}); return l, e
    keep = ("signer", "label", "role", "order", "known_to_general", "confusable", "new_day", "primary", "oov_group", "recorded"); rows, E, L, N, P, cos, same, seen = [], [], [], [], [], [], [], set()
    todo = [(f"{r['split']}/{r['sign']}/{r['file'][:-4]}", r) for r in json.load(open(plan))]
    for i in range(0, len(todo), 32):
        a, b, rr = [], [], []
        for k, r in todo[i:i + 32]:
            s = st.get(k)
            if not s or s["status"] != "ok" or s["sha256"] in seen: continue
            z = np.load(f"{lm}/{k}.npz"); c = stored(z)
            if c is None or np.isfinite(c[:, :42, 0]).any(1).sum() < 4: continue
            seen.add(s["sha256"]); a.append(c); b.append(gather(z)[0]); rr.append({**{x: r.get(x) for x in keep}, "key": k, "sha": s["sha256"], "aspect": float(z["width"]) / max(float(z["width"]), float(z["height"]))})
        if not a: continue
        asp = [r["aspect"] for r in rr]; l, e = run([assign(c.astype(np.float32)) for c in a], asp); l2, e2 = run([assign(c) for c in b], asp)
        cos += list((e * e2).sum(1) / np.linalg.norm(e, axis=1) / np.linalg.norm(e2, axis=1)); same += list(l[:, :-1].argmax(1) == l2[:, :-1].argmax(1)); rows += rr; E.append(e); L.append(l); N += [len(c) for c in a]
        for c in a: q = np.full((TMAX, 55, 3), np.nan, np.float16); q[:len(c)] = c; P.append(q)
    for n, v in (("emb", np.concatenate(E)), ("logit", np.concatenate(L)), ("len", np.array(N)), ("pts", np.stack(P))): np.save(f"{out}/{n}.npy", v)
    json.dump(rows, open(f"{out}/rows.json", "w")); shutil.copy(f"{model}/meta.json", out); shutil.copy(f"{model}/policy.json", f"{out}/policy-strict.json"); c = np.array(cos)
    print(json.dumps({"recordings": len(rows), "saved_vs_live_cosine": {q: round(float(np.quantile(c, q)), 4) for q in (.01, .05, .5)}, "same_best_guess": round(float(np.mean(same)), 4), "over_48_frames": round(float(np.mean([st[r["key"]]["frames"] > TMAX for r in rows])), 3)}))


if __name__ == "__main__": main(*sys.argv[1:5])
