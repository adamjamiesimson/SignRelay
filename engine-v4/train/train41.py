"""Train one V4.1 network on track L data only (CPU, bfloat16, resumable). Default settings repeat V4's l-tcn without V3.1 distillation.

  python train41.py --cache C --out RUN [--z long|delivered|none] [--hands table|v4|none] [--cam .5] [--swl .5] [--slma] [--kd31 1 --runs31 A B] ...

The weights of the last epoch (moving average) are kept: nothing is selected. Development scores are printed for design decisions and
come from PopSign val (licence-clean) and, for information, ASL Citizen people.
"""
import argparse, copy, json, math, os, sys, time
import numpy as np, torch, torch.nn.functional as F
HERE = os.path.dirname(os.path.abspath(__file__)); sys.path[:0] = [HERE]
import data41 as D  # noqa: E402
from data import C, UNK, vocabulary  # noqa: E402
from knownmap import known_map  # noqa: E402
from train4 import build, predict, score  # noqa: E402

TWO = f"{os.environ.get('SIGNRELAY_DATA', '/home/user/data')}/v4/two_handed.json"


def dev_truth(cache, sp, mp):
    m = json.load(open(f"{cache}/{sp}.json")); return np.array([(mp[r["sign"]] if isinstance(mp[r["sign"]], int) else -1) if sp == "val" else known_map().get(r.get("aslc_gloss"), -1) if r.get("role") == "known" else -1 for r in m])


def dev_scores(model, dev):
    out, two = {}, np.array(json.load(open(TWO))["classes"])
    for n, (E, t) in dev.items():
        L, _ = predict(model, E); q = np.exp(L - L.max(1, keepdims=True)); q /= q.sum(1, keepdims=True); K = t >= 0; hit = (L[:, :C].argmax(1) == t) & E[3]; p = np.where(E[3], q[:, :C].max(1) * (1 - q[:, C]), 0); at = lambda f: float((hit & (p > np.quantile(p[~K], 1 - f)))[K].mean()); w = np.isin(t, two)
        out[n] = [round(float(v), 4) for v in (hit[K].mean(), at(.05), at(.1))] + ([round(float(hit[K & w].mean()), 4), round(float(hit[K & ~w].mean()), 4)] if n != "val" else [])
    return out


def load_sets(a):
    classes, mp = vocabulary(); kinds = np.array(D.table(classes) + [3]); X, ln, y, aux, one, zf, src = [], [], [], [], [], [], []; lse = {}; stores = {}
    for k, sp in enumerate(["train", "fs_train"] + (["swl_train"] if a.swl or a.hands == "table" else []) + (["slma_train"] if a.slma or a.hands == "table" else []) + a.more):
        s = stores[sp] = D.load(a.cache, sp, a.z)
        if (sp == "swl_train" and not a.swl) or (sp == "slma_train" and not a.slma): continue
        ix = {c: i for i, c in enumerate(classes)}; skip = set(json.load(open(a.outside_skip))) if a.outside_skip else set()
        for m in s.meta:
            if sp == "swl_train": t, g = -1, lse.setdefault(m["sign"], len(lse))
            elif sp == "slma_train": t, g = (UNK if m["key"].split("#")[0] not in skip else -2) if m["sign"] == "__outside__" else ix[m["sign"]], -1
            else: t = UNK if sp == "fs_train" else mp[m["sign"]]; t, g = (UNK if t == "unknown_train" else t if isinstance(t, int) else -2), -1
            y.append(t); aux.append(g); one.append(sp == "train" or sp in a.more)
        X.append(s.x); ln.append(s.len); zf.append(D.zfactor(s.meta, "long")); src += [{"train": 0, "fs_train": 1, "swl_train": 2, "slma_train": 3}.get(sp, 4)] * len(s.meta)
    B = D.bank([stores[k] for k in ("swl_train", "slma_train")]) if a.hands == "table" else ([],) * 3
    X, ln, y, aux, one, zf, src = np.concatenate(X), np.concatenate(ln), np.array(y), np.array(aux), np.array(one), np.concatenate(zf), np.array(src); k = (ln > 3) & (y != -2); kind = kinds[np.where(y < 0, C, np.minimum(y, C))]
    return X[k], ln[k], y[k], aux[k], one[k], zf[k], src[k], kind[k], len(lse), B


