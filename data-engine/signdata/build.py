"""Extracted clips -> standard manifest, quality report and exclusion list, with licence and leakage rules applied."""
import csv, io, json, os, re, time, zipfile

from . import ROOT, extract as X, manifest, plans, protect, quality

norm = lambda s: re.sub("[^A-Z]", "", s.upper())


TRACK = {"L": "licence allows training and shipping with attribution", "SA": "licence allows training; share-alike effect on weights needs the owner's decision before shipping", "R": "research only: weights must not be shipped"}


URL_SWL = "https://zenodo.org/records/13691887/files/MEDIAPIPE.zip"
LMDIR = {"fsboard-dmk-v3": "fsboard", "swl-lse": "swl"}      # folder under SIGNDATA_HOME/lm, where it is not the dataset id


def licences(): return json.load(open(os.path.join(ROOT, "registry", "licences.json")))["licences"]


def assemble(dataset, licence_id, recs, load, outdir, name, make_row, purpose="training"):
    """make_row(rec) -> dataset-specific fields. Writes manifests/<name>.jsonl.gz, reports/<name>.json|.md, manifests/<name>-excluded.jsonl."""
    lic = licences()[licence_id]; fl, pairs = quality.audit(recs, load); rows, bases = [], []
    for r in recs:
        ok = r.get("status") == "ok"
        bases.append({"dataset_id": dataset, "kind": "video", "licence_id": licence_id, "licence_track": lic["track"], "mapping_status": "none", "duration_s": round(r["duration"], 3) if r.get("duration") else None, "fps": round(r["fps"], 3) if r.get("fps") else None,
                      "width": r.get("width"), "height": r.get("height"), "hand_visibility": r.get("hand_visibility") if ok else None, "two_hand_fraction": r.get("two_hand_fraction") if ok else None, "hand_count": r.get("hand_count") if ok else None,
                      "landmark_completeness": r.get("upper_body_completeness") if ok else None, "landmarks": f"lm/{LMDIR.get(dataset, dataset)}/{r['key']}.npz" if ok else None, "flags": fl[r["key"]], **make_row(r)})
    blocked = {}
    for x in protect.check(bases, "train"):
        if x["level"] == "error": blocked.setdefault(x["recording"], x)
    for base in bases:
        bad, hit = [x for x in base["flags"] if x in quality.EXCLUDE], blocked.get(base["recording_id"]); keep = False; split = "excluded"
        if bad: why = "quality: " + "; ".join(quality.EXCLUDE[x] for x in bad)
        elif hit: why = f"protected: {hit['rule']} ({', '.join(hit['uses'])})"
        elif lic["track"] == "none": why = "licence does not clearly allow training"
        else: keep, split, why = True, purpose, TRACK[lic["track"]]
        base.update(split=split, training_eligible=keep, training_reason=why, evaluation_eligible=False, evaluation_reason="released for training, so its signers can no longer be a test" if keep else why); rows.append(manifest.row(**base))
    rows.sort(key=lambda r: r["recording_id"]); bad = manifest.validate(rows)
    if bad: raise SystemExit("invalid manifest:\n" + "\n".join(bad[:20]))
    digest = manifest.write(os.path.join(outdir, "manifests", name + ".jsonl.gz"), rows); quality.write_exclusions(os.path.join(outdir, "manifests", name + "-excluded.jsonl"), rows)
    rep = {**quality.report(rows, pairs, name), "manifest_sha256": digest, "pairs": pairs[:50]}
    os.makedirs(os.path.join(outdir, "reports"), exist_ok=True); json.dump(rep, open(os.path.join(outdir, "reports", name + ".json"), "w"), indent=1, ensure_ascii=False)
    return rows, rep


# ---------------------------------------------------------------- Slovo
def slovo(lmdir, outdir=ROOT):
    recs = sorted(X.statuses(lmdir).values(), key=lambda r: r["key"]); load = lambda r: X.load(os.path.join(lmdir, r["key"] + ".npz"))
    row = lambda r: {"recording_id": os.path.splitext(r["file"])[0], "signer_id": protect.identity("slovo", r["signer"]), "sign_language": "rsl", "label_original": r["label_original"], "environment": "own phone or webcam at home (crowdsourced)",
                     "provenance": {"zip_url": r["zip_url"], "zip_member": r["zip_member"], "sha256": r.get("sha256"), "version": "slovo.zip (2023)"}}
    return assemble("slovo", "sber-by-sa", recs, load, outdir, "slovo-train-candidates", row, "negative")


# ---------------------------------------------------------------- FSBoard dmk_v3
def fsboard(lmdir, outdir=ROOT):
    recs = sorted(X.statuses(lmdir).values(), key=lambda r: r["key"]); load = lambda r: X.load(os.path.join(lmdir, r["key"] + ".npz"))
    row = lambda r: {"recording_id": os.path.splitext(r["file"])[0], "signer_id": protect.identity("fsboard-dmk-v3", r["signer"]), "session_id": "_".join(r["file"].split("_")[:4]), "kind": "segment", "sign_language": "ase", "label_original": r["label_original"], "environment": "phone selfie, portrait",
                     "segment": {"start_s": r["window_start"], "end_s": round(r["window_start"] + r["window_dur"], 3)}, "duration_s": r["window_dur"], "provenance": {"url": f"{plans.FSB}/video_clips/dmk_v3-train/{r['file']}", "sha256": r.get("sha256"), "version": "dmk_v3"}}
    return assemble("fsboard-dmk-v3", "cc-by-4.0", recs, load, outdir, "fsboard-dmk-train", row, "negative")


