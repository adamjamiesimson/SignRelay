"""Export V4.1 track L runs (all trained with --z long) to ONNX with contract clip4-3. Differs from export4.py in the input contract, in
where the prototypes come from (permitted clips only, z in the longer side's unit) and in refusing anything that is not track L.

  python export41.py --runs RUN [RUN..] --cache C --out DIR --version v4.1-l1        policy.json is then written by ../bench/fit41.py
"""
import argparse, base64, json, os, sys
import numpy as np, torch
HERE = os.path.dirname(os.path.abspath(__file__)); sys.path[:0] = [HERE]
import data41 as D  # noqa: E402
from clip4 import prepare  # noqa: E402
from data import C, UNK, vocabulary  # noqa: E402
from export4 import Net, sha  # noqa: E402
from train4 import build, predict  # noqa: E402

if __name__ == "__main__":
    ap = argparse.ArgumentParser(); ap.add_argument("--runs", nargs="+", required=True); [ap.add_argument(f"--{k}", required=True) for k in ("cache", "out", "version")]; a = ap.parse_args(); os.makedirs(f"{a.out}/float", exist_ok=True); ms = []
    for r in a.runs: c = json.load(open(f"{r}/config.json")); assert c["track"] == "L" and c["z"] == "long", r; m = build({**c}); m.load_state_dict(torch.load(f"{r}/best.pt", weights_only=False)["model"]); ms.append(m.eval())
    net = Net(ms).eval(); fp, qp = f"{a.out}/float/model.onnx", f"{a.out}/model.onnx"
    torch.onnx.export(net, (torch.zeros(2, 48, 55, 3), torch.zeros(2, 48, 55), torch.ones(2, 48)), fp, input_names=["x", "valid", "fmask"], output_names=["logits", "embedding"], dynamic_axes={k: {0: "b"} for k in ("x", "valid", "fmask", "logits", "embedding")}, opset_version=17, dynamo=False)
    from onnxruntime.quantization import QuantType, quantize_dynamic; import onnxruntime as ort; quantize_dynamic(fp, qp, weight_type=QuantType.QInt8, per_channel=False, op_types_to_quantize=["MatMul", "Gemm"]); names = {i.name for i in ort.InferenceSession(qp).get_inputs()}; assert names == {"x", "valid", "fmask"}, names
    ver = {}; X, V, M, ok = D.eval_batch(a.cache, "val", 440); I = np.nonzero(ok)[0][:400]
    with torch.no_grad(): L = net(*(torch.from_numpy(q[I]) for q in (X, V, M)))[0].numpy()
    for n, p in (("float", fp), ("int8", qp)): s = ort.InferenceSession(p, providers=["CPUExecutionProvider"]); l = np.concatenate([s.run(["logits"], {"x": X[I[i:i + 32]], "valid": V[I[i:i + 32]], "fmask": M[I[i:i + 32]]})[0] for i in range(0, len(I), 32)]); ver[f"val-{n}"] = {"max_abs_logit_error": float(np.abs(l - L).max()), "top1_agreement": float((l.argmax(1) == L.argmax(1)).mean())}
    s = D.load(a.cache, "train"); classes, mp = vocabulary(); y = np.array([mp[m["sign"]] if isinstance(mp[m["sign"]], int) else -1 for m in s.meta]); cnt = np.zeros(C, int); pick = []
    for i in np.random.default_rng(0).permutation(np.nonzero((y >= 0) & (y < UNK) & (s.len > 3))[0]):
        if cnt[y[i]] < 30: cnt[y[i]] += 1; pick.append(i)
    Q = [prepare(s.x[i, :s.len[i]].astype(np.float32)) for i in pick]; keep = [k for k, q in enumerate(Q) if q]; E = tuple(np.stack([Q[k][j] for k in keep]) for j in range(3)) + (np.ones(len(keep), bool),); Z = np.concatenate([predict(m, E)[1] for m in ms], 1); Z /= np.linalg.norm(Z, axis=1, keepdims=True); P = np.zeros((C, Z.shape[1]), np.float32); np.add.at(P, y[np.array(pick)[keep]], Z); P /= np.linalg.norm(P, axis=1, keepdims=True).clip(1e-6); h, hf = sha(qp), sha(fp)
    meta = {"version": a.version, "track": "L", "model_sha256": h, "float_sha256": hf, "classes": classes, "unknown_index": UNK, "input": {"contract": "clip4-3", "tmax": 48, "points": 55, "fps": 15, "z": "MediaPipe z x width / longer side"}, "embedding": {"id": f"asl-{a.version}:{hf[:12]}", "size": int(P.shape[1]), "metric": "cosine", "compatible_with": []}, "verification": ver, "prototypes_b64": base64.b64encode(P.astype(np.float32).tobytes()).decode(),
            "data": "PopSign ASL v2.1, FSBoard and SWL-LSE (geometry and a discarded output only), CC BY 4.0; Studio Galt ASL motion capture, CC0"}
    for d in ("", "float/"): json.dump(meta, open(f"{a.out}/{d}meta.json", "w"))
    print(json.dumps({"int8_bytes": os.path.getsize(qp), "embedding": P.shape[1], "words without a prototype": int((cnt == 0).sum()), "sha256": h, **ver}, indent=1))