def main():
    ap = argparse.ArgumentParser(); A = lambda n, d, **k: ap.add_argument(f"--{n}", default=d, type=type(d) if d is not None else str, **k)
    ap.add_argument("--cache", required=True); ap.add_argument("--out", required=True); A("z", "long"); A("hands", "table"); A("cam", 0.); ap.add_argument("--share", type=float, nargs=4, default=list(D.SHARE), help="chance of a second hand: one-handed word, both move, base hand, unsure"); A("swl", 0.); ap.add_argument("--slma", action="store_true"); ap.add_argument("--more", nargs="*", default=[], help="further PopSign stores"); A("outside-share", .5); A("outside-skip", None)
    A("kind", "tcn"); A("dim", 256); A("depth", 2); A("k", 17); A("epochs", 16); A("bs", 128); A("lr", 2e-3); A("wd", .05); A("drop", .2); A("head-drop", .4); A("scale", 0.); A("unk", .3); A("balance", .3); A("smooth", .1); A("ema", .998); A("seed", 0); A("threads", 4); A("keep", 1.)
    ap.add_argument("--drop-feat", nargs="*", default=[]); A("init", None); A("lr-body", 1.); A("kd31", 0.); ap.add_argument("--runs31", nargs="*", default=[]); ap.add_argument("--teacher", nargs="*", default=[]); A("distill", .5); A("temp", 2.); A("eval-every", 4); A("save-dev", "")
    a = ap.parse_args(); torch.set_num_threads(a.threads); torch.manual_seed(a.seed); g = torch.Generator().manual_seed(a.seed); rng = np.random.default_rng(a.seed); os.makedirs(a.out, exist_ok=True); x, ln, y, aux, one, zf, src, kind, n_aux, B = load_sets(a)
    if a.keep < 1: q = rng.random(len(y)) < a.keep; q |= src > 0; x, ln, y, aux, one, zf, src, kind = (v[q] for v in (x, ln, y, aux, one, zf, src, kind))
    cfg = {**vars(a), "n_aux": n_aux, "track": "L", "aux": a.swl, "contract": "clip4-3" if a.z == "long" else "clip4-2"}; json.dump(cfg, open(f"{a.out}/config.json", "w"), indent=1); model = build(cfg)
    if a.init: sd = torch.load(a.init, weights_only=False)["model"]; own = model.state_dict(); use = {k: v for k, v in sd.items() if k in own and own[k].shape == v.shape}; model.load_state_dict(use, strict=False); print("init", len(use), "of", len(own), "tensors", flush=True)
    ema = copy.deepcopy(model); old, teachers = [], []
    for r in a.runs31 if a.kd31 else []:
        from legacy import V31; os.environ["V31_INIT"] = r; old.append(V31({"n_aux": 0}).eval())
    for t in a.teacher: c = json.load(open(f"{t}/config.json")); assert c["track"] == "L", t; m = build(c); m.load_state_dict(torch.load(f"{t}/best.pt", weights_only=False)["model"]); teachers.append((m.eval(), c.get("z", "delivered")))
    _, mp = vocabulary(); dev = {sp: (D.eval_batch(a.cache, sp, z=a.z), dev_truth(a.cache, sp, mp)) for sp in ("val", "aslc_dev4", "aslc_dev5")}
    dec = [p for p in model.parameters() if p.ndim > 1]; nod = [p for p in model.parameters() if p.ndim <= 1]; opt = torch.optim.AdamW([{"params": dec, "weight_decay": a.wd}, {"params": nod, "weight_decay": 0.}], lr=a.lr, fused=True)
    share = np.ones(len(y)); share[(src == 3) & (y == UNK)] = a.outside_share if a.slma else 1.; per = share.sum(); spe = int(per) // a.bs; total = spe * a.epochs; warm = min(spe * 2, total // 10)
    sched = torch.optim.lr_scheduler.LambdaLR(opt, lambda s: min(1, (s + 1) / warm) * (.01 + .99 * .5 * (1 + math.cos(math.pi * min(1, s / total))))); cnt = np.bincount(y[(y >= 0) & (y < UNK)], minlength=C); med = np.median(cnt[cnt > 0]); cw = torch.ones(C + 1); cw[:C] = torch.tensor(np.where(cnt > 0, (med / np.maximum(cnt, 1)) ** a.balance, 1.)).float(); cw[UNK] = a.unk
    print(f"{a.kind} {sum(p.numel() for p in model.parameters()) / 1e6:.2f}M, clips by source {np.bincount(src).tolist()}, unknown {(y == UNK).sum()}, steps/epoch {spe}, base hands {len(B[0])}", flush=True); start = 0; ck = f"{a.out}/ckpt.pt"
    if os.path.exists(ck): c = torch.load(ck, weights_only=False); model.load_state_dict(c["model"]); ema.load_state_dict(c["ema"]); opt.load_state_dict(c["opt"]); sched.load_state_dict(c["sched"]); start = c["ep"] + 1; g.manual_seed(1000 + start); rng = np.random.default_rng(1000 * start + a.seed)
    for ep in range(start, a.epochs):
        t0 = time.time(); model.train(); order = rng.permutation(np.nonzero(rng.random(len(y)) < share)[0]); tl = 0.; big = a.bs * 16; bs = []
        for i in range(0, len(order), big): o = order[i:i + big]; o = o[np.argsort(ln[o] + rng.uniform(0, 6, len(o)))]; bs += [o[j:j + a.bs] for j in range(0, len(o), a.bs) if len(o[j:j + a.bs]) == a.bs]
        for bi in rng.permutation(len(bs)):
            j = bs[bi]; X, V, M = D.augment(torch.from_numpy(x[j, :max(8, int(ln[j].max()))].astype(np.float32)), torch.from_numpy(ln[j]), torch.from_numpy(kind[j]), torch.from_numpy(one[j]), g, B, a.hands, a.cam, share=a.share); yt, gt = torch.from_numpy(y[j]), torch.from_numpy(aux[j]); T = max(8, int(M.sum(1).max())); X, V, M = X[:, :T], V[:, :T], M[:, :T]
            with torch.autocast("cpu", torch.bfloat16): z, h, _ = model(X, V, M)
            z = z.float(); k = yt >= 0; loss = F.cross_entropy(z[k], yt[k], weight=cw, label_smoothing=a.smooth)
            back = torch.from_numpy(zf[j])[:, None, None]; Xd = X
            if (old or teachers) and a.z == "long": Xd = X.clone(); Xd[..., 2] = X[..., 2] / back      # older networks expect z as delivered
            if teachers:
                with torch.no_grad(), torch.autocast("cpu", torch.bfloat16): tp = torch.stack([(m(X if zz == a.z else Xd, V, M)[0].float() / a.temp).softmax(-1) for m, zz in teachers]).mean(0)
                loss = (1 - a.distill) * loss + a.distill * F.kl_div((z[k] / a.temp).log_softmax(-1), tp[k], reduction="batchmean") * a.temp ** 2
            if h is not None and (gt >= 0).any(): loss = loss + a.swl * F.cross_entropy(h.float()[gt >= 0], gt[gt >= 0], label_smoothing=.1) * (gt >= 0).float().mean()  * 2
            if old:
                f = torch.from_numpy(one[j]) & ((V[:, :, 0] * V[:, :, 21]).sum(1) == 0) & k & (yt < UNK)
                if f.sum() > 1:
                    with torch.no_grad(), torch.autocast("cpu", torch.bfloat16): tp = torch.stack([(m(Xd[f], V[f], M[f])[0].float() / a.temp).softmax(-1) for m in old]).mean(0)
                    loss = loss + a.kd31 * f.float().mean() * F.kl_div((z[f] / a.temp).log_softmax(-1), tp, reduction="batchmean") * a.temp ** 2
            opt.zero_grad(); loss.backward(); torch.nn.utils.clip_grad_norm_(model.parameters(), 1.); opt.step(); sched.step(); tl += loss.item(); d = min(a.ema, (sched.last_epoch + 1) / (sched.last_epoch + 10))
            with torch.no_grad():
                torch._foreach_lerp_(list(ema.parameters()), list(model.parameters()), 1 - d)
                for be, bm in zip(ema.buffers(), model.buffers()): be.lerp_(bm, 1 - d) if be.is_floating_point() else be.copy_(bm)
        r = {"ep": ep, "loss": round(tl / len(bs), 3), "sec": round(time.time() - t0)}; last = ep == a.epochs - 1
        if ep % a.eval_every == a.eval_every - 1 or last: r |= dev_scores(ema, dev)
        print(json.dumps(r), flush=True); open(f"{a.out}/log.jsonl", "a").write(json.dumps(r) + "\n"); torch.save({"model": model.state_dict(), "ema": ema.state_dict(), "opt": opt.state_dict(), "sched": sched.state_dict(), "ep": ep}, ck)
        if last: torch.save({"model": ema.state_dict(), "ep": ep}, f"{a.out}/best.pt"); os.remove(ck)
    print("done", flush=True)


if __name__ == "__main__": main()
