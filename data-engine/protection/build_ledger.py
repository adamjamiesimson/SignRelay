"""Rebuild the exposure ledger from the frozen plans of every earlier sprint.

  python data-engine/protection/build_ledger.py PLANS_DIR

PLANS_DIR holds the plan files made by the sprints' own planners (commands in docs/data/EVALUATION_PROTECTION.md). Each plan is
checked against the hash its sprint committed, where one exists. Output, next to this file:
  uses.json         every use: sprint, role, models, clips, hash check
  ledger.jsonl.gz   recording -> uses, one line per recording. ASL Citizen and WLASL recordings appear only as hashes (their
                    licences forbid redistribution), so a plan can still be checked against them.
"""
import collections, hashlib, json, os, sys

HERE = os.path.dirname(os.path.abspath(__file__)); sys.path.insert(0, os.path.dirname(HERE))
from signdata import manifest, protect  # noqa: E402

REPO = os.path.dirname(os.path.dirname(HERE))
# code: (plan file, dataset, role, sprint, models trained on it, committed file-list hash or None, limit)
V4 = "v4/plans/"
USES = {
    "v31-train-A": ("popsign/plan-A-train-r0-s0-10.json", "popsign-v2.1", "train", "V3.0/V3.1", ["v3.1", "s2", "v4-l", "v4-r"], None),
    "v31-train-B": ("popsign/plan-B-train-r0-s10-25.json", "popsign-v2.1", "train", "V3.0/V3.1", ["v3.1", "s2", "v4-l", "v4-r"], None),
    "v31-train-D": ("popsign/plan-D-train-r0-s25-59.json", "popsign-v2.1", "train", "V3.1", ["v3.1", "s2", "v4-l", "v4-r"], None),
    "s2-train-E": ("popsign/plan-E-hash.json", "popsign-v2.1", "train", "Sprint 02", ["s2", "v4-l", "v4-r"], None, 7120),
    "fs-train": ("popsign/plan-FS.json#fs_train", "fsboard-daun-v3", "train", "Sprint 02", ["v3.1", "s2", "v4-l", "v4-r"], None),
    "fs-cal": ("popsign/plan-FS.json#fs_cal", "fsboard-daun-v3", "development", "Sprint 02", [], None),
    "pop-val": ("popsign/plan-V-val-r0.json", "popsign-v2.1", "development", "V3.0 to V4", [], "c650493a6d2b00c00fad4a8012b266af6078b30d20d33f344f5067a60a359e1d"),
    "pop-val-neg": ("popsign/plan-N-val-neg.json", "popsign-v2.1", "development", "Sprint 02", [], None),
    "holdout-1": ("popsign/plan-C-test-r0.json", "popsign-v2.1", "test", "V3.0", [], None),
    "holdout-2-pop": ("popsign/plan-F-test-r1.json", "popsign-v2.1", "test", "V3.1", [], None),
    "holdout-3-pop": ("popsign/plan-H3-test-r2.json", "popsign-v2.1", "test", "Sprint 02", [], "23d931fbdd37193b8e6db203ae90acbaaa5e49b331c2e5435d3d65322b28c323"),
    "holdout-3-aslc": ("popsign/plan-H3-aslc-train.json", "asl-citizen", "test", "Sprint 02", [], None),
    "aslc-dev-s2": ("popsign/plan-AD-aslc-val.json", "asl-citizen", "development", "Sprint 02", [], None),
    "slovo-noevent": ("popsign/plan-SL-noevent.json", "slovo", "test", "Sprint 02", [], None),
    "adapt3-dev": ("adapt/plan-dev.json", "popsign-v2.1", "personalisation", "Adapt 3", [], None),
    "adapt3-eval": ("adapt/plan-eval.json", "popsign-v2.1", "personalisation", "Adapt 3", [], None),
    "adapt31-dev2": ("adapt/plan-dev2.json", "popsign-v2.1", "personalisation", "Adapt 3.1", [], None),
    "adapt31-fresh": ("adapt/plan-fresh.json", "popsign-v2.1", "personalisation", "Adapt 3.1", [], None),
    "adapt31-scale": ("adapt/plan-scale.json", "popsign-v2.1", "personalisation", "Adapt 3.1", [], None),
    "adapt3-slovo": ("adapt/plan-slovo.json", "slovo", "personalisation", "Adapt 3", [], None),
    "adapt4-dev4": ("adapt4/plan-dev4.json", "popsign-v2.1", "personalisation-dev", "Adapt 4", ["adapt-4"], "73d7f258c53c2068a5ea8245c77ec864cbf51b0931942bba9a352c933fe41c89"),
    "adapt4-new": ("adapt4/plan-new.json", "popsign-v2.1", "personalisation", "Adapt 4", [], "7f3fe204f4c318a833aa54f6cdc31db584a97de411e1e295fb3a9451065cd605"),
    "adapt4-aslc": ("adapt4/plan-aslc.json", "asl-citizen", "personalisation", "Adapt 4", [], "4c342b854a6d562b566a488b28bddd696e157be9cb1044416f96fd385934d4c4"),
    "v4-train-pop": (V4 + "pop-train.json", "popsign-v2.1", "train", "V4", ["v4-l", "v4-r"], "v4:pop-train"),
    "v4-train-aslc": (V4 + "aslc-train-named.json", "asl-citizen", "train", "V4 track R", ["v4-r"], "v4:aslc-train-named"),
    "v4-train-aslc-rest": (V4 + "aslc-train-rest.json", "asl-citizen", "train", "V4 track R", ["v4-r"], "v4:aslc-train-rest"),
    "v4-dev-aslc": (V4 + "aslc-dev.json", "asl-citizen", "development", "V4", [], "v4:aslc-dev"),
    "v4-dev-flores": (V4 + "flores-dev.json", "2m-flores-asl", "development", "V4", [], "v4:flores-dev"),
    "holdout-4-aslc": (V4 + "H4-aslc.json", "asl-citizen", "test", "V4", [], "v4:H4-aslc"),
    "holdout-4-pop": (V4 + "H4-pop.json", "popsign-v2.1", "test", "V4", [], "v4:H4-pop"),
    "holdout-4-wlasl": (V4 + "H4-wlasl.json", "wlasl", "test", "V4", [], "v4:H4-wlasl"),
    "holdout-4-flores": (V4 + "H4-flores.json", "2m-flores-asl", "test", "V4", [], "v4:H4-flores"),
    "holdout-4-fs": (V4 + "H4-fs.json", "fsboard-daun-v3", "test", "V4", [], "v4:H4-fs"),
}

