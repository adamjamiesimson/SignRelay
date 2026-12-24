"""Evaluation ledger, version 2: version 1 (PR 77, data-engine/protection) corrected with what was really trained and scored.

  python build.py DATA_ENGINE_DIR CACHE_DIR ADAPT_C_PLAN.json [OUT_DIR]

DATA_ENGINE_DIR  data-engine/ of PR 77 at commit 59535bd. Its ledger is read, never changed.
CACHE_DIR        the clip caches the V4 runs were trained from (train, fs_train, aslc_train: .json + .npz)
ADAPT_C_PLAN     Adapt 4's test C, rebuilt with its own build_cohort_41.py (file-list hash is checked against cohort-4.1.json)

Version 1 marks a model as trained on everything its sprint PLANNED. Version 2 keeps those uses, marks them "planned", takes the
models off them, and adds one use per actual training manifest. Same file format, so signdata's `check` can read either.
Recordings of ASL Citizen and WLASL appear only as hashes.
"""
import collections, hashlib, json, os, sys
import numpy as np

HERE = os.path.dirname(os.path.abspath(__file__)); BASE, CACHE, PLAN_C = sys.argv[1:4]; OUT = sys.argv[4] if len(sys.argv) > 4 else HERE
sys.path[:0] = [BASE, f"{HERE}/../train"]
from signdata import manifest, protect  # noqa: E402
from data import vocabulary  # noqa: E402

V1 = "59535bd"
C_HASH = "2df3bca308a3d269b61cbd208d33369b1c0281036b460341ea496f7f92208961"      # evaluation/adapt/cohort-4.1.json, PR 79
DATASET = {"train": "popsign-v2.1", "fs_train": "fsboard-daun-v3", "aslc_train": "asl-citizen"}


def trained(split):
    """Rows of one cache that the trainer really used: same filter as train4.py:load_sets."""
    rows = json.load(open(f"{CACHE}/{split}.json")); z = np.load(f"{CACHE}/{split}.npz"); o, p = z["offsets"], z["pts"]; _, mp = vocabulary(); out = []
    from clip4 import span
    for i, r in enumerate(rows):
        s = span(p[o[i]:o[i + 1]]); target = 1 if split != "train" else mp[r["sign"]]
        if s and min(96, s[1] - s[0] + 1) > 3 and (isinstance(target, int) or target == "unknown_train"): out.append(r)
    return out


