"""Score V3.1, Sprint 2 and V4 on the same clips, at clip level.

  python evaluate4.py --cache C --split S --out O.json NAME=v31:prod NAME=v31:s2 NAME=run:RUN_DIR[+RUN_DIR][:POLICY] NAME=onnx:MODEL_DIR ...
The first system is the reference for paired, signer-clustered bootstrap differences. Splits ending in _h4 need --freeze and open once.
Without a policy file a V4 run is reported at the threshold where it accepts as many unknown signs as the reference does (development only).
"""
import argparse, base64, collections, hashlib, json, os, sys, time
import numpy as np
HERE = os.path.dirname(os.path.abspath(__file__)); sys.path[:0] = [HERE]
from data import C, UNK, eval_batch, vocabulary  # noqa: E402
from harmonise import v31  # noqa: E402
from knownmap import D, known_map  # noqa: E402
soft = lambda L, T=1.: (lambda q: q / q.sum(1, keepdims=True))(np.exp((L - L.max(1, keepdims=True)) / T))


def truth(split, meta):
    """class index, or -1 for every clip whose sign is outside the vocabulary"""
    _, mp = vocabulary()
    if split.startswith("wlasl"): lab = {r["file"][:-4]: r["label"] for r in json.load(open(f"{D}/v4/plans/H4-wlasl.json"))}; ix = {c: i for i, c in enumerate(vocabulary()[0])}; return np.array([ix.get(lab.get(m["key"].split("/")[-1]), -1) for m in meta])
    if split.startswith("aslc"): return np.array([known_map().get(m.get("aslc_gloss"), -1) if m.get("role") == "known" else -1 for m in meta])
    return np.array([mp[m["sign"]] if isinstance(mp.get(m["sign"]), int) else -1 for m in meta])


def accept(L, E, P, pol, hands):
    """Decision rule shared with the browser (engine-v3/web/decision.mjs)."""
    q = soft(L, pol["temperature"]); b = q[:, :C].argmax(1); p = q[:, :C].max(1); cos = (E * P[b]).sum(1) if P is not None else np.ones(len(b)); mar = p - np.sort(q[:, :C], 1)[:, -2]
    return (q[:, C] < pol["max_unknown"]) & (p >= pol["min_top1"]) & (mar >= (pol.get("min_margin") or 0)) & (cos >= pol["min_proto"]) & (hands >= pol["min_hand_frames"]), b, p, q


def system(spec, cache, split):
    kind, rest = spec.split(":", 1)
    if kind == "v31":
        d = f"{HERE}/../../public/models/asl-v31"; mt = json.load(open(f"{d}/meta.json")); P = np.frombuffer(base64.b64decode(mt["prototypes_b64"]), np.float32).reshape(C, -1); L, Z, ok = v31(cache, split, mode=rest, int8=rest == "s2")
        L[~ok] = -30; Z[~ok] = 0; return L, Z, ok, P, json.load(open(f"{d}/policy-strict.json"))
    E = eval_batch(cache, split)
    if kind == "onnx":
        import onnxruntime as ort; so = ort.SessionOptions(); so.intra_op_num_threads = 4; d = rest; s = ort.InferenceSession(f"{d}/model.onnx", so, providers=["CPUExecutionProvider"]); X, V, M, ok = E; mt = json.load(open(f"{d}/meta.json"))
        asp = np.array([m["width"] / max(m["width"], m["height"]) for m in json.load(open(f"{cache}/{split}.json"))][:len(X)], np.float32); more = (lambda j: {"aspect": asp[j]}) if mt["input"]["contract"] == "clip4-3" else (lambda j: {})
        L = np.full((len(ok), C + 1), -30., np.float32); idx = np.nonzero(ok)[0]; Z = None
        for i in range(0, len(idx), 32):
            j = idx[i:i + 32]; l, e = s.run(None, {"x": X[j], "valid": V[j], "fmask": M[j], **more(j)}); L[j] = l; Z = np.zeros((len(ok), e.shape[1]), np.float32) if Z is None else Z; Z[j] = e
        return L, Z, ok, np.frombuffer(base64.b64decode(mt["prototypes_b64"]), np.float32).reshape(C, -1), json.load(open(f"{d}/policy.json"))
    import torch; from train4 import build, predict; Ls, Zs = [], []
    for r in rest.split("+"):
        m = build(json.load(open(f"{r}/config.json"))); m.load_state_dict(torch.load(f"{r}/best.pt", weights_only=False)["model"]); l, z = predict(m, E); Ls.append(np.log(soft(l) + 1e-9)); Zs.append(z / np.sqrt(len(rest.split("+"))))
    return np.mean(Ls, 0), np.concatenate(Zs, 1), E[3], None, None


def boot(dv, sg, m, rng, B=4000):
    S = sorted(set(sg[m])); t = np.array([[dv[m & (sg == s)].sum(), (m & (sg == s)).sum()] for s in S], float); w = rng.integers(0, len(S), (B, len(S))); b = t[w].sum(1); b = b[:, 0] / b[:, 1]; return [round(100 * float(x), 2) for x in (dv[m].mean(), *np.quantile(b, [.025, .975]))]


