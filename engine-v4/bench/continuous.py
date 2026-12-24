"""Diagnosis: why isolated-sign models fail on real continuous signing (2M-Flores-ASL, CC BY-SA, evaluation only, experimental).

  python continuous.py CACHE SPLIT PLAN.json NAME=MODEL_DIR ... --out O.json
No sign times exist for these videos, only a loose gloss line. So this measures *detection per video*, which needs no times: slide windows of
0.8, 1.3 and 2.1 s over the video, take each word's best window score, and ask whether words in the gloss score higher than words that are not.
Chance is measured by giving every video another video's gloss. Nothing here says when a sign was made or how many errors a transcript has.
"""
import argparse, collections, json, os, re, sys
import numpy as np
HERE = os.path.dirname(os.path.abspath(__file__)); sys.path[:0] = [HERE, f"{HERE}/../train"]
from clip4 import assign, prepare  # noqa: E402
SYN = {"DAD": ["FATHER"], "MOM": ["MOTHER"], "HELLO": ["HI"], "THANKYOU": ["THANK"], "COUCH": ["SOFA"], "CHILDREN": ["CHILD", "KIDS"], "CHILD": ["CHILDREN"], "PERSON": ["PEOPLE"], "PEOPLE": ["PERSON"], "NOT": ["DONT"], "FINISH": ["ALREADY"], "BICYCLE": ["BIKE"]}
stem = lambda w: re.sub(r"(ING|ED|ES|S)$", "", w) if len(w) > 4 else w
WIN, STEP = (12, 20, 32), 4

if __name__ == "__main__":
    ap = argparse.ArgumentParser(); [ap.add_argument(k) for k in ("cache", "split", "plan")]; ap.add_argument("models", nargs="+"); ap.add_argument("--out", required=True); ap.add_argument("--threads", type=int, default=4); a = ap.parse_args(); import onnxruntime as ort
    z = np.load(f"{a.cache}/{a.split}.npz"); o, raw = z["offsets"], z["raw"]; meta = json.load(open(f"{a.cache}/{a.split}.json")); plan = {r["file"][:-4]: r["gloss"] for r in json.load(open(a.plan))}; W, X, runs, rest = [], [], [], 0
    for i, m in enumerate(meta):
        c = raw[o[i]:o[i + 1]].astype(np.float32); h = np.isfinite(c[:, [0, 21], 0]).any(1); rest += int((~h).sum()); e = np.flatnonzero(np.diff(np.concatenate([[0], h.astype(int), [0]]))); runs += list((e[1::2] - e[::2]) / 15)
        for w in WIN:
            for s in range(0, max(1, len(c) - w + 1), STEP):
                if h[s:s + w].mean() < .7: continue
                q = prepare(assign(c[s:s + w])); W.append((i, s, w)); X.append(q)
    W = np.array(W); cl = json.load(open(f"{HERE}/../models/v4.0-l1/meta.json"))["classes"]; key = [re.sub("[^A-Z]", "", k) for k in cl]; G = []
    for m in meta: G.append({stem(re.sub("[^A-Z]", "", w)) for w in re.split(r"[\s+/]+", plan[m["key"].split("/")[-1]].upper()) if not w.startswith("#")})
    Y = np.array([[any(stem(q) in g for q in [k, *SYN.get(k, [])]) for k in key] for g in G]); ntok = sum(len([w for w in re.split(r"\s+", plan[m["key"].split("/")[-1]]) if w]) for m in meta); minutes = sum(m["duration"] for m in meta) / 60
    out = {"videos": len(meta), "minutes": round(minutes, 1), "gloss tokens": ntok, "gloss tokens per second": round(ntok / minutes / 60, 2), "video-word pairs in the vocabulary": int(Y.sum()), "share of distinct gloss words in the vocabulary": round(float(Y.sum() / sum(map(len, G))), 3), "seconds the hands stay in view, median and 90th percentile": [round(float(np.quantile(runs, q)), 1) for q in (.5, .9)], "share of frames without a hand": round(rest / len(raw), 3), "windows": len(W), "models": {}}; print(out, flush=True)
    for n, d in (m.split("=", 1) for m in a.models):
        so = ort.SessionOptions(); so.intra_op_num_threads = a.threads; s = ort.InferenceSession(f"{d}/model.onnx", so); L = np.concatenate([s.run(["logits"], {k: np.stack([x[j] for x in X[i:i + 64]]) for j, k in enumerate(("x", "valid", "fmask"))})[0] for i in range(0, len(X), 64)]); p = np.exp(L - np.logaddexp.reduce(L, 1, keepdims=True)); S = np.zeros((len(meta), len(cl)))
        for i in range(len(meta)): S[i] = p[W[:, 0] == i, :-1].max(0) if (W[:, 0] == i).any() else 0
        def ev(Y):
            u = Y.any(0); s_, y_ = S.ravel(), Y.ravel(); k = np.argsort(-s_); t = np.cumsum(y_[k]); f = np.arange(1, len(k) + 1) - t; pr = t / np.arange(1, len(k) + 1); ap_ = float((pr * y_[k]).sum() / y_.sum()); r = np.argsort(np.argsort(s_)); auc = float((r[y_].mean() - (y_.sum() - 1) / 2) / (~y_).sum()); at = lambda x: round(100 * float(t[np.searchsorted(f, x * minutes, "right") - 1] / y_.sum()), 1)
            return {"average precision": round(ap_, 3), "AUC": round(auc, 3), "words found (%) at 1, 2, 5 wrong words per minute": [at(1), at(2), at(5)]}
        sh = [ev(np.roll(Y, q, 0)) for q in range(7, 97, 9)]; b = p[:, :-1].max(1); out["models"][n] = {**ev(Y), "chance (glosses swapped between videos)": {k: np.round(np.mean([r[k] for r in sh], 0), 3).tolist() for k in sh[0]}, "windows with a best word above 0.9": round(float((b > .9).mean()), 3), "windows called unknown": round(float((p[:, -1] > .5).mean()), 3), "best window length of true words (frames)": collections.Counter(int(W[np.flatnonzero(W[:, 0] == i)[p[W[:, 0] == i, j].argmax()], 2]) for i, j in zip(*np.nonzero(Y)) if (W[:, 0] == i).any())}; print(n, json.dumps(out["models"][n]), flush=True)
    json.dump(out, open(a.out, "w"), indent=1)
