"""Fix the reserved evaluation pool and write the six inventories. Selection uses publisher splits, clip counts and sha256 order only.

Slovo's published split is not signer-disjoint (92 of its 194 people are in both halves), so it is not used. The people no
SignRelay evaluation has touched are ranked by clip count and paired; sha256 decides who of each pair is reserved.

  python data-engine/protection/build_reserve.py SLOVO_annotations.csv FSBOARD_METADATA_DIR FLORES_DIR SWL_ANNOTATIONS.zip

Run before any training manifest is released. Everything listed in reserve.json is refused by `signdata check --purpose train`.
"""
import collections, csv, hashlib, json, os, sys

HERE = os.path.dirname(os.path.abspath(__file__)); sys.path.insert(0, os.path.dirname(HERE))
from signdata import manifest, protect, swl  # noqa: E402


def main(slovo, fsb, flores, swl_annotations):
    led, uses = protect.ledger(), protect.uses(); seen = {e["signer"] for e in led}; used = {(e["dataset"], e["recording"]) for e in led}
    rows = [r for r in csv.DictReader(open(slovo), delimiter="\t") if r["text"] != "no_event" and protect.identity("slovo", r["user_id"]) not in seen]
    count = collections.Counter(protect.identity("slovo", r["user_id"]) for r in rows); order = sorted(count, key=lambda s: (-count[s], s))
    su = sorted(min(order[i:i + 2], key=lambda s: hashlib.sha256(("slovo-reserve-1|" + s).encode()).hexdigest()) for i in range(0, len(order), 2)); held = set(su)
    test = [r for r in rows if protect.identity("slovo", r["user_id"]) in held]; rep = collections.Counter((r["user_id"], r["text"]) for r in test); deep = collections.Counter(u for (u, _), n in rep.items() if n >= 2)
    pop = {e["signer"] for e in led if e["dataset"] == "popsign-v2.1"}; fs = {}
    for part in ("validation", "test"):
        c = collections.Counter(protect.identity("fsboard-daun-v3", r["signerId"]) for r in json.load(open(os.path.join(fsb, f"daun_v3-{part}.json")))); fs[part] = {s: n for s, n in c.items() if s not in pop}
    fl = sorted(os.path.splitext(r["file_name"])[0] for r in csv.DictReader(open(os.path.join(flores, "devtest.csv"))) if ("2m-flores-asl", os.path.splitext(r["file_name"])[0]) not in used)
    out = {"about": "Held back from training. Do not remove entries: open a pool by adding a use to uses.json and saying who opened it and why.", "fixed_on": "2026-12-23",
           "signers": [{"pool": "slovo-reserved-signers", "dataset": "slovo", "language": "rsl", "purpose": "cross-dataset and unsupported-sign evaluation", "clips": len(test), "ids": su},
                       {"pool": "fsboard-heldout-signers", "dataset": "fsboard-daun-v3", "language": "ase", "purpose": "fingerspelling as negative movement. Not in PopSign. Sprint 02 calibrated on the validation half and V4 tests on the test half; nobody may train on either", "clips": sum(sum(v.values()) for v in fs.values()), "ids": sorted(s for v in fs.values() for s in v)}],
           "recordings": [{"pool": "flores-devtest-remainder", "dataset": "2m-flores-asl", "purpose": "a later continuous-signing test. Same people as V4's holdout-4 sample", "ids": fl},
                          {"pool": "swl-lse-sessions", "dataset": "swl-lse", "language": "ssp", "purpose": "unsupported-sign and unknown-sign evaluation. Whole recording sessions, but signers are not published, so a person may also appear in the training part", "ids": swl.reserved(swl.labels(swl_annotations))}],
           "datasets": [{"dataset": "minds-libras", "reason": "12 people, 20 signs, 5 repeats each, CC BY 4.0: kept whole as a personalisation test on signs the network has never seen"},
                        {"dataset": "wlasl", "reason": "V4's holdout-4 draws its final test from it, and its terms exclude commercial use"},
                        {"dataset": "sem-lex", "reason": "41 signers nobody has used. Once access is granted, its publisher test split becomes the next final test and this entry is narrowed to that split"}]}
    json.dump(out, open(os.path.join(HERE, "reserve.json"), "w"), indent=1)

    def cohort(code, **k): u = uses[code]; return {"cohort": code, "dataset": u["dataset"], "sprint": u["sprint"], "recordings": u["recordings"], "signers": u["signers"], "state": "live" if u["live"] else "finished" if u["role"] != "train" else "used", **k}
    pick = lambda *roles: [cohort(c) for c, u in uses.items() if u["role"] in roles]; new = {}
    for n in ("slma-synthetic", "slovo-train-candidates", "fsboard-dmk-train", "swl-lse-train"):
        f = os.path.join(os.path.dirname(HERE), "manifests", n + ".jsonl.gz")
        if os.path.exists(f): m = [r for r in manifest.read(f) if r["training_eligible"]]; new[n] = {"cohort": n, "dataset": m[0]["dataset_id"], "sprint": "Sprint 07", "recordings": len(m), "signers": len({r["signer_id"] for r in m}), "state": "released", "licence_track": m[0]["licence_track"], "manifest": f"manifests/{n}.jsonl.gz"}
    r = {p["pool"]: {"cohort": p["pool"], "dataset": p["dataset"], "sprint": "Sprint 07", "recordings": p.get("clips", len(p["ids"])), "signers": len(p["ids"]) if "clips" in p else None, "state": "reserved", "purpose": p["purpose"]} for p in out["signers"] + out["recordings"]}
    inv = {"training": pick("train") + [new[n] for n in ("slma-synthetic",) if n in new], "development": pick("development"),
           "final_test": pick("test") + [{"cohort": "sem-lex-test", "dataset": "sem-lex", "state": "planned", "note": "needs the owner to accept the dataset's terms first. The only identified pool of ASL webcam signers that no SignRelay sprint has touched"}],
           "cross_dataset": [cohort("holdout-4-wlasl"), cohort("holdout-4-flores"), r["slovo-reserved-signers"], r["swl-lse-sessions"], r["flores-devtest-remainder"]],
           "personalisation": pick("personalisation", "personalisation-dev") + [{"cohort": "minds-libras", "dataset": "minds-libras", "sprint": "Sprint 07", "state": "reserved", "recordings": 1200, "signers": 12, "note": "publisher's figures; nothing opened. 65 GB of video"}, {"cohort": "slovo-reserved-repeaters", "dataset": "slovo", "sprint": "Sprint 07", "state": "reserved", "signers": sum(n >= 5 for n in deep.values()), "note": f"signers in slovo-reserved-signers with 5 or more signs recorded at least twice; {sum(deep.values())} repeated signs in all. RSL, no dates"}],
           "negative": [cohort("fs-train"), cohort("fs-cal"), cohort("holdout-4-fs"), cohort("slovo-noevent"), r["fsboard-heldout-signers"]] + [new[n] for n in ("slovo-train-candidates", "fsboard-dmk-train", "swl-lse-train") if n in new]}
    json.dump(inv, open(os.path.join(HERE, "inventories.json"), "w"), indent=1, ensure_ascii=False)
    for k, v in inv.items(): print(k, len(v), "cohorts;", {s: sum(c["state"] == s for c in v) for s in {c["state"] for c in v}})
    for p in out["signers"] + out["recordings"]: print(p["pool"], len(p["ids"]), "ids", p.get("clips", ""))
    print("slovo reserved users with repeats", sorted(deep.values(), reverse=True)[:12])


if __name__ == "__main__": main(*sys.argv[1:5])
