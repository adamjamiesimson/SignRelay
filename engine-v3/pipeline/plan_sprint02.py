"""Sprint 02 extraction plans over the PopSign v2.1 index (deterministic, no video bytes).

V-val-r0     validation signers, round 0 (the V3.x selection cohort)
E-hash       train round 1 in sha256 order, so that any prefix is a balanced random subset
H3-test-r2   test signers, round 2: holdout-3, never extracted by V3.0 or V3.1
N-val-neg    validation signers, every further recording of the calibration-only unknown signs
"""
import hashlib, json, sys
from plan import tranche
from labels import load_policy

def h(r, salt): return hashlib.sha256(f"{salt}|{r['file']}".encode()).hexdigest()

if __name__ == "__main__":
    index = json.load(open(sys.argv[1])); out = sys.argv[2]
    cal = set(load_policy()["unknown_signs"]["calibration_only"])
    val0 = tranche(index, "val", 0, 0, 99)
    seen = {r["file"] for r in val0}
    neg = []
    by = {}
    for r in index:
        if r["split"] == "val" and r["sign"] in cal and r["file"] not in seen: by.setdefault((r["sign"], r["signer"]), []).append(r)
    for k in sorted(by): neg += sorted(by[k], key=lambda r: h(r, "s02-neg"))[:4]
    plans = {"V-val-r0": val0, "E-hash": sorted(tranche(index, "train", 1, 0, 99), key=lambda r: h(r, "s02-E")),
             "H3-test-r2": tranche(index, "test", 2, 0, 99), "N-val-neg": neg}
    for n, rows in plans.items():
        json.dump(rows, open(f"{out}/plan-{n}.json", "w"))
        digest = hashlib.sha256("\n".join(r["file"] for r in rows).encode()).hexdigest()
        print(n, len(rows), "clips", len({r["signer"] for r in rows}), "signers", len({r["sign"] for r in rows}), "signs", digest)
