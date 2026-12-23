"""The standard manifest: one JSON object per clip, JSON Lines (.jsonl or .jsonl.gz). Unknown values are null, never guessed."""
import gzip, hashlib, io, json, os

KINDS = ("video", "landmarks", "keypoints", "segment", "continuous", "synthetic")
SPLITS = ("training", "development", "final_test", "cross_dataset", "personalisation", "negative", "reserved", "excluded")
MAPPING = ("verified", "candidate", "ambiguous", "none")
# field: (types, required to be non-null, meaning)
FIELDS = {
    "dataset_id": (str, True, "id in registry/datasets.jsonl"),
    "recording_id": (str, True, "stable id of the source recording inside its dataset"),
    "signer_id": (str, True, "pseudonym '<namespace>:<code>'; the same person has the same id across datasets where that is known"),
    "session_id": (str, False, "recording session, when the source allows it to be told"),
    "kind": (str, True, "/".join(KINDS)),
    "sign_language": (str, True, "ISO 639-3 code, e.g. ase, rsl"),
    "label_original": (str, False, "label exactly as published"),
    "label_normalised": (str, False, "SignRelay class, only for mapping_status verified or candidate"),
    "gloss": (str, False, "gloss as published, when it differs from the label"),
    "mapping_status": (str, True, "/".join(MAPPING)),
    "segment": (dict, False, "{start_s, end_s} inside the source recording"),
    "duration_s": ((int, float), False, "seconds"),
    "fps": ((int, float), False, "source frame rate"),
    "width": (int, False, "source pixels after rotation"),
    "height": (int, False, "source pixels after rotation"),
    "hand_visibility": ((int, float), False, "share of analysed frames with any hand"),
    "two_hand_fraction": ((int, float), False, "share of hand-visible frames with both hands"),
    "hand_count": (int, False, "0, 1 or 2 hands seen for a meaningful share of the clip (observed, not linguistic)"),
    "landmark_completeness": ((int, float), False, "share of shoulder, elbow and wrist points seen"),
    "environment": (str, False, "phone, webcam, studio, broadcast, mocap, ..."),
    "licence_id": (str, True, "id in registry/licences.json"),
    "licence_track": (str, True, "L shippable with attribution, SA share-alike (owner decides), R research only, none"),
    "provenance": (dict, True, "{url | zip_url+zip_member | file, sha256, version}"),
    "landmarks": (str, False, "path of the landmark file relative to SIGNDATA_HOME"),
    "training_eligible": (bool, True, "licence, quality and protection all allow training"),
    "training_reason": (str, True, "why, or why not"),
    "evaluation_eligible": (bool, True, "no known training exposure of this recording or signer"),
    "evaluation_reason": (str, True, "why, or why not"),
    "split": (str, True, "/".join(SPLITS)),
    "synthetic": (bool, True, "True for rendered or motion-capture-derived landmarks"),
    "flags": (list, True, "quality findings; see signdata/quality.py"),
}
ENUM = {"kind": KINDS, "split": SPLITS, "mapping_status": MAPPING}


def row(**k):
    """A full row with nulls for what is unknown."""
    unknown = set(k) - set(FIELDS)
    if unknown: raise ValueError(f"unknown fields: {sorted(unknown)}")
    return {f: k.get(f, [] if f == "flags" else False if f == "synthetic" else None) for f in FIELDS}


def problems(r):
    out = [f"unknown field {f}" for f in r if f not in FIELDS]
    for f, (types, need, _) in FIELDS.items():
        v = r.get(f)
        if v is None: out += [f"{f} is missing"] if need else []
        elif not isinstance(v, types) or (isinstance(v, bool) and types is not bool): out.append(f"{f} has type {type(v).__name__}")
        elif f in ENUM and v not in ENUM[f]: out.append(f"{f}={v!r} is not allowed")
    if r.get("training_eligible") and r.get("split") not in ("training", "negative"): out.append("training_eligible outside a training split")
    if r.get("label_normalised") and r.get("mapping_status") not in ("verified", "candidate"): out.append("label_normalised needs a verified or candidate mapping")
    if r.get("signer_id") and ":" not in r["signer_id"]: out.append("signer_id has no namespace")
    return out


def validate(rows):
    seen, bad = set(), []
    for i, r in enumerate(rows):
        bad += [f"row {i}: {p}" for p in problems(r)]
        s = r.get("segment") or {}; k = (r.get("dataset_id"), r.get("recording_id"), s.get("start_s"), r.get("kind"))
        if k in seen: bad.append(f"row {i}: duplicate of {k}")
        seen.add(k)
    return bad


def write(path, rows):
    """Byte-identical output for identical rows (no gzip timestamp), so files can be compared by hash."""
    os.makedirs(os.path.dirname(os.path.abspath(path)), exist_ok=True)
    data = "".join(json.dumps(r, ensure_ascii=False, separators=(",", ":")) + "\n" for r in rows).encode()
    if path.endswith(".gz"):
        b = io.BytesIO()
        with gzip.GzipFile(filename="", fileobj=b, mode="wb", mtime=0, compresslevel=9) as f: f.write(data)
        data_out = b.getvalue()
    else: data_out = data
    with open(path + ".tmp", "wb") as f: f.write(data_out)
    os.replace(path + ".tmp", path)
    return hashlib.sha256(data).hexdigest()


def read(path):
    with (gzip.open if path.endswith(".gz") else open)(path, "rt", encoding="utf-8") as f: return [json.loads(x) for x in f if x.strip()]
