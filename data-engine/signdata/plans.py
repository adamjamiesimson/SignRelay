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


def write(rows, path):
    os.makedirs(os.path.dirname(os.path.abspath(path)), exist_ok=True); json.dump(rows, open(path, "w"), ensure_ascii=False)
    d = hashlib.sha256("\n".join(sorted(r["file"] for r in rows)).encode()).hexdigest()
    return {"clips": len(rows), "signers": len({r["signer"] for r in rows}), "signs": len({r["sign"] for r in rows}), "file_list_sha256": d}
