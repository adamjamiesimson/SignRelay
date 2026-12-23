"""Deterministic extraction plans per source. Selection uses sha256 order only; no model output is read.

Every row has split, sign, signer, file and one of url | zip_url+zip_member | path, so engine-v3's tools can read it too.
Rows whose recording or signer is reserved (protection/reserve.json) never enter a training plan.
"""
import collections, csv, hashlib, json, os

from . import protect

SLOVO_ZIP = "https://rndml-team-cv.obs.ru-moscow-1.hc.sbercloud.ru/datasets/slovo/slovo.zip"
sha = lambda *s: hashlib.sha256("|".join(("signdata-1",) + s).encode()).hexdigest()


def slovo(annotations, n=2400, per_user=60):
    """Training candidates from Slovo: one clip per (person, sign), at most per_user each.

    The published train/test split shares 92 of 194 people between its halves, so it is ignored. Left out: everyone in
    protection/reserve.json, anyone an earlier SignRelay evaluation has used, and the no_event clips (sprint 02's test).
    """
    rows = list(csv.DictReader(open(annotations), delimiter="\t")); used = protect.slovo_exposed_users(rows); held = {s for p in protect.reserve()["signers"] for s in p["ids"]}
    if not any(p["dataset"] == "slovo" for p in protect.reserve()["signers"]): raise SystemExit("reserve Slovo's evaluation signers first: protection/build_reserve.py")
    pick = {}
    for r in rows:
        if r["text"] == "no_event" or r["user_id"] in used or protect.identity("slovo", r["user_id"]) in held: continue
        k = (r["user_id"], r["text"])
        if k not in pick or sha("clip", r["attachment_id"]) < sha("clip", pick[k]["attachment_id"]): pick[k] = r
    by = collections.defaultdict(list)
    for r in pick.values(): by[r["user_id"]].append(r)
    keep = [r for u in by for r in sorted(by[u], key=lambda r: sha("user", r["attachment_id"]))[:per_user]]
    keep = sorted(keep, key=lambda r: sha("order", r["attachment_id"]))[:n]
    return [{"dataset": "slovo", "split": "slovo_train", "sign": "rsl-" + hashlib.sha256(r["text"].encode()).hexdigest()[:10], "label_original": r["text"], "file": r["attachment_id"] + ".mp4",
             "signer": r["user_id"], "zip_url": SLOVO_ZIP, "zip_member": f"{'train' if r['train'] == 'True' else 'test'}/{r['attachment_id']}.mp4"} for r in keep]


FSB = "https://signdata.cc.gatech.edu/data/fsboard/dmk_v3"
frac = lambda x: int(hashlib.sha256(x.encode()).hexdigest()[:8], 16) / 2 ** 32


def fsboard(metadata, per_signer=6, max_bytes=9e6):
    """Fingerspelling windows of 1 to 3 s from dmk_v3, as negative movement. Same rule as engine-v3/pipeline/plan_fsboard.py.

    The set has only a publisher train split. Anyone who is in a test set or reserved is dropped by the leakage check.
    """
    by = collections.defaultdict(list)
    for r in json.load(open(metadata)):
        if not r.get("sensitiveContent") and r["clipFileSize"] < max_bytes and r["clipEndTimeS"] - r["clipStartTimeS"] > 3.2: by[r["signerId"]].append(r)
    rows = []
    for s in sorted(by):
        for r in sorted(by[s], key=lambda r: sha("fsb", r["clipFilename"]))[:per_signer]:
            n = r["clipFilename"]; dur = 1 + 2 * frac("d|" + n); total = r["clipEndTimeS"] - r["clipStartTimeS"]
            rows.append({"dataset": "fsboard-dmk-v3", "split": "fsb_dmk_train", "sign": "__fingerspelling__", "label_original": r["phrase"], "file": n, "signer": s, "url": f"{FSB}/video_clips/dmk_v3-train/{n}", "window_start": round(frac("o|" + n) * (total - dur), 3), "window_dur": round(dur, 3)})
    return clean(rows)[0]


def popsign(index, per_pair=2):
    """Unused PopSign recordings of the publisher's train signers: up to per_pair per (signer, sign) that no sprint has planned.

    Held-out unknown signs stay out (engine-v3/vocabulary/policy.json). Each row keeps the size the server lists for it.
    """
    from . import vocab
    held = {s for g in vocab.policy()["unknown_signs"].values() for s in g}; used = {e["recording"] for e in protect.ledger() if e["dataset"] == "popsign-v2.1"}; by = collections.defaultdict(list)
    for r in json.load(open(index)):
        if r["split"] == "train" and r["sign"] not in held and protect.recording_id("popsign-v2.1", r) not in used: by[r["signer"], r["sign"]].append(r)
    rows = [{"dataset": "popsign-v2.1", **r} for k in sorted(by) for r in sorted(by[k], key=lambda r: sha("pop", r["file"]))[:per_pair]]
    return clean(rows)[0]


def clean(rows):
    """(rows without a training conflict, removed rows with the reason)."""
    bad = {}
    for f in protect.check(rows, "train"):
        if f["level"] == "error": bad.setdefault((f["dataset"], f["recording"]), []).append(f["rule"])
    k = lambda r: (r.get("dataset", "popsign-v2.1"), protect.recording_id(r.get("dataset", "popsign-v2.1"), r))
    return [r for r in rows if k(r) not in bad], [{**r, "removed_because": bad[k(r)]} for r in rows if k(r) in bad]


def write(rows, path):
    os.makedirs(os.path.dirname(os.path.abspath(path)), exist_ok=True); json.dump(rows, open(path, "w"), ensure_ascii=False)
    d = hashlib.sha256("\n".join(sorted(r["file"] for r in rows)).encode()).hexdigest()
    return {"clips": len(rows), "signers": len({r["signer"] for r in rows}), "signs": len({r["sign"] for r in rows}), "file_list_sha256": d}
