"""Thresholds of a V4.1 track L model, on permitted data only: PopSign `val` and FSBoard windows, cut by the live worker (segments.py).

  python fit41.py --model DIR --streams DIR --write     writes DIR/policy.json
Rule (docs/sprint-10/PROTOCOL.md): most right minus wrong suggestions, with no more wrong words, no more accepted unknown signs on PopSign and
no more words on fingerspelling than V4 L. Temperature: lowest log loss of the best cut of every known sign.
"""
import argparse, itertools, json, os, sys
import numpy as np
HERE = os.path.dirname(os.path.abspath(__file__)); sys.path[:0] = [HERE, f"{HERE}/../../engine-v3/bench"]
from livecurve import C, aspects, truth  # noqa: E402
from offline import logits  # noqa: E402
from segments import load  # noqa: E402

V4L = f"{HERE}/../models/v4.0-l1"


def cuts(prefix, model, meta):
    spec, seg, _, _, _ = load(prefix); ix = {c: i for i, c in enumerate(json.load(open(f"{V4L}/meta.json"))["classes"])}; tr, S = truth(spec, seg, ix); _, _, L, E, P = logits(prefix, model, aspects(tr, S, meta)); return dict(tr=tr, S=S, L=L, E=E, P=P, hands=seg["hands"])


def soft(L, T): q = np.exp((L - L.max(1, keepdims=True)) / T); return q / q.sum(1, keepdims=True)


def prepare(d, T): q = soft(d["L"], T); d["b"] = q[:, :C].argmax(1); d["p"] = q[:, :C].max(1); d["u"] = q[:, C]; d["c"] = (d["E"] * d["P"][d["b"]]).sum(1); d["m"] = [[i for i, l in o if l == b] for o, b in zip(d["tr"], d["b"])]; d["known"] = np.array([any(l >= 0 for _, l in o) for o in d["tr"]]); return d


def count(d, u, p, c):
    """right (each sign once), wrong words near known signs, words accepted with no known sign open"""
    A = np.nonzero((d["u"] < u) & (d["p"] >= p) & (d["c"] >= c) & (d["hands"] >= 3))[0]; hit, w, f = set(), 0, 0
    for k in A:
        if d["m"][k]: hit.add(d["m"][k][0])
        elif d["known"][k]: w += 1
        else: f += 1
    return len(hit), w, f


if __name__ == "__main__":
    ap = argparse.ArgumentParser(); ap.add_argument("--model", required=True); ap.add_argument("--streams", required=True); ap.add_argument("--cache", required=True); ap.add_argument("--write", action="store_true"); a = ap.parse_args(); sets = {"val_all": "val", "fs_cal": "fs_cal"}; cap, D = {}, {}
    for n, sp in sets.items():
        meta = json.load(open(f"{a.cache}/{sp}.json")); o = json.load(open(f"{V4L}/policy.json")); cap[n] = count(prepare(cuts(f"{a.streams}/{n}", V4L, meta), o["temperature"]), o["max_unknown"], o["min_top1"], o["min_proto"]); D[n] = cuts(f"{a.streams}/{n}", a.model, meta)
    v = D["val_all"]; one = [(k, o[-1][1]) for k, o in enumerate(v["tr"]) if o and o[-1][1] >= 0]; I, y = map(np.array, zip(*one)); T = min(np.arange(.4, 1.6, .05), key=lambda t: -np.log(soft(v["L"][I], t)[np.arange(len(I)), y] + 1e-9).mean()); [prepare(d, T) for d in D.values()]; best = None
    for u, p, c in itertools.product((.005, .01, .02, .03, .05, .1, .2, .35, .5), (*np.arange(.2, .9, .05), *np.arange(.9, 1, .01)), (0, *np.arange(.3, .95, .05))):
        r = {n: count(d, u, p, c) for n, d in D.items()}
        if any(r[n][k] > cap[n][k] for n in r for k in (1, 2)): continue
        s = r["val_all"][0] - r["val_all"][1]
        if best is None or s > best[0]: best = (s, u, p, c, r)
    _, u, p, c, r = best; pol = {"temperature": round(float(T), 3), "max_unknown": u, "min_top1": round(float(p), 4), "min_margin": None, "min_proto": round(float(c), 4), "min_hand_frames": 3, "fit": {n: {"right, wrong, on unknown": r[n], "V4 L": cap[n]} for n in r}}; print(json.dumps(pol, indent=1))
    if a.write: json.dump(pol, open(f"{a.model}/policy.json", "w"), indent=1)
