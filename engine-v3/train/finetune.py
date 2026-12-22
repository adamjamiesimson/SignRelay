"""Fine-tune V3.1 into a V3.2 candidate (CPU, resumable). One factor per flag, for ablations.

  python finetune.py --init runs/v31-s0 --cache CACHE --out runs/X --epochs 10 [--splice P] [--straddle P] [--shape] [--gap P]

--splice P    with probability P train on the sign *in context*: cut to signing space, joined to neighbouring signs
              (interpolated transition), window edges jittered. Label = the centred sign.
--straddle P  per batch, P*bs extra UNKNOWN windows: end of one sign + start of the next, or under a third of a sign.
--shape       add the ShapeFeatures stream (zero-initialised).
Selection uses validation signers only: `score` = mean of top-1 on full clips and on fixed in-context windows.
"""
from __future__ import annotations
import argparse, copy, json, math, os, sys, time
import numpy as np, torch
import torch.nn.functional as F
HERE = os.path.dirname(os.path.abspath(__file__)); sys.path[:0] = [HERE, os.path.join(HERE, "..", "pipeline"), os.path.join(HERE, "..", "bench")]
from v3model import SignModel, prepare_clip, sign_span  # noqa: E402
from train import augment, batchify, predict, load_split  # noqa: E402
from from_onnx import rebase_batchnorm  # noqa: E402
from make_streams import align, body, bridge, signing  # noqa: E402
from points import MIRROR  # noqa: E402
import labels  # noqa: E402


def core(c):
    """The part of a clip with a hand in signing space, or None."""
    c = c.astype(np.float32); e = np.nonzero(signing(c))[0]
    return c[e[0]:e[-1] + 1] if len(e) >= 5 and e[-1] - e[0] >= 5 else None


def join(a, b, rng):
    b = align(b, body(a)); return np.concatenate([a, bridge(a[-1], b[0], int(rng.integers(3, 8))), b])


def spliced(c, other, rng):
    """Centre sign with a neighbour on one or both sides; the window cuts into the neighbours or slightly into the sign."""
    m = core(c)
    if m is None: return c
    x, s, e = m, 0, len(m)
    if rng.random() < .85:
        o = core(other())
        if o is not None: x = join(align(o, body(m)), m, rng); s, e = len(x) - len(m), len(x)
    if rng.random() < .85:
        o = core(other())
        if o is not None: x = join(x, o, rng)
    return x[max(0, s - int(rng.integers(-2, 8))):min(len(x), e + int(rng.integers(-2, 8)))]


def straddle(c, other, rng):
    m, o = core(c), core(other())
    if m is None or o is None: return None
    if rng.random() < .25:  # under a third of one sign, entering or leaving
        k = max(4, int(len(m) * rng.uniform(.12, .33))); return m[:k] if rng.random() < .5 else m[-k:]
    a, b = m[-max(3, int(len(m) * rng.uniform(.25, .5))):], o[:max(3, int(len(o) * rng.uniform(.25, .5)))]
    return join(a, b, rng)


def flip(c):
    c = c[:, MIRROR].copy(); c[..., 0] = -c[..., 0]; return c


