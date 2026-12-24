"""Export one trained V4 run (or an ensemble) to ONNX, float and INT8, with class prototypes, embedding identity and policy.

  python export4.py --runs RUN [RUN..] --cache C --out DIR --version v4.0-r1 --track R [--policy policy.json]
Checks PyTorch against ONNX Runtime on development clips. Dynamic INT8 covers matrix multiplications; convolutions stay float.
"""
import argparse, base64, hashlib, json, os, sys
import numpy as np, torch, torch.nn.functional as F
HERE = os.path.dirname(os.path.abspath(__file__)); sys.path[:0] = [HERE]
from data import C, UNK, eval_batch, vocabulary  # noqa: E402
from train4 import build, load_sets, predict  # noqa: E402
sha = lambda p: hashlib.sha256(open(p, "rb").read()).hexdigest()


class Net(torch.nn.Module):
    """Mean log-probability of the members; embeddings normalised, joined and normalised again."""
    def __init__(self, ms): super().__init__(); self.ms = torch.nn.ModuleList(ms)
    def forward(self, x, valid, fmask):
        L, E = [], []
        for m in self.ms: e = m.embed(x, valid, fmask); L.append(torch.log_softmax(m.classify(e), -1)); E.append(F.normalize(e, dim=-1))
        return torch.stack(L).mean(0), F.normalize(torch.cat(E, -1), dim=-1)


def prototypes(models, cache, track, harmony):
    a = argparse.Namespace(cache=cache, track=track, harmony=harmony); x, ln, y, *_ = load_sets(a); from clip4 import prepare; S = None; n = np.zeros(C); P = 0
    keep = np.nonzero((y >= 0) & (y < UNK))[0]; rng = np.random.default_rng(0); keep = rng.permutation(keep); cnt = np.zeros(C, int); pick = []
    for i in keep:
        if cnt[y[i]] < 30: cnt[y[i]] += 1; pick.append(i)
    Q = [prepare(x[i, :ln[i]].astype(np.float32)) for i in pick]; E = tuple(np.stack([q[k] for q in Q]) for k in range(3)) + (np.ones(len(Q), bool),); Z = np.concatenate([predict(m, E)[1] for m in models], 1); Z /= np.linalg.norm(Z, axis=1, keepdims=True); P = np.zeros((C, Z.shape[1]), np.float32); np.add.at(P, y[pick], Z); return P / np.linalg.norm(P, axis=1, keepdims=True).clip(1e-6)


def main():
    ap = argparse.ArgumentParser(); ap.add_argument("--runs", nargs="+", required=True); ap.add_argument("--policy")
    for k in ("cache", "out", "version", "track", "harmony"): ap.add_argument(f"--{k}", required=True)
    a = ap.parse_args(); os.makedirs(f"{a.out}/float", exist_ok=True); ms, cfgs = [], []
    for r in a.runs: c = json.load(open(f"{r}/config.json")); m = build(c); m.load_state_dict(torch.load(f"{r}/best.pt", weights_only=False)["model"]); ms.append(m.eval()); cfgs.append(c)
    net = Net(ms).eval(); z = (torch.zeros(2, 48, 55, 3), torch.zeros(2, 48, 55), torch.ones(2, 48)); fp = f"{a.out}/float/model.onnx"
    torch.onnx.export(net, z, fp, input_names=["x", "valid", "fmask"], output_names=["logits", "embedding"], dynamic_axes={k: {0: "b"} for k in ("x", "valid", "fmask", "logits", "embedding")}, opset_version=17, dynamo=False)
    from onnxruntime.quantization import QuantType, quantize_dynamic; import onnxruntime as ort; qp = f"{a.out}/model.onnx"; quantize_dynamic(fp, qp, weight_type=QuantType.QInt8, per_channel=False, op_types_to_quantize=["MatMul", "Gemm"])
    ver = {}
    for sp in ("val", "aslc_dev4"):
        X, V, M, ok = eval_batch(a.cache, sp, 440); I = np.nonzero(ok)[0][:400]
        with torch.no_grad(): L = net(*(torch.from_numpy(q[I]) for q in (X, V, M)))[0].numpy()
        for n, p in (("float", fp), ("int8", qp)):
            s = ort.InferenceSession(p, providers=["CPUExecutionProvider"]); l = np.concatenate([s.run(["logits"], {"x": X[I[i:i + 32]], "valid": V[I[i:i + 32]], "fmask": M[I[i:i + 32]]})[0] for i in range(0, len(I), 32)]); ver[f"{sp}-{n}"] = {"max_abs_logit_error": float(np.abs(l - L).max()), "top1_agreement": float((l.argmax(1) == L.argmax(1)).mean())}
    P = prototypes(ms, a.cache, a.track, a.harmony); h, hf = sha(qp), sha(fp)
    pol = json.load(open(a.policy)) if a.policy else {"temperature": 1., "max_unknown": .5, "min_top1": .5, "min_margin": None, "min_proto": 0., "min_hand_frames": 3}; json.dump(pol, open(f"{a.out}/policy.json", "w"), indent=1); json.dump(pol, open(f"{a.out}/float/policy.json", "w"), indent=1)
    meta = {"version": a.version, "track": a.track, "model_sha256": h, "float_sha256": hf, "classes": vocabulary()[0], "unknown_index": UNK, "input": {"contract": "clip4-2", "tmax": 48, "points": 55, "fps": 15},
            "embedding": {"id": f"asl-{a.version}:{hf[:12]}", "size": int(P.shape[1]), "metric": "cosine", "compatible_with": []}, "verification": ver, "prototypes_b64": base64.b64encode(P.astype(np.float32).tobytes()).decode(),
            "data": "PopSign ASL v2.1 and FSBoard, CC BY 4.0" + ("; ASL Citizen (Microsoft Research licence: non-commercial research only, do not redistribute)" if a.track == "R" else "")}
    for d in ("", "float/"): json.dump(meta, open(f"{a.out}/{d}meta.json", "w"))
    print(json.dumps({"int8_bytes": os.path.getsize(qp), "float_bytes": os.path.getsize(fp), "sha256": h, **ver}, indent=1))


if __name__ == "__main__": main()