# Still measured or tuned on, so nobody may train on it. All other tests and development sets are finished: their results are
# published, and training on them is allowed if the new model is never scored on them again.
LIVE = {"v4-dev-aslc", "v4-dev-flores", "holdout-4-aslc", "holdout-4-pop", "holdout-4-wlasl", "holdout-4-flores", "holdout-4-fs", "adapt4-dev4", "adapt4-new", "adapt4-aslc",
        "pop-val", "pop-val-neg", "fs-cal", "slovo-noevent", "replay-s2-calibration", "replay-s2-holdout"}


def old_popsign():
    """October and November manifests: PopSign v1.0 participants, and sprint 2's replay cohorts if exported next to the plans."""
    d = os.path.join(REPO, "docs", "evaluation")
    for code, f, role in (("oct-project", "popsign-project-holdout-manifest.json", "test"), ("oct-development", "popsign-development-2026-10-16.json", "development"), ("oct-reserved", "popsign-reserved-holdout-2026-10-16.json", "test")):
        yield code, role, "October 2026", [{"dataset": "popsign-v1.0", "file": os.path.basename(r["archive_member"]), "signer": os.path.basename(r["archive_member"]).split("-")[0]} for r in json.load(open(os.path.join(d, f)))]


def main(plans):
    v4 = json.load(open(os.path.join(plans, "holdout-4.json")))["plans"]; uses, led = {}, {}

    def put(code, dataset, rows):
        for r in rows:
            k = (r.get("dataset") or dataset, protect.recording_id(r.get("dataset") or dataset, r))
            e = led.setdefault(k, {"dataset": k[0], "recording": k[1], "signer": protect.identity(k[0], r["signer"]), "uses": []})
            if code not in e["uses"]: e["uses"].append(code)

    for code, spec in USES.items():
        f, dataset, role, sprint, models, want = spec[:6]; f, _, only = f.partition("#"); rows = json.load(open(os.path.join(plans, f)))
        rows = [r for r in rows if not only or r["split"] == only]; rows = rows[:spec[6]] if len(spec) > 6 else rows
        names = [r["file"] for r in rows]; got = {hashlib.sha256("\n".join(x).encode()).hexdigest() for x in (names, sorted(names))}
        expect = v4[want[3:]]["file_list_sha256"] if want and want.startswith("v4:") else want
        if expect and expect not in got: raise SystemExit(f"{code}: file list does not match the hash its sprint committed")
        uses[code] = {"dataset": dataset, "role": role, "sprint": sprint, "models": models, "recordings": len(set(names)), "signers": len({r["signer"] for r in rows}), "matches_committed_hash": True if expect else None}
        put(code, dataset, rows)
    for code, role, sprint, rows in old_popsign():
        uses[code] = {"dataset": "popsign-v1.0", "role": role, "sprint": sprint, "models": [], "recordings": len(rows), "signers": len({r["signer"] for r in rows}), "matches_committed_hash": None}; put(code, "popsign-v1.0", rows)
    for code, role in (("replay-s2-calibration", "development"), ("replay-s2-holdout", "test")):
        rows = [{"file": os.path.basename(r["source"]), "signer": r["signer"]} for r in json.load(open(os.path.join(plans, code + ".json")))]
        uses[code] = {"dataset": "popsign-v2.1", "role": role, "sprint": "November 2026 replay", "models": [], "recordings": len(rows), "signers": len({r["signer"] for r in rows}), "matches_committed_hash": None}; put(code, "popsign-v2.1", rows)
    manifest.write(os.path.join(HERE, "ledger.jsonl.gz"), [led[k] for k in sorted(led)])
    for code, u in uses.items(): u["live"] = code in LIVE
    json.dump(uses, open(os.path.join(HERE, "uses.json"), "w"), indent=1)
    print(len(led), "recordings,", len(uses), "uses;", collections.Counter(k[0] for k in led))


if __name__ == "__main__": main(sys.argv[1])
