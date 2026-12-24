"""Export V4.1 track L runs to ONNX with contract clip4-3: clip4-2 plus `aspect`, the camera's width / longer side. The graph gives each member z in
the unit it was trained on. Prototypes come from permitted clips only. Refuses anything that is not track L.

  python export41.py --runs RUN [RUN..] --cache C --out DIR --version v4.1-l1        policy.json is then written by ../bench/fit41.py
"""
import argparse, base64, json, os, sys
import numpy as np, torch, torch.nn.functional as F
HERE = os.path.dirname(os.path.abspath(__file__)); sys.path[:0] = [HERE]
import data41 as D  # noqa: E402
from clip4 import prepare  # noqa: E402
from data import C, UNK, vocabulary  # noqa: E402
from export4 import sha  # noqa: E402
from train4 import build  # noqa: E402


class Net(torch.nn.Module):
    """Mean log-probability of the members; embeddings normalised, joined and normalised again. long[k]: member k wants z in longer sides."""
    def __init__(self, ms, long): super().__init__(); self.ms = torch.nn.ModuleList(ms); self.long = long
    def forward(self, x, valid, fmask, aspect):
        L, E = [], []; xl = torch.cat([x[..., :2], x[..., 2:] * aspect[:, None, None, None]], -1)
        for m, l in zip(self.ms, self.long): e = m.embed(xl if l else x, valid, fmask); L.append(torch.log_softmax(m.classify(e), -1)); E.append(F.normalize(e, dim=-1))
        return torch.stack(L).mean(0), F.normalize(torch.cat(E, -1), dim=-1)

if __name__ == "__main__":
    ap = argparse.ArgumentParser(); ap.add_argument("--runs", nargs="+", required=True); [ap.add_argument(f"--{k}", required=True) for k in ("cache", "out", "version")]; a = ap.parse_args(); os.makedirs(f"{a.out}/float", exist_ok=True); ms, long = [], []; IN = ["x", "valid", "fmask", "aspect"]
    for r in a.runs: c = json.load(open(f"{r}/config.json")); assert c.get("track", "L") == "L" and "R" not in str(c.get("track")), r; m = build(c); long.append(c.get("z") == "long"); m.load_state_dict(torch.load(f"{r}/best.pt", weights_only=False)["model"]); ms.append(m.eval())
    net = Net(ms, long).eval(); fp, qp = f"{a.out}/float/model.onnx", f"{a.out}/model.onnx"
    torch.onnx.export(net, (torch.zeros(2, 48, 55, 3), torch.zeros(2, 48, 55), torch.ones(2, 48), torch.tensor([1., .75])), fp, input_names=IN, output_names=["logits", "embedding"], dynamic_axes={k: {0: "b"} for k in (*IN, "logits", "embedding")}, opset_version=17, dynamo=False)
    from onnxruntime.quantization import QuantType, quantize_dynamic; import onnxruntime as ort; quantize_dynamic(fp, qp, weight_type=QuantType.QInt8, per_channel=False, op_types_to_quantize=["MatMul", "Gemm"]); names = {i.name for i in ort.InferenceSession(qp).get_inputs()}; assert names == set(IN), names
    ver = {}; X, V, M, ok = D.eval_batch(a.cache, "val", 440, z="delivered"); A = D.zfactor(json.load(open(f"{a.cache}/val.json"))[:len(X)], "long"); I = np.nonzero(ok)[0][:400]
    with torch.no_grad(): L = net(*(torch.from_numpy(q[I]) for q in (X, V, M, A)))[0].numpy()
    for n, p in (("float", fp), ("int8", qp)): s = ort.InferenceSession(p, providers=["CPUExecutionProvider"]); l = np.concatenate([s.run(["logits"], {"x": X[I[i:i + 32]], "valid": V[I[i:i + 32]], "fmask": M[I[i:i + 32]], "aspect": A[I[i:i + 32]]})[0] for i in range(0, len(I), 32)]); ver[f"val-{n}"] = {"max_abs_logit_error": float(np.abs(l - L).max()), "top1_agreement": float((l.argmax(1) == L.argmax(1)).mean())}
    s = D.load(a.cache, "train", "delivered"); A = D.zfactor(s.meta, "long"); classes, mp = vocabulary(); y = np.array([mp[m["sign"]] if isinstance(mp[m["sign"]], int) else -1 for m in s.meta]); cnt = np.zeros(C, int); pick = []
    for i in np.random.default_rng(0).permutation(np.nonzero((y >= 0) & (y < UNK) & (s.len > 3))[0]):
        if cnt[y[i]] < 30: cnt[y[i]] += 1; pick.append(i)
    Q = [prepare(s.x[i, :s.len[i]].astype(np.float32)) for i in pick]; keep = [k for k, q in enumerate(Q) if q]; E = [np.stack([Q[k][j] for k in keep]) for j in range(3)] + [A[np.array(pick)[keep]]]
    with torch.no_grad(), torch.autocast("cpu", torch.bfloat16): Z = np.concatenate([net(*(torch.from_numpy(q[i:i + 256]) for q in E))[1].float().numpy() for i in range(0, len(keep), 256)])
    Z /= np.linalg.norm(Z, axis=1, keepdims=True); P = np.zeros((C, Z.shape[1]), np.float32); np.add.at(P, y[np.array(pick)[keep]], Z); P /= np.linalg.norm(P, axis=1, keepdims=True).clip(1e-6); h, hf = sha(qp), sha(fp)
    meta = {"version": a.version, "track": "L", "model_sha256": h, "float_sha256": hf, "classes": classes, "unknown_index": UNK, "input": {"contract": "clip4-3", "tmax": 48, "points": 55, "fps": 15, "aspect": "camera width / longer side"}, "members": [os.path.basename(r.rstrip("/")) for r in a.runs], "embedding": {"id": f"asl-{a.version}:{hf[:12]}", "size": int(P.shape[1]), "metric": "cosine", "compatible_with": []}, "verification": ver, "prototypes_b64": base64.b64encode(P.astype(np.float32).tobytes()).decode(),
            "data": "PopSign ASL v2.1, FSBoard and SWL-LSE (geometry and a discarded output only), CC BY 4.0; Studio Galt ASL motion capture, CC0"}
    for d in ("", "float/"): json.dump(meta, open(f"{a.out}/{d}meta.json", "w"))
    print(json.dumps({"int8_bytes": os.path.getsize(qp), "embedding": P.shape[1], "words without a prototype": int((cnt == 0).sum()), "sha256": h, **ver}, indent=1))
