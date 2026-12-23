"""Paired evaluation of exported models (the files the browser loads) on cached isolated clips.

  python compare.py --cache CACHE --split val --out OUT.json NAME=MODEL_DIR:POLICY.json[:hand] [NAME=...]     first = reference; hand = signing-hand selection
Top-1/3/5, macro F1 and recall, per-class precision/recall, calibration, accepts/rejects, risk-coverage and signer-clustered
paired bootstrap intervals (B = 5000) of the differences. Sealed splits need --freeze FILE, are recorded there and run once."""
import argparse, collections, hashlib, json, os, sys, time
import numpy as np, onnxruntime as ort
HERE = os.path.dirname(os.path.abspath(__file__)); sys.path[:0] = [f"{HERE}/../pipeline", f"{HERE}/../train"]
import base64, labels  # noqa: E402,E401
from hands import solo  # noqa: E402
from v3model import prepare_clip  # noqa: E402
SEALED = {"test", "aslc_h3", "ne_test"}


def outputs(d, X):
    so = ort.SessionOptions(); so.intra_op_num_threads = 2; s = ort.InferenceSession(f"{d}/model.onnx", so, providers=["CPUExecutionProvider"]); L, E = [], []
    for i in range(0, len(X), 32):
        l, e = s.run(None, {k: np.stack([x[j] for x in X[i:i + 32]]) for j, k in enumerate(("x", "valid", "fmask"))}); L.append(l); E.append(e)
    return np.concatenate(L), np.concatenate(E)


def ece(c, h, n=15):
    b = np.minimum((c * n).astype(int), n - 1); return float(sum(abs(c[b == k].mean() - h[b == k].mean()) * (b == k).mean() for k in range(n) if (b == k).any()))


