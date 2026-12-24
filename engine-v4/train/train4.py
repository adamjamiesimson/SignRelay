"""Train one V4 candidate (CPU, bfloat16, resumable). Selection reads development signers only.

  python train4.py --cache C --harmony H.json --out RUN --track R|L [--kind conf|tcn|ms|gcn|v31] [--epochs N] ...
"""
import argparse, copy, json, math, os, sys, time
import numpy as np, torch, torch.nn.functional as F
HERE = os.path.dirname(os.path.abspath(__file__)); sys.path[:0] = [HERE]
from data import C, UNK, Store, augment, eval_batch, vocabulary  # noqa: E402
from model import V4  # noqa: E402


def build(cfg):
    if cfg["kind"] == "v31":
        from legacy import V31; return V31(cfg)
    return V4(C + 1, cfg["n_aux"], cfg["kind"], cfg["dim"], cfg["depth"], cfg["k"], cfg["drop"], cfg["head_drop"], cfg["scale"], cfg["drop_feat"])


def load_sets(a):
    """-> list of (x, len, one_handed, class target or -1, gloss target or -1, clip weight)"""
    classes, mp = vocabulary(); st, y, g, w, one = [], [], [], [], []; H = json.load(open(a.harmony)) if a.track == "R" else {}; gl = {k: i for i, k in enumerate(sorted(H))}
    for sp in (["train", "fs_train"] + (["aslc_train"] if a.track == "R" else [])):
        if not os.path.exists(f"{a.cache}/{sp}.npz"): continue
        s = Store(a.cache, sp); st.append(s)
        for m in s.meta:
            if sp == "aslc_train":
                h = H.get(m["aslc_gloss"]); t = -1 if h is None or h["use"] == "aux" else (h["class"] if h["use"] == "class" else UNK); y.append(t); g.append(gl.get(m["aslc_gloss"], -1)); one.append(False)
            else:
                t = UNK if sp == "fs_train" else mp[m["sign"]]; t = UNK if t == "unknown_train" else t; y.append(t if isinstance(t, int) else -2); g.append(-1); one.append(sp == "train")
    x = np.concatenate([s.x for s in st]); ln = np.concatenate([s.len for s in st]); y, g, one = np.array(y), np.array(g), np.array(one); k = (ln > 3) & (y != -2)
    return x[k], ln[k], y[k], g[k], one[k], len(gl), np.concatenate([[i] * len(s.meta) for i, s in enumerate(st)])[k]


@torch.no_grad()
def predict(model, E, bs=256):
    X, V, M, ok = E; model.eval(); L = np.full((len(ok), C + 1), -30., np.float32); Z = np.zeros((len(ok), 1), np.float32); idx = np.nonzero(ok)[0]; out = []
    for i in range(0, len(idx), bs):
        j = idx[i:i + bs]; T = 48
        with torch.autocast("cpu", torch.bfloat16): l, _, e = model(*(torch.from_numpy(q[j]) for q in (X, V, M)))
        L[j] = l.float().numpy(); out.append(F.normalize(e.float(), dim=-1).numpy())
    Z = np.zeros((len(ok), out[0].shape[1]), np.float32); Z[idx] = np.concatenate(out); return L, Z


def score(L, y, ok, far=.1):
    """top-1 and the share of known clips answered correctly when `far` of the unknown clips would be accepted."""
    q = np.exp(L - L.max(1, keepdims=True)); q /= q.sum(1, keepdims=True); K = y >= 0; b = L[:, :C].argmax(1); p = np.where(ok, q[:, :C].max(1), 0); hit = (b == y) & ok; th = np.quantile(p[~K], 1 - far) if (~K).any() else 0.
    return hit[K].mean(), (hit & (p > th))[K].mean(), p, b