def main():
    uses = json.load(open(f"{BASE}/protection/uses.json")); led = {(e["dataset"], e["recording"]): e for e in manifest.read(f"{BASE}/protection/ledger.jsonl.gz")}
    def put(code, dataset, rows, **use):
        people, n = set(), 0
        for r in rows:
            rec = protect.recording_id(dataset, r); who = protect.identity(dataset, r["signer"]); e = led.setdefault((dataset, rec), {"dataset": dataset, "recording": rec, "signer": who, "uses": []})
            assert e["signer"] == who, (code, rec); people.add(who); n += code not in e["uses"]
            if code not in e["uses"]: e["uses"].append(code)
        uses[code] = {"dataset": dataset, "recordings": n, "signers": len(people), "matches_committed_hash": None, "live": False, **use}
    for code in ("s2-train-E", "v4-train-pop", "v4-train-aslc", "v4-train-aslc-rest", "fs-train"):
        uses[code].update(models=[m for m in uses[code]["models"] if not m.startswith("v4")], planned=True)
    uses["s2-train-E"].update(models=[], note="Fine-tuning experiments of Sprint 02. None was shipped: the S2 engine runs V3.1's weights in INT8")
    for code in ("v31-train-A", "v31-train-B", "v31-train-D"): uses[code]["note"] = "V3.1's own manifest was not kept. Its plan is an upper bound. V4 contains V3.1 members, so it inherits these clips"
    for split in DATASET:
        rows = [{"file": r["key"].split("/")[-1] + ".mp4", "signer": r["signer"]} for r in trained(split)]
        put("v4-actual-" + split.replace("_", "-"), DATASET[split], rows, role="train", sprint="V4", models=["v4-r"] if split == "aslc_train" else ["v4-l", "v4-r"], file_list_sha256=hashlib.sha256("\n".join(sorted(r["file"] for r in rows)).encode()).hexdigest() if split != "aslc_train" else None)
    c = json.load(open(PLAN_C)); assert hashlib.sha256("\n".join(sorted(r["file"] for r in c)).encode()).hexdigest() == C_HASH, "test C does not match the hash Adapt committed"
    put("adapt4-aslc2", "asl-citizen", c, role="personalisation", sprint="Adapt 4.2 (test C)", models=[]); uses["adapt4-aslc2"].update(live=True, matches_committed_hash=True)
    for code, by in {"holdout-4-aslc": "V3.1, S2, v4-r, v4-l", "holdout-4-pop": "V3.1, S2, v4-r, v4-l", "holdout-4-wlasl": "V3.1, S2, v4-r, v4-l", "holdout-4-flores": "S2, v4-r, v4-l", "holdout-4-fs": "S2, v4-r, v4-l",
                     "adapt4-aslc": "V3.1 in Adapt 3.1 and 4.0", "adapt4-new": "V3.1 in Adapt 3.1, 4.0 and 4.2", "adapt4-aslc2": "V3.1 in Adapt 3.1, 4.0 and 4.2", "holdout-3-aslc": "V3.1, S2", "holdout-3-pop": "V3.1, S2", "slovo-noevent": "V3.1, S2, v4-r, v4-l"}.items(): uses[code]["scored"] = by
    uses["adapt31-dev2"]["scored"] = "also V4's few-shot comparison (docs/sprint-05-v4/results/fewshot.json)"

    # who trained on what, and which evaluations that touches
    rows = list(led.values()); people = collections.defaultdict(set)
    for e in rows:
        for u in e["uses"]: people[e["signer"]].add(u)
    models = ("v3.1", "s2", "v4-l", "v4-r"); T = {m: {u for u, x in uses.items() if m in x["models"]} for m in models}; tests = [u for u, x in uses.items() if x["role"] != "train"]; report = {"models": {}, "evaluations": {}, "shared": []}
    for m in models:
        mine = [e for e in rows if T[m] & set(e["uses"])]; report["models"][m] = {"uses": sorted(T[m]), "recordings": len(mine), "signers": len({e["signer"] for e in mine}), "by_dataset": {d: [n, len({e["signer"] for e in mine if e["dataset"] == d})] for d, n in collections.Counter(e["dataset"] for e in mine).items()}}
    members = {u: [e for e in rows if u in e["uses"]] for u in tests}
    for u in tests:
        who = {e["signer"] for e in members[u]}; r = {"recordings": len(members[u]), "signers": len(who)}
        for m in models:
            hit = sum(bool(T[m] & set(e["uses"])) for e in members[u]); sg = {s for s in who if T[m] & people[s]}; r[m] = {"trained_recordings": hit, "trained_signers": len(sg), "clean_recordings": sum(e["signer"] not in sg for e in members[u]), "clean_signers": len(who) - len(sg)}
        report["evaluations"][u] = r
    for i, a in enumerate(tests):
        for b in tests[i + 1:]:
            n = sum(b in e["uses"] for e in members[a]); s = len({e["signer"] for e in members[a]} & {e["signer"] for e in members[b]})
            if n or s: report["shared"].append([a, b, n, s])
    manifest.write(f"{OUT}/ledger-v2.jsonl.gz", [led[k] for k in sorted(led)]); h = hashlib.sha256(open(f"{OUT}/ledger-v2.jsonl.gz", "rb").read()).hexdigest()
    json.dump({"version": 2, "based_on": {"pull_request": 77, "commit": V1, "ledger_sha256": hashlib.sha256(open(f"{BASE}/protection/ledger.jsonl.gz", "rb").read()).hexdigest()}, "ledger_sha256": h, "recordings": len(led), "uses": uses}, open(f"{OUT}/uses-v2.json", "w"), indent=1); json.dump(report, open(f"{OUT}/overlap-v2.json", "w"), indent=1)
    for m, x in report["models"].items(): print(m, x["recordings"], x["signers"], x["by_dataset"])
    for u, x in report["evaluations"].items():
        if any(x[m]["trained_signers"] for m in models): print(u, x)


if __name__ == "__main__": main()