# ---------------------------------------------------------------- SWL-LSE
def swl(lmdir, outdir=ROOT):
    recs = sorted(X.statuses(lmdir).values(), key=lambda r: r["key"]); load = lambda r: X.load(os.path.join(lmdir, r["key"] + ".npz"))
    row = lambda r: {"recording_id": r["recording"], "signer_id": "swl-lse:" + r["signer"], "session_id": r["session"], "kind": "landmarks", "sign_language": "ssp", "label_original": r["label_original"], "fps": None, "width": None, "height": None,
                     "environment": "studio reference recording" if r["signer"] == "reference" else "own webcam or phone (crowdsourced)",
                     "provenance": {"zip_url": URL_SWL, "zip_member": f"MEDIAPIPE/{r['recording']}.pkl", "sha256": r.get("sha256"), "version": "zenodo 13691887", "publisher_split": r["publisher_split"], "image_shape": "square, measured from the landmarks", "timebase": "assumed 30 fps"}}
    return assemble("swl-lse", "cc-by-4.0", recs, load, outdir, "swl-lse-train", row, "negative")


# ---------------------------------------------------------------- Studio Galt mocap archive
SLMA_URL = "https://github.com/StudioGalt/Sign-Language-Mocap-Archive/releases/download/2026-12-01/SLMA-2026-12-01-json.zip"
SLMA_SHA, SLMA_BASE = "5c775c941d31710fcccaa69743451b94ff0de09641a398615f3465cef61aaff3", "SLMA 2026-12-01 JSON poses (web and ML)/"


def _slma_one(job):
    import hashlib
    from . import mocap
    zpath, entry, views, lmdir = job; raw = zipfile.ZipFile(zpath).read(SLMA_BASE + entry["file"]); out = []
    for v in views:
        rid = f"{entry['id']}#v{v}"; key = f"slma/{re.sub('[^A-Za-z0-9]+', '_', entry['id'])}/v{v}"
        rec = {"key": key, "recording": rid, "sign": entry["group"], "signer": "sg1", "entry": entry, "view": v, "sha256": hashlib.sha256(raw + str(v).encode()).hexdigest(), "source_sha256": hashlib.sha256(raw).hexdigest()}
        try:
            d = json.loads(raw); w, h, res, info = mocap.render(d, v); rec.update(info, status="ok", width=w, height=h, published_fps=d["fps"], bones=len(d["bones"]), duration=info["frames"] / X.FPS); X.save(os.path.join(lmdir, key + ".npz"), w, h, res)
        except ValueError as e: rec.update(status="error", reason=str(e))
        out.append(rec)
    return out


def slma_process(zpath, lmdir, views=(0,), workers=4):
    from multiprocessing import get_context
    z = zipfile.ZipFile(zpath); idx = list(csv.DictReader(io.StringIO(z.read(SLMA_BASE + "index.csv").decode()))); os.makedirs(lmdir, exist_ok=True); t = time.time()
    with get_context("spawn").Pool(workers) as p: recs = [r for x in p.imap(_slma_one, [(zpath, e, views, lmdir) for e in idx], chunksize=16) for r in x]
    with open(os.path.join(lmdir, "status-slma.jsonl"), "w") as f: f.writelines(json.dumps(r) + "\n" for r in recs)
    print(len(idx), "motions,", len(recs), "views,", sum(r["status"] != "ok" for r in recs), "failed,", round(time.time() - t), "s")


def slma(lmdir, outdir=ROOT, classes=None):
    recs = sorted(X.statuses(lmdir).values(), key=lambda r: r["key"]); load = lambda r: X.load(os.path.join(lmdir, r["key"] + ".npz"))
    names = {norm(c): c for c in classes or []}; variants = {}
    for r in recs: variants.setdefault(norm(r["entry"]["group"]), set()).add(r["entry"]["id"])

    def row(r):
        e = r["entry"]; k = norm(e["group"]); fs = e["section"] == "Fingerspelling"; hit = None if fs else names.get(k); one = len(variants[k]) == 1
        return {"recording_id": r["recording"], "signer_id": "slma:sg1", "session_id": e["date"], "kind": "synthetic", "synthetic": True, "sign_language": "ase", "label_original": e["name"], "gloss": e["group"], "label_normalised": hit if one else None,
                "mapping_status": "candidate" if hit and one else "ambiguous" if hit else "none", "fps": r.get("published_fps"), "width": r.get("width"), "height": r.get("height"), "environment": "motion capture studio, virtual camera",
                "provenance": {"zip_url": SLMA_URL, "zip_member": SLMA_BASE + e["file"], "sha256": r["source_sha256"], "version": "2026-12-01", "camera": r["view"], "timebase": r.get("timebase")}}
    return assemble("slma", "cc0-1.0", recs, load, outdir, "slma-synthetic", row, "training")