def main():
    ap = argparse.ArgumentParser()
    for k in ("cache", "harmony", "out"): ap.add_argument(f"--{k}", required=True)
    ap.add_argument("--track", default="R"); ap.add_argument("--kind", default="conf"); ap.add_argument("--dim", type=int, default=192); ap.add_argument("--depth", type=int, default=2); ap.add_argument("--k", type=int, default=17)
    ap.add_argument("--epochs", type=int, default=20); ap.add_argument("--bs", type=int, default=128); ap.add_argument("--lr", type=float, default=2e-3); ap.add_argument("--wd", type=float, default=.05); ap.add_argument("--drop", type=float, default=.2); ap.add_argument("--head-drop", type=float, default=.4)
    ap.add_argument("--scale", type=float, default=0.); ap.add_argument("--aux", type=float, default=.5); ap.add_argument("--unk", type=float, default=.3); ap.add_argument("--unk-share", type=float, default=1., help="fraction of unknown-sign clips visited per epoch"); ap.add_argument("--balance", type=float, default=.3)
    ap.add_argument("--second", type=float, default=.35); ap.add_argument("--con", type=float, default=0.); ap.add_argument("--straddle", type=float, default=.0); ap.add_argument("--drop-feat", nargs="*", default=[]); ap.add_argument("--init"); ap.add_argument("--teacher", nargs="*", default=[]); ap.add_argument("--distill", type=float, default=.5); ap.add_argument("--temp", type=float, default=2.); ap.add_argument("--kd31", type=float, default=0., help="weight of a term towards V3.1 on one-handed PopSign clips only, against forgetting"); ap.add_argument("--runs31", nargs="*", default=[])
    ap.add_argument("--ema", type=float, default=.998); ap.add_argument("--seed", type=int, default=0); ap.add_argument("--threads", type=int, default=4); ap.add_argument("--limit", type=int, default=0); ap.add_argument("--eval-every", type=int, default=2)
    a = ap.parse_args(); torch.set_num_threads(a.threads); torch.manual_seed(a.seed); g = torch.Generator().manual_seed(a.seed); rng = np.random.default_rng(a.seed); os.makedirs(a.out, exist_ok=True)
    x, ln, y, gl, one, n_aux, src = load_sets(a)
    if a.limit: q = rng.permutation(len(y))[:a.limit]; x, ln, y, gl, one, src = x[q], ln[q], y[q], gl[q], one[q], src[q]
    cfg = {**vars(a), "n_aux": n_aux}; json.dump(cfg, open(f"{a.out}/config.json", "w"), indent=1); model = build(cfg)
    if a.init: print("init", model.load_state_dict({k: v for k, v in torch.load(f"{a.init}/best.pt", weights_only=False)["model"].items() if k in model.state_dict() and model.state_dict()[k].shape == v.shape}, strict=False), flush=True)
    ema = copy.deepcopy(model); teachers = []
    for t in a.teacher: m = build(json.load(open(f"{t}/config.json"))); m.load_state_dict(torch.load(f"{t}/best.pt", weights_only=False)["model"]); teachers.append(m.eval())
    old = []
    for r in a.runs31 if a.kd31 else []:
        from legacy import V31; os.environ["V31_INIT"] = r; old.append(V31({"n_aux": 0}).eval())
    classes, mp = vocabulary(); dev = {}; from knownmap import known_map  # noqa
    for sp in ("val", "aslc_dev4"):
        if not os.path.exists(f"{a.cache}/{sp}.npz"): continue
        m = json.load(open(f"{a.cache}/{sp}.json")); t = np.array([mp[r["sign"]] if sp == "val" and isinstance(mp[r["sign"]], int) else known_map().get(r.get("aslc_gloss"), -1) if sp != "val" and r.get("role") == "known" else -1 for r in m]); dev[sp] = (eval_batch(a.cache, sp), t)
    dec = [p for p in model.parameters() if p.ndim > 1]; nod = [p for p in model.parameters() if p.ndim <= 1]; opt = torch.optim.AdamW([{"params": dec, "weight_decay": a.wd}, {"params": nod, "weight_decay": 0.}], lr=a.lr, fused=True)
    is_u = y == UNK; per_ep = int((~is_u).sum() + is_u.sum() * a.unk_share); spe = per_ep // a.bs; total = spe * a.epochs; warm = min(spe * 2, total // 10)
    sched = torch.optim.lr_scheduler.LambdaLR(opt, lambda s: min(1, (s + 1) / warm) * (.01 + .99 * .5 * (1 + math.cos(math.pi * min(1, s / total))))); cw = torch.ones(C + 1); cnt = np.bincount(y[(y >= 0) & (y < UNK)], minlength=C); med = np.median(cnt[cnt > 0]); cw[:C] = torch.tensor(np.where(cnt > 0, (med / np.maximum(cnt, 1)) ** a.balance, 1.)).float(); cw[UNK] = a.unk
    print(f"{a.kind} {sum(p.numel() for p in model.parameters()) / 1e6:.2f}M params, {len(y)} clips by source {np.bincount(src).tolist()}, unknown {int(is_u.sum())}, aux-only {int((y == -1).sum())}, glosses {n_aux}, steps/epoch {spe}", flush=True)
    start, best = 0, -1.; ck = f"{a.out}/ckpt.pt"
    if os.path.exists(ck):
        c = torch.load(ck, weights_only=False); model.load_state_dict(c["model"]); ema.load_state_dict(c["ema"]); opt.load_state_dict(c["opt"]); sched.load_state_dict(c["sched"]); start, best = c["ep"] + 1, c["best"]; g.manual_seed(1000 + start); rng = np.random.default_rng(1000 * start + a.seed)
    for ep in range(start, a.epochs):
        t0 = time.time(); model.train(); order = np.concatenate([np.nonzero(~is_u)[0], rng.permutation(np.nonzero(is_u)[0])[:int(is_u.sum() * a.unk_share)]]); order = rng.permutation(order); tl = 0.
        big = a.bs * 16; B = []  # clips of similar length share a batch, so batches can be cut short
        for i in range(0, len(order), big): o = order[i:i + big]; o = o[np.argsort(ln[o] + rng.uniform(0, 6, len(o)))]; B += [o[j:j + a.bs] for j in range(0, len(o), a.bs) if len(o[j:j + a.bs]) == a.bs]
        for bi in rng.permutation(len(B)):
            j = B[bi]; X, V, M = augment(torch.from_numpy(x[j, :max(8, int(ln[j].max()))].astype(np.float32)), torch.from_numpy(ln[j]), torch.from_numpy(one[j]), g, a.second); yt = torch.from_numpy(y[j]); gt = torch.from_numpy(gl[j])
            if a.straddle:  # cut-off signs: under a third of a sign, taught as UNKNOWN
                s = torch.rand(len(j), generator=g) < a.straddle; keep = (M.sum(1) * (.12 + .2 * torch.rand(len(j), generator=g))).clamp(min=3); left = torch.rand(len(j), generator=g) < .5; tt = torch.arange(48)[None]; q = torch.where(left[:, None], tt < keep[:, None], (tt >= (M.sum(1) - keep)[:, None]) & (M > 0)); q = torch.where(s[:, None], q, M > 0)
                sh = torch.where(s & ~left, (M.sum(1) - keep).ceil().long(), torch.zeros(len(j), dtype=torch.long)); ii = (tt + sh[:, None]).clamp(max=47); X = torch.gather(X * q[..., None, None], 1, ii[..., None, None].expand_as(X)); V = torch.gather(V * q[..., None], 1, ii[..., None].expand_as(V)); M = torch.gather(M * q, 1, ii); yt = torch.where(s, torch.full_like(yt, UNK), yt); gt = torch.where(s, torch.full_like(gt, -1), gt)
            T = max(8, int(M.sum(1).max())); X, V, M = X[:, :T], V[:, :T], M[:, :T]
            with torch.autocast("cpu", torch.bfloat16): z, h, e = model(X, V, M)
            z = z.float(); k = yt >= 0; loss = F.cross_entropy(z[k], yt[k], weight=cw, label_smoothing=.1)
            if a.aux and h is not None and (gt >= 0).any(): loss = loss + a.aux * F.cross_entropy(h.float()[gt >= 0], gt[gt >= 0], label_smoothing=.1)
            if a.con:  # supervised contrastive term over class or gloss identity, for a metric embedding space
                n = F.normalize(e.float(), dim=-1); ident = torch.where((yt >= 0) & (yt < UNK), yt, torch.where(gt >= 0, 1000 + gt, -1 - torch.arange(len(yt)))); same = (ident[:, None] == ident[None]) & ~torch.eye(len(yt), dtype=torch.bool); lg = n @ n.T / .1 - torch.eye(len(yt)) * 1e4; lp = lg - lg.logsumexp(1, keepdim=True); hp = same.any(1)
                if hp.any(): loss = loss + a.con * -((lp * same).sum(1)[hp] / same.sum(1)[hp]).mean()
            if teachers:
                with torch.no_grad(), torch.autocast("cpu", torch.bfloat16): outs = [t(X, V, M) for t in teachers]
                tp = torch.stack([(o[0].float() / a.temp).softmax(-1) for o in outs]).mean(0); kd = F.kl_div((z / a.temp).log_softmax(-1), tp, reduction="batchmean") * a.temp ** 2
                if h is not None: tq = torch.stack([(o[1].float() / a.temp).softmax(-1) for o in outs]).mean(0); kd = kd + a.aux * F.kl_div((h.float() / a.temp).log_softmax(-1), tq, reduction="batchmean") * a.temp ** 2
                loss = (1 - a.distill) * loss + a.distill * kd
            if old:
                f = torch.from_numpy(one[j]) & ((V[:, :, 0] * V[:, :, 21]).sum(1) == 0) & (yt >= 0) & (yt < UNK)
                if f.sum() > 1:
                    with torch.no_grad(), torch.autocast("cpu", torch.bfloat16): tp = torch.stack([(o(X[f], V[f], M[f])[0].float() / a.temp).softmax(-1) for o in old]).mean(0)
                    loss = loss + a.kd31 * f.float().mean() * F.kl_div((z[f] / a.temp).log_softmax(-1), tp, reduction="batchmean") * a.temp ** 2
            opt.zero_grad(); loss.backward(); torch.nn.utils.clip_grad_norm_(model.parameters(), 1.); opt.step(); sched.step(); tl += loss.item(); d = min(a.ema, (sched.last_epoch + 1) / (sched.last_epoch + 10))
            with torch.no_grad():
                torch._foreach_lerp_(list(ema.parameters()), list(model.parameters()), 1 - d)
                for be, bm in zip(ema.buffers(), model.buffers()): be.lerp_(bm, 1 - d) if be.is_floating_point() else be.copy_(bm)
        r = {"ep": ep, "loss": round(tl / len(B), 3), "sec": round(time.time() - t0)}
        if ep % a.eval_every == a.eval_every - 1 or ep == a.epochs - 1:
            s = []
            for n, (E, t) in dev.items(): L, _ = predict(ema, E); t1, tf, *_ = score(L, t, E[3]); r[n] = [round(float(t1), 4), round(float(tf), 4)]; s += [t1, tf]
            r["score"] = round(float(np.mean(s)), 4)
            if r["score"] > best: best = r["score"]; torch.save({"model": ema.state_dict(), "ep": ep, "score": best}, f"{a.out}/best.pt")
        print(json.dumps(r), flush=True); open(f"{a.out}/log.jsonl", "a").write(json.dumps(r) + "\n"); torch.save({"model": model.state_dict(), "ema": ema.state_dict(), "opt": opt.state_dict(), "sched": sched.state_dict(), "ep": ep, "best": best}, ck)
    print("done", best, flush=True)


if __name__ == "__main__": main()
