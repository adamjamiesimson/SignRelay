"""What V4.1 adds to the evaluation ledger (version 2 stays as it is): its training clips and the three cohorts of this sprint.

  python add_v41.py DATA_ENGINE_DIR DATA_DIR        writes ledger-v41.jsonl.gz (hashes only) and overlap-v41.json
V4.1 L trained on everything V4 L did (V3.1's plan is an upper bound) plus `train_more`. SWL-LSE and motion capture are never an evaluation.
"""
import collections, json, os, sys
import numpy as np
HERE = os.path.dirname(os.path.abspath(__file__)); BASE, D = sys.argv[1:3]; sys.path[:0] = [BASE, f"{HERE}/../train"]
from clip4 import span  # noqa: E402
from data import vocabulary  # noqa: E402
from signdata import manifest, protect  # noqa: E402
v2 = {(e["dataset"], e["recording"]): e for e in manifest.read(f"{HERE}/ledger-v2.jsonl.gz")}; uses = json.load(open(f"{HERE}/uses-v2.json"))["uses"]; add = {}


def put(code, ds, rows):
    for r in rows: k = (ds, protect.recording_id(ds, r)); add.setdefault(k, {"dataset": ds, "recording": k[1], "signer": protect.identity(ds, r["signer"]), "uses": []})["uses"].append(code)


meta = json.load(open(f"{D}/v41/c/train_more.json")); z = np.load(f"{D}/v41/c/train_more.npz"); o, p = z["offsets"], z["pts"]; mp = vocabulary()[1]; ok = lambda i: (lambda s: s and min(96, s[1] - s[0] + 1) > 3)(span(p[o[i]:o[i + 1]]))
put("v41-actual-train-more", "popsign-v2.1", [{"file": m["key"].split("/")[-1] + ".mp4", "signer": m["signer"]} for i, m in enumerate(meta) if ok(i) and (isinstance(mp[m["sign"]], int) or mp[m["sign"]] == "unknown_train")])
for c, ds in (("aslc_dev5", "asl-citizen"), ("aslc_h5", "asl-citizen"), ("pop_h5", "popsign-v2.1")): put(f"v41-{c.replace('_', '-')}", ds, [{"file": r.get("file") or r["key"].split("/")[-1] + ".mp4", "signer": r["signer"]} for r in json.load(open(f"{D}/v41/plans/{c}.json"))])
old = {u for u, x in uses.items() if "v4-l" in x["models"]}; both = {k: set(v2.get(k, {"uses": []})["uses"]) | set(add.get(k, {"uses": []})["uses"]) for k in v2.keys() | add.keys()}; who = {k: (add.get(k) or v2[k])["signer"] for k in both}; T = old | {"v41-actual-train-more"}; people = {who[k] for k, u in both.items() if u & T}; tests = [u for u, x in uses.items() if x["role"] != "train"] + ["v41-aslc-dev5", "v41-aslc-h5", "v41-pop-h5"]; rep = {"trained": {"recordings": sum(bool(u & T) for u in both.values()), "signers": len(people), "added": sum("v41-actual-train-more" in u for u in both.values())}, "evaluations": {}}
for t in tests: m = [k for k, u in both.items() if t in u]; s = {who[k] for k in m}; rep["evaluations"][t] = {"recordings": len(m), "signers": len(s), "trained_recordings": sum(bool(both[k] & T) for k in m), "trained_signers": len(s & people), "in_other_evaluations": dict(collections.Counter(u for k in m for u in both[k] if u != t and u in tests))}
manifest.write(f"{HERE}/ledger-v41.jsonl.gz", [add[k] for k in sorted(add)]); json.dump(rep, open(f"{HERE}/overlap-v41.json", "w"), indent=1); print(rep["trained"]); [print(t, r) for t, r in rep["evaluations"].items() if t.startswith("v41") or r["trained_recordings"]]