def main():
    ap = argparse.ArgumentParser()
    for k in ("init", "cache", "out"): ap.add_argument(f"--{k}", required=True)
    ap.add_argument("--epochs", type=int, default=10); ap.add_argument("--bs", type=int, default=64); ap.add_argument("--lr", type=float, default=6e-4)
    ap.add_argument("--splice", type=float, default=0); ap.add_argument("--straddle", type=float, default=0); ap.add_argument("--shape", action="store_true")
    ap.add_argument("--unknown-weight", type=float, default=.3); ap.add_argument("--balance", type=float, default=0); ap.add_argument("--seed", type=int, default=0)
    ap.add_argument("--threads", type=int, default=2); ap.add_argument("--limit", type=int, default=0); ap.add_argument("--ema", type=float, default=.998)
    a = ap.parse_args(); torch.set_num_threads(a.threads); torch.manual_seed(a.seed); rng = np.random.default_rng(a.seed); os.makedirs(a.out, exist_ok=True)
    cls = json.load(open(f"{a.init}/classes.json")); C = len(cls["classes"]); UNK = C
    classes, mapping = labels.build(json.load(open(f"{HERE}/../vocabulary/popsign_signs.json")), labels.load_policy()); assert classes == cls["classes"]
    ini = json.load(open(f"{a.init}/config.json"))
    cfg = {"kind": "convformer", "dim": 192, "depth": 2, "no_face": True, "shape": a.shape or ini.get("shape", False), **vars(a)}; cfg["shape"] = a.shape or ini.get("shape", False)
    json.dump(cfg, open(f"{a.out}/config.json", "w"), indent=1); json.dump(cls, open(f"{a.out}/classes.json", "w"))
    lab = lambda y: UNK if y == "unknown_train" else (y if isinstance(y, int) else None)
    cl, ys, _ = load_split(a.cache, "train", mapping)
    train = [(c, lab(y)) for c, y in zip(cl, ys) if lab(y) is not None and sign_span(c) is not None]
    if a.limit: train = train[:a.limit]
    known = [c for c, y in train if y != UNK]
    if os.path.exists(f"{a.cache}/fs_train.npz"):
        z = np.load(f"{a.cache}/fs_train.npz"); o, p = z["offsets"], z["pts"]; train += [(p[o[i]:o[i + 1]], UNK) for i in range(len(o) - 1) if sign_span(p[o[i]:o[i + 1]]) is not None]
    for c, _ in train: c[:, 55:] = np.nan
    vc, vy, _ = load_split(a.cache, "val", mapping); idx = [i for i, y in enumerate(vy) if isinstance(y, int)]; vt = np.array([vy[i] for i in idx]); vc = [vc[i].astype(np.float32) for i in idx]
    for c in vc: c[:, 55:] = np.nan
    vr = np.random.default_rng(7); vo = lambda: vc[int(vr.integers(len(vc)))]
    vsets = {"full": [prepare_clip(c) for c in vc], "context": [prepare_clip(spliced(c, vo, vr)) for c in vc]}
    vneg = [q for q in (straddle(c, vo, vr) for c in vc[::3]) if q is not None]; vneg = [prepare_clip(q) for q in vneg]
    model = SignModel(C + 1, shape=cfg["shape"]); sd = torch.load(f"{a.init}/best.pt", weights_only=False)["model"]
    miss = model.load_state_dict(sd, strict=False); assert not miss.unexpected_keys and all("shape" in k for k in miss.missing_keys), miss
    if ini.get("recovered_from_onnx"):
        pick = rng.permutation(len(train))[:1024]; pp = [prepare_clip(train[i][0].astype(np.float32)) for i in pick]
        rebase_batchnorm(model, [batchify(pp[i:i + 128]) for i in range(0, 1024 if len(pp) >= 1024 else len(pp), 128)])
    ema = copy.deepcopy(model)
    dec = [p for n, p in model.named_parameters() if p.ndim > 1]; nod = [p for n, p in model.named_parameters() if p.ndim <= 1]
    opt = torch.optim.AdamW([{"params": dec, "weight_decay": .05}, {"params": nod, "weight_decay": 0}], lr=a.lr)
    spe = math.ceil(len(train) / a.bs); total = spe * a.epochs; warm = max(1, spe // 2)
    sched = torch.optim.lr_scheduler.LambdaLR(opt, lambda s: min(1, (s + 1) / warm) * (.02 + .98 * .5 * (1 + math.cos(math.pi * min(1, s / total)))))
    cw = torch.ones(C + 1); cw[UNK] = a.unknown_weight
    if a.balance:
        cnt = np.bincount([y for _, y in train if y != UNK], minlength=C); med = np.median(cnt[cnt > 0]); cw[:C] = torch.tensor(np.where(cnt > 0, (med / np.maximum(cnt, 1)) ** a.balance, 1.), dtype=torch.float32)

    def evaluate(m, ep, extra):
        r = {"epoch": ep, **extra}
        for n, pp in vsets.items():
            ok, L, _ = predict(m, pp); hit = L[:, :C].argmax(1) == vt[ok]; r[n + "_top1"] = round(float(hit.sum() / len(vt)), 4)
            q = np.exp(L - L.max(1, keepdims=True)); q /= q.sum(1, keepdims=True); r[n + "_unk"] = round(float((q[:, UNK] >= .3).mean()), 4)
        ok, L, _ = predict(m, vneg); q = np.exp(L - L.max(1, keepdims=True)); q /= q.sum(1, keepdims=True)
        r["straddle_unk"] = round(float((q[:, UNK] >= .3).mean()), 4); r["straddle_conf"] = round(float(((q[:, :C].max(1) >= .7) & (q[:, UNK] < .3)).mean()), 4)
        r["score"] = round((r["full_top1"] + r["context_top1"]) / 2, 4)
        print(json.dumps(r), flush=True); open(f"{a.out}/log.jsonl", "a").write(json.dumps(r) + "\n"); return r

    start, best = 0, -1.
    if os.path.exists(f"{a.out}/ckpt.pt"):
        ck = torch.load(f"{a.out}/ckpt.pt", weights_only=False); model.load_state_dict(ck["model"]); ema.load_state_dict(ck["ema"]); opt.load_state_dict(ck["opt"]); sched.load_state_dict(ck["sched"]); start, best = ck["epoch"] + 1, ck["best"]; rng = np.random.default_rng(a.seed + 1000 * start)
    else:
        print("train", len(train), "val", len(vt), "steps/epoch", spe, flush=True); evaluate(ema, -1, {"loss": None})
    other = lambda: known[int(rng.integers(len(known)))]
    for ep in range(start, a.epochs):
        t0 = time.time(); order = rng.permutation(len(train)); tl = n = 0; model.train()
        for i in range(0, len(order), a.bs):
            items, y = [], []
            for j in order[i:i + a.bs]:
                c, l = train[j]
                if l != UNK and rng.random() < a.splice: c = spliced(c, other, rng)
                p = prepare_clip(augment(c, rng))
                if p is not None: items.append(p); y.append(l)
            for _ in range(int(a.straddle * a.bs)):
                q = straddle(other(), other, rng); p = None if q is None else prepare_clip(augment(q, rng))
                if p is not None: items.append(p); y.append(UNK)
            if len(items) < 8: sched.step(); continue
            x, v, m = batchify(items); k = int(m.sum(1).max()); x, v, m = x[:, :k], v[:, :k], m[:, :k]; yt = torch.tensor(y)
            loss = F.cross_entropy(model(x, v, m), yt, weight=cw, label_smoothing=.1)
            opt.zero_grad(); loss.backward(); torch.nn.utils.clip_grad_norm_(model.parameters(), 1.); opt.step(); sched.step(); tl += loss.item() * len(y); n += len(y)
            with torch.no_grad():
                for pe, pm in zip(ema.parameters(), model.parameters()): pe.lerp_(pm, 1 - a.ema)
                for be, bm in zip(ema.buffers(), model.buffers()): be.copy_(bm) if not be.is_floating_point() else be.lerp_(bm, 1 - a.ema)
        r = evaluate(ema, ep, {"loss": round(tl / n, 4), "sec": round(time.time() - t0, 1)})
        if r["score"] > best: best = r["score"]; torch.save({"model": ema.state_dict(), "epoch": ep, "score": best}, f"{a.out}/best.pt")
        torch.save({"model": model.state_dict(), "ema": ema.state_dict(), "opt": opt.state_dict(), "sched": sched.state_dict(), "epoch": ep, "best": best}, f"{a.out}/ckpt.pt")
    print("done", best, flush=True)


if __name__ == "__main__": main()
