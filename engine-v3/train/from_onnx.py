"""Recover trainable PyTorch checkpoints from an exported V3.x ensemble ONNX file.

The original checkpoints were never committed. The export keeps every weight: named initialisers, anonymous
MatMul kernels (transposed Linear weights) and depthwise Conv kernels with BatchNorm folded in. A folded
convolution is loaded into the convolution, and its BatchNorm starts as an exact identity, so evaluation output is
unchanged. Fine-tuning must first call `rebase_batchnorm` with real data, which re-splits conv and BatchNorm
without changing the function, so training-mode statistics are sensible.

  python from_onnx.py ../models/v3.1 OUT_DIR     -> OUT_DIR/<run>/{best.pt,config.json,classes.json}
"""
import json, os, sys
import numpy as np
import onnx, onnx.numpy_helper as nh
import torch

HERE = os.path.dirname(os.path.abspath(__file__)); sys.path.insert(0, HERE)
from v3model import SignModel, TMAX, N_POINTS  # noqa: E402


def recover(path, names, n_out=524):
    g = onnx.load(path).graph
    init = {i.name: nh.to_array(i) for i in g.initializer}
    mats = [init[n.input[1]] for n in g.node if n.op_type == "MatMul" and n.input[1] in init and init[n.input[1]].ndim == 2]
    convs = [(init[n.input[1]], init[n.input[2]]) for n in g.node if n.op_type == "Conv"]
    out = []
    for k, name in enumerate(names):
        m = SignModel(n_out); sd = m.state_dict()
        for key in sd:
            if f"ms.{k}.{key}" in init: sd[key] = torch.tensor(init[f"ms.{k}.{key}"].copy())
        linears = ["stem.0"]
        for b, blk in enumerate(m.blocks):
            linears += [f"blocks.{b}.inp", f"blocks.{b}.out"] if hasattr(blk, "dw") else [f"blocks.{b}.qkv", f"blocks.{b}.proj", f"blocks.{b}.ff.0", f"blocks.{b}.ff.3"]
        for l in linears:
            w = torch.tensor(mats.pop(0).T.copy()); assert w.shape == sd[l + ".weight"].shape, (l, w.shape); sd[l + ".weight"] = w
        for b, blk in enumerate(m.blocks):
            if not hasattr(blk, "dw"): continue
            w, bias = convs.pop(0)
            sd[f"blocks.{b}.dw.weight"] = torch.tensor(w.copy()); sd[f"blocks.{b}.dw.bias"] = torch.tensor(bias.copy())
            eps = blk.bn.eps
            sd[f"blocks.{b}.bn.weight"][:] = (1 + eps) ** 0.5; sd[f"blocks.{b}.bn.bias"][:] = 0
            sd[f"blocks.{b}.bn.running_mean"][:] = 0; sd[f"blocks.{b}.bn.running_var"][:] = 1
        m.load_state_dict(sd); m.eval(); out.append((name, m))
    assert not mats and not convs
    return out


@torch.no_grad()
def rebase_batchnorm(model, batches):
    """Set BatchNorm statistics from data and compensate its affine terms: eval output is unchanged."""
    model.eval(); convs = [b for b in model.blocks if hasattr(b, "dw")]; stats = {}
    def hook(i):
        def f(_, inp):
            x = inp[0]; s = stats.setdefault(i, [0, 0, 0]); n = x.shape[0] * x.shape[2]
            s[0] += n; s[1] = s[1] + x.sum((0, 2)); s[2] = s[2] + (x ** 2).sum((0, 2))
        return f
    hs = [b.bn.register_forward_pre_hook(hook(i)) for i, b in enumerate(convs)]
    for x, v, f in batches: model.embed(x, v, f)
    for h in hs: h.remove()
    for i, b in enumerate(convs):
        n, s1, s2 = stats[i]; mean = s1 / n; var = (s2 / n - mean ** 2).clamp(min=1e-4); bn = b.bn
        g, c, mu, va = bn.weight.clone(), bn.bias.clone(), bn.running_mean.clone(), bn.running_var.clone()
        old = g / (va + bn.eps).sqrt()                       # y = old*(x-mu)+c
        bn.running_mean.copy_(mean); bn.running_var.copy_(var)
        bn.weight.copy_(old * (var + bn.eps).sqrt()); bn.bias.copy_(c + old * (mean - mu))


if __name__ == "__main__":
    src, out = sys.argv[1:3]
    meta = json.load(open(f"{src}/meta.json"))
    names = ["v31-s0", "v31-bal"] if meta["version"] == "v3.1" else meta["ensemble_runs"]
    ms = recover(f"{src}/model.onnx", names)
    import onnxruntime as ort
    from export_onnx import EnsembleWrapper
    w = EnsembleWrapper([m for _, m in ms]).eval(); s = ort.InferenceSession(f"{src}/model.onnx")
    rng = np.random.default_rng(0); x = rng.normal(0.4, 0.2, (8, TMAX, N_POINTS, 3)).astype(np.float32)
    v = (rng.random((8, TMAX, N_POINTS)) < 0.8).astype(np.float32); f = np.ones((8, TMAX), np.float32); f[:, 30:] = 0; x *= v[..., None]
    a = w(*map(torch.from_numpy, (x, v, f)))[0].detach().numpy(); b = s.run(None, {"x": x, "valid": v, "fmask": f})[0]
    err = float(np.abs(a - b).max()); print("max |logit error| recovered vs ONNX", err); assert err < 1e-3
    rebase_batchnorm(ms[0][1], [tuple(map(torch.from_numpy, (x, v, f)))])
    print("after BatchNorm rebase", float(np.abs(w(*map(torch.from_numpy, (x, v, f)))[0].detach().numpy() - b).max()))
    ms = recover(f"{src}/model.onnx", names)
    for n, m in ms:
        os.makedirs(f"{out}/{n}", exist_ok=True)
        torch.save({"model": m.state_dict(), "recovered_from": meta["model_sha256"]}, f"{out}/{n}/best.pt")
        json.dump({"kind": "convformer", "dim": 192, "depth": 2, "no_face": True, "recovered_from_onnx": meta["model_sha256"]}, open(f"{out}/{n}/config.json", "w"))
        json.dump({"classes": meta["classes"], "unknown_index": meta["unknown_index"], "validation_merges": {}}, open(f"{out}/{n}/classes.json", "w"))
