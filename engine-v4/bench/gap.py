"""Where signs are lost between "the model's best guess on the whole clip is right" and "the right word is suggested live".

  python gap.py MODEL_TAG CLIP_CACHE=SPLIT:STREAM_PREFIX ... --model DIR --out O.json
Each known sign ends in exactly one box:
  segmentation   the clip's best guess is right, but no cut of the worker has it as best guess (missed, split, merged or trimmed sign)
  classification the best guess is wrong on the clip and on every cut
  unknown gate / word gate / prototype gate   right best guess on a cut, stopped by that gate first (order of decision.mjs)
  suggested      right word shown
Then the gates' share is split in two: `calibration` = what thresholds fitted on THIS cohort would win back without one more false
activation (wrong word or accepted unknown sign); `ranking` = what no threshold on the same three scores can win back.
"""
import argparse, bisect, itertools, json, os, sys
import numpy as np
HERE = os.path.dirname(os.path.abspath(__file__)); sys.path[:0] = [HERE, f"{HERE}/../train", f"{HERE}/../../engine-v3/bench"]
from evaluate4 import system  # noqa: E402
from offline import events  # noqa: E402
from score_streams import accepted, score  # noqa: E402
ap = argparse.ArgumentParser(); ap.add_argument("tag"); ap.add_argument("sets", nargs="+"); ap.add_argument("--model", required=True); ap.add_argument("--out", required=True); a = ap.parse_args()
classes = json.load(open(f"{a.model}/meta.json"))["classes"]; pol = json.load(open(f"{a.model}/policy.json")); out = {}
for s in a.sets:
    left, pre = s.split(":", 1); cache, split = left.split("="); spec = json.load(open(pre + ".json")); z = np.load(f"{pre}.{a.tag}.npz"); ev = events(z, z["L"], z["E"], z["P"], classes, pol["temperature"]); meta = json.load(open(f"{cache}/{split}.json")); L, _, ok, _, _ = system("onnx:" + a.model, cache, split); clip = {m["key"]: classes[L[i, :-1].argmax()] if ok[i] else None for i, m in enumerate(meta)}
    box = dict.fromkeys(("suggested", "unknown gate", "word gate", "prototype gate", "segmentation", "classification"), 0); by = {}; n = 0; best_clip = best_live = 0
    for e in ev: by.setdefault(e["stream"], []).append(e)
    for si, st in enumerate(spec["streams"]):
        T = st["truth"]; hi = [max(t["end"] + 1000, (T[i + 1]["start"] + 500) if i + 1 < len(T) else 0) for i, t in enumerate(T)]
        for i, t in enumerate(T):
            if t["role"] != "known": continue
            n += 1; c = [e for e in by.get(si, []) if t["start"] <= e["t"] <= hi[i] and e["best"] == t["label"]]; right = clip.get(t["key"]) == t["label"]; best_clip += right; best_live += bool(c)
            if not c: box["segmentation" if right else "classification"] += 1; continue
            if any(accepted(e, pol) for e in c): box["suggested"] += 1; continue
            e = max(c, key=lambda e: e["p"]); box["unknown gate" if e["unk"] >= pol["max_unknown"] else "word gate" if e["p"] < pol["min_top1"] else "prototype gate"] += 1
    base = score(spec, ev, lambda e: accepted(e, pol)); fa = base["wrong"] + base["unknown_accepted"]; best = (base["recall"], None)
    for u, p, c in itertools.product((.01, .02, .03, .05, .08, .12, .2, .35, .6), (.3, .4, .5, .6, .7, .8, .85, .9, .94, .97), (0, .5, .6, .65, .7, .75, .8, .85)):
        q = {**pol, "max_unknown": u, "min_top1": p, "min_proto": c}; r = score(spec, ev, lambda e: accepted(e, q))
        if r["wrong"] + r["unknown_accepted"] <= fa and r["recall"] > best[0]: best = (r["recall"], [u, p, c])
    pc = lambda v: round(100 * v / n, 1); gates = box["unknown gate"] + box["word gate"] + box["prototype gate"]; cal = 100 * (best[0] - base["recall"])
    out[split] = {"signs": n, "best guess right, clip": pc(best_clip), "best guess right, live": pc(best_live), **{k: pc(v) for k, v in box.items()}, "calibration": round(cal, 1), "ranking": round(pc(gates) - cal, 1), "false activations": fa, "thresholds fitted here": best[1]}; print(split, out[split], flush=True)
json.dump(out, open(a.out, "w"), indent=1)