def main():
    ap = argparse.ArgumentParser(); ap.add_argument("models", nargs="+"); ap.add_argument("--freeze")
    for k in ("cache", "split", "out"): ap.add_argument(f"--{k}", required=True)
    a = ap.parse_args()
    if a.split in SEALED:
        fr = json.load(open(a.freeze)) if a.freeze else sys.exit("sealed split: pass --freeze"); assert a.split not in fr.get("opened", {}), "already opened"
        for m in a.models:
            d = m.split("=")[1].split(":")[0]; assert hashlib.sha256(open(f"{d}/model.onnx", "rb").read()).hexdigest() in json.dumps(fr["models"]), f"{m} is not frozen"
        fr.setdefault("opened", {})[a.split] = time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime()); json.dump(fr, open(a.freeze, "w"), indent=1)
    z = np.load(f"{a.cache}/{a.split}.npz"); meta = json.load(open(f"{a.cache}/{a.split}.json")); o, p = z["offsets"], z["pts"]
    classes, mp = labels.build(json.load(open(f"{HERE}/../vocabulary/popsign_signs.json")), labels.load_policy()); C = len(classes)
    y = np.array([mp[m["sign"]] if isinstance(mp.get(m["sign"]), int) else -1 for m in meta]); K = y >= 0; sg = np.array([m["signer"] for m in meta])
    def clips(hand):
        X, ok = [], []
        for i in range(len(meta)):
            c = p[o[i]:o[i + 1]].astype(np.float32); c[:, 55:] = np.nan; q = prepare_clip(solo(c) if hand else c); ok.append(q is not None); X += [q] if q is not None else []
        return X, np.array(ok)
    inputs = {h: clips(h) for h in {m.endswith(":hand") for m in a.models}}; hands = np.array([np.isfinite(p[o[i]:o[i + 1], :42, 0]).any(1).sum() for i in range(len(meta))]); rep, raw = {}, {}
    for spec in a.models:
        name, rest = spec.split("=", 1); d, pol = rest.split(":")[:2]; X, ok = inputs[spec.endswith(":hand")]; pol = json.load(open(pol)); mt = json.load(open(f"{d}/meta.json")); assert mt["classes"] == classes
        P = np.frombuffer(base64.b64decode(mt["prototypes_b64"]), np.float32).reshape(C, -1); l, e = outputs(d, X); N = len(meta)
        q = np.exp((l - l.max(1, keepdims=True)) / pol["temperature"]); q /= q.sum(1, keepdims=True); Q = np.zeros((N, C + 1)); Q[ok] = q; b = np.where(ok, Q[:, :C].argmax(1), -1)
        cos = np.zeros(N); cos[ok] = (e * P[b[ok]]).sum(1); conf = Q[:, :C].max(1); rank = np.where(K, (Q[:, :C] > Q[np.arange(N), np.maximum(y, 0)][:, None]).sum(1), 999); rank[~ok] = 999
        acc = ok & (Q[:, C] < pol["max_unknown"]) & (conf >= pol["min_top1"]) & (cos >= pol["min_proto"]) & (hands >= pol["min_hand_frames"]); hit = b == y
        R = {"n": int(K.sum()), "signers": len(set(sg[K])), "unknown_clips": int((~K).sum()), "top1": hit[K].mean(), "top3": (rank[K] < 3).mean(), "top5": (rank[K] < 5).mean(), "ece": ece(conf[K], hit[K]),
             "correct_accept": (acc & hit)[K].mean(), "wrong_accept": (acc & ~hit)[K].mean(), "rejected": (~acc)[K].mean(), "precision": (acc & hit)[K].sum() / max(1, acc[K].sum()), "unknown_accept": acc[~K].mean() if (~K).any() else None}
        per = []
        for c in np.unique(y[K]):
            tp = (K & (y == c) & (b == c)).sum(); n = (y == c).sum(); m = (K & (b == c)).sum(); per.append({"class": classes[c], "n": int(n), "recall": tp / n, "precision": tp / m if m else None, "f1": 2 * tp / (n + m)})
        R["macro_recall"] = np.mean([r["recall"] for r in per]); R["macro_f1"] = np.mean([r["f1"] for r in per]); s = np.where(K, conf * (1 - Q[:, C]), 0)[K]; order = np.argsort(-s); err = np.cumsum(~hit[K][order]) / np.arange(1, K.sum() + 1)
        R["aurc"] = err.mean(); R["risk_coverage"] = {f"{int(100 * c)}%": float(err[int(c * len(err)) - 1]) for c in (.2, .3, .4, .5, .6, .7, .8, .9, 1)}
        R["per_signer_top1"] = {str(k)[-6:]: float(hit[K & (sg == k)].mean()) for k in sorted(set(sg[K]))}; R["confusions"] = [[classes[t], classes[g], n] for (t, g), n in collections.Counter((y[i], b[i]) for i in np.nonzero(K & ok & ~hit)[0]).most_common(20)]
        R["per_class"] = per; rep[name] = {k: float(v) if isinstance(v, np.floating) else v for k, v in R.items()}; raw[name] = {"top1": (hit, K), "correct_accept": (acc & hit, K), "wrong_accept": (acc & ~hit, K), "unknown_accept": (acc, ~K)}
    ref = next(iter(raw)); rng = np.random.default_rng(2)
    for name in list(raw)[1:]:
        diff = {}
        for k, (v, m) in raw[name].items():
            if not m.any(): continue
            dv = v.astype(float) - raw[ref][k][0]; S = sorted(set(sg[m])); t = np.array([[dv[m & (sg == s)].sum(), (m & (sg == s)).sum()] for s in S]); w = rng.integers(0, len(S), (5000, len(S))); bs = t[w].sum(1); bs = bs[:, 0] / bs[:, 1]
            diff[k] = {"difference": float(dv[m].mean()), "ci95": [float(x) for x in np.quantile(bs, [.025, .975])], "gained": int((dv[m] > 0).sum()), "lost": int((dv[m] < 0).sum())}
        rep[name]["vs_" + ref] = diff
    json.dump(rep, open(a.out, "w"), indent=1, default=float)
    for n, r in rep.items():
        print(n, {k: round(r[k], 4) for k in ("top1", "top3", "top5", "macro_f1", "ece", "correct_accept", "wrong_accept", "precision", "unknown_accept", "aurc") if r[k] is not None})
        for k, d in r.get("vs_" + ref, {}).items(): print("   ", k, f"{100 * d['difference']:+.2f} [{100 * d['ci95'][0]:+.2f}, {100 * d['ci95'][1]:+.2f}] gained {d['gained']} lost {d['lost']}")


if __name__ == "__main__": main()