def main():
    ap = argparse.ArgumentParser(); ap.add_argument("systems", nargs="+"); ap.add_argument("--freeze"); ap.add_argument("--two-handed", default=f"{D}/v4/two_handed.json")
    for k in ("cache", "split", "out"): ap.add_argument(f"--{k}", required=True)
    a = ap.parse_args()
    if "_h4" in a.split or "_h5" in a.split:
        fr = json.load(open(a.freeze)) if a.freeze else sys.exit("holdout: pass --freeze"); assert f"clips-{a.split}" not in fr["opened"], "already opened"; fr["opened"][f"clips-{a.split}"] = time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime()); json.dump(fr, open(a.freeze, "w"), indent=1)
        for s in a.systems:
            if "onnx:" in s: h = hashlib.sha256(open(s.split("onnx:")[1] + "/model.onnx", "rb").read()).hexdigest(); assert h in json.dumps(fr), f"{s} is not frozen"
    meta = json.load(open(f"{a.cache}/{a.split}.json")); y = truth(a.split, meta); K = y >= 0; sg = np.array([m["signer"] for m in meta]); hands = np.array([m["hand_frames"] for m in meta]); classes = vocabulary()[0]; rep, raw, ref = {}, {}, None
    two = np.isin(y, json.load(open(a.two_handed))["classes"]) if os.path.exists(a.two_handed) and split_has(a.split) else None
    for s in a.systems:
        name, spec = s.split("=", 1); L, Z, ok, P, pol = system(spec, a.cache, a.split)
        if pol: acc, b, p, q = accept(L, Z, P, pol, hands)
        else: q = soft(L); b = q[:, :C].argmax(1); p = np.where(ok, q[:, :C].max(1), 0); n = int(raw[ref]["acc"][~K].sum()); acc = p > np.sort(p[~K])[::-1][min(n, (~K).sum() - 1)]
        acc &= ok; hit = (b == y) & ok; rank = np.where(K, (q[:, :C] > q[np.arange(len(y)), np.maximum(y, 0)][:, None]).sum(1), 999); per = np.array([hit[y == c].mean() for c in np.unique(y[K])])
        R = {"known": int(K.sum()), "unknown": int((~K).sum()), "signers": len(set(sg[K])), "top1": hit[K].mean(), "top5": ((rank < 5) & ok)[K].mean(), "macro_recall": per.mean(), "macro_f1": float(np.mean([2 * (hit & (y == c)).sum() / max(1, (K & (y == c)).sum() + (K & ok & (b == c)).sum()) for c in np.unique(y[K])])), "correct": (acc & hit)[K].mean(), "wrong": (acc & ~hit)[K].mean(), "precision": (acc & hit)[K].sum() / max(1, acc[K].sum()), "unknown_accepted": acc[~K].mean() if (~K).any() else None, "unknown_accepted_n": int(acc[~K].sum())}
        # threshold-free: correct suggestions at a fixed share of accepted unknown signs
        if (~K).sum() > 20: sc = np.where(ok, p * (1 - q[:, C]), 0); R["correct_at_far"] = {f: float((hit & (sc > np.quantile(sc[~K], 1 - float(f))))[K].mean()) for f in ("0.02", "0.05", "0.1")}
        if two is not None: R["two_handed"] = {"n": int((K & two).sum()), "top1": hit[K & two].mean(), "correct": (acc & hit)[K & two].mean(), "wrong": (acc & ~hit)[K & two].mean()}; R["one_handed"] = {"n": int((K & ~two).sum()), "top1": hit[K & ~two].mean(), "correct": (acc & hit)[K & ~two].mean(), "wrong": (acc & ~hit)[K & ~two].mean()}
        R["per_signer"] = {str(s): [round(float(hit[K & (sg == s)].mean()), 3), round(float((acc & hit)[K & (sg == s)].mean()), 3)] for s in sorted(set(sg[K]))}
        R["per_class"] = {classes[c]: [int((y == c).sum()), round(float(hit[y == c].mean()), 3), round(float((acc & hit)[y == c].mean()), 3)] for c in np.unique(y[K])}; R["confusions"] = [[classes[t], classes[g], n] for (t, g), n in collections.Counter((y[i], b[i]) for i in np.nonzero(K & ok & ~hit)[0]).most_common(15)]
        raw[name] = {"hit": hit, "acc": acc}; ref = ref or name
        if name != ref:
            rng = np.random.default_rng(4); r0 = raw[ref]; f = lambda x, z: x.astype(float) - z; dif = {"top1": boot(f(hit, r0["hit"]), sg, K, rng), "correct": boot(f(acc & hit, r0["acc"] & r0["hit"]), sg, K, rng), "wrong": boot(f(acc & ~hit, r0["acc"] & ~r0["hit"]), sg, K, rng)}
            if (~K).any(): dif["unknown_accepted"] = boot(f(acc, r0["acc"]), sg, ~K, rng)
            if two is not None: dif["two_handed_top1"] = boot(f(hit, r0["hit"]), sg, K & two, rng)
            R["vs_" + ref] = dif
        rep[name] = R; g = lambda v: round(float(v), 4) if v is not None else None
        print(name, {k: g(R[k]) for k in ("top1", "top5", "correct", "wrong", "precision", "unknown_accepted")}, "two/one top1", *([g(R["two_handed"]["top1"]), g(R["one_handed"]["top1"])] if two is not None else []), {k: round(v, 3) for k, v in R.get("correct_at_far", {}).items()}, R.get("vs_" + ref, ""), flush=True)
    json.dump(rep, open(a.out, "w"), indent=1, default=float)


def split_has(s): return s.startswith(("aslc", "wlasl"))


if __name__ == "__main__": main()
