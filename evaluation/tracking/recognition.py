"""What framing does to recognition.   python recognition.py OUT_PREFIX   (after geometry.py and evaluation/adapt/embed.ts on each output)"""
import json, os, sys
import numpy as np
sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "adapt", "research"))
from data import key

names = ["portrait", "4x3", "4x3-body", "16x9", "16x9-square", "16x9-body", "16x9-far", "16x9-far-square", "16x9-far-body"] + sys.argv[2:]; load = {}
for n in names: load[n] = (json.load(open(f"{sys.argv[1]}-{n}.embedded.json")), np.fromfile(f"{sys.argv[1]}-{n}.emb.bin", np.float32).reshape(-1, 384))
base_rows, base = load["portrait"]; right = lambda r: bool(r["general"] and r["general"]["accepted"] and key(r["general"]["accepted"]) == key(r["label"]))
print(f"{'framing':18s} V3.1 right  top word right  wrong  no answer possible | same sign as portrait: median and 5th percentile similarity | right in portrait but lost / gained")
for n, (rows, E) in load.items():
    ok = [r["general"] is not None for r in rows]; c = (E * base).sum(1)[[a and b["general"] is not None for a, b in zip(ok, base_rows)]]; acc = np.array([right(r) for r in rows]); b = np.array([right(r) for r in base_rows])
    print(f"{n:18s} {100 * acc.mean():8.1f} % {100 * np.mean([bool(r['general']) and key(r['general']['top'][0]['label']) == key(r['label']) for r in rows]):12.1f} % {100 * np.mean([bool(r['general'] and r['general']['accepted']) and not right(r) for r in rows]):7.1f} % {100 * (1 - np.mean(ok)):8.1f} %"
          f"            | {np.median(c):.3f} {np.quantile(c, .05):.3f} | {int((b & ~acc).sum())} / {int((acc & ~b).sum())}")
