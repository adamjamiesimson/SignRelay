"""Quality findings on extracted clips. Findings are recorded as flags; nothing is deleted.

EXCLUDE flags make a clip ineligible for training and put it in the exclusion manifest with its reason. REVIEW flags stay
eligible and are listed for a person to look at.
"""
import collections, os

import numpy as np

from . import extract as X, hands as H

EXCLUDE = {"decode_error": "could not be read or tracked", "no_hands": "no hand in any frame", "few_hand_frames": "fewer than 5 frames show a hand",
           "duplicate_file": "same bytes as another clip in the set", "duplicate_motion": "same movement as another clip of the same signer to within tracking noise", "label_conflict": "same movement published under two different labels"}
REVIEW = {"very_short": "under 0.5 s", "very_long": "over 12 s", "starts_moving": "a hand is already moving in the first frame: the start may be cut", "ends_moving": "a hand is still moving in the last frame: the end may be cut",
          "hands_rarely_seen": "a hand is visible in under 30 % of the frames", "body_incomplete": "shoulders, elbows or wrists missing in over half of the frames", "label_flips": "MediaPipe's left/right label disagrees with the resolved hand in over 20 % of frames",
          "identity_uncertain": "left and right could not be told apart from the body", "low_frame_rate": "source under 20 fps", "low_resolution": "shorter side under 240 px", "near_identical_people": "same movement under two signer ids"}
MOVING = 1.2          # shoulder widths per second


def flags(rec, seq=None):
    if rec.get("status") != "ok": return ["decode_error"]
    f, d = [], rec["frames"] / X.FPS
    if rec["hand_frames"] == 0: return ["no_hands"]
    if rec["hand_frames"] < 5: f.append("few_hand_frames")
    if d < .5: f.append("very_short")
    if d > 12: f.append("very_long")
    if rec["hand_visibility"] < .3: f.append("hands_rarely_seen")
    if rec["upper_body_completeness"] < .5: f.append("body_incomplete")
    if any(a is not None and a < .8 for a in rec["label_agreement"]): f.append("label_flips")
    if "label" in rec["identity_basis"]: f.append("identity_uncertain")
    if rec.get("fps") and rec["fps"] < 20: f.append("low_frame_rate")
    if rec.get("width") and min(rec["width"], rec["height"]) < 240: f.append("low_resolution")
    if seq is not None and len(seq["hands"]) > 3:
        sp = H.relations(seq["hands"], seq["pose"], seq["ts_ms"])["wrist_speed"]
        edge = lambda a: bool(np.isfinite(a).any() and np.nanmax(a) > MOVING)
        if edge(sp[1:3]): f.append("starts_moving")
        if edge(sp[-2:]): f.append("ends_moving")
    return f


def signature(seq, n=16):
    """Position of both hands' wrist and fingertips over the signing part, in shoulder widths, resampled to n steps. NaN = not seen."""
    h, p = seq["hands"][:, :, (0, 4, 8, 12, 16, 20), :2], seq["pose"][:, 11:13, :2]; t = np.nonzero(np.isfinite(h[:, :, 0, 0]).any(1))[0]
    if len(t) < 5 or not np.isfinite(p).any(): return None
    c = np.nanmedian(p.mean(1), 0); w = np.nanmedian(np.hypot(*(p[:, 0] - p[:, 1]).T))
    if not np.isfinite(w) or w < 1e-3: return None
    return ((h[np.round(np.linspace(t[0], t[-1], n)).astype(int)] - c) / w).reshape(-1).astype(np.float32)


def near_duplicates(sigs, limit=.015, missing=.1):
    """Pairs (i, j) whose mean distance over shared points is under `limit` shoulder widths and whose visible points agree."""
    idx = [i for i, s in enumerate(sigs) if s is not None]
    if len(idx) < 2: return []
    S = np.stack([sigs[i] for i in idx]); ok = np.isfinite(S); Z = np.where(ok, S, 0); out = []
    for a in range(len(idx) - 1):
        both = ok[a] & ok[a + 1:]; n = both.sum(1); d = (np.abs(Z[a] - Z[a + 1:]) * both).sum(1) / np.maximum(n, 1); differ = (ok[a] ^ ok[a + 1:]).mean(1)
        for b in np.nonzero((d < limit) & (differ < missing) & (n > 40))[0]: out.append((idx[a], idx[a + 1 + b], round(float(d[b]), 4)))
    return out


def audit(recs, load):
    """recs: status rows. load(rec) -> sequence dict or None. Returns ({key: flags}, near-duplicate pairs)."""
    out, sigs, seen = {}, [], {}
    for r in recs:
        seq = load(r) if r.get("status") == "ok" else None; out[r["key"]] = flags(r, seq); sigs.append(signature(seq) if seq is not None else None)
        sha = r.get("sha256")
        if sha and sha in seen: out[r["key"]].append("duplicate_file")
        elif sha: seen[sha] = r["key"]
    pairs = []
    for i, j, d in near_duplicates(sigs):
        a, b = recs[i], recs[j]; pairs.append({"a": a["key"], "b": b["key"], "distance": d})
        if "duplicate_file" in out[b["key"]]: continue
        if a["signer"] != b["signer"]: tag = "near_identical_people"
        elif a.get("label_original", a["sign"]) != b.get("label_original", b["sign"]): tag = "label_conflict"
        else: tag = "duplicate_motion"
        for r in ((b,) if tag == "duplicate_motion" else (a, b)):
            if tag not in out[r["key"]]: out[r["key"]].append(tag)
    return out, pairs


def balance(rows, field):
    """How uneven a field is: count, largest share, and the number of values that hold half of all clips."""
    c = collections.Counter(r[field] for r in rows if r.get(field) is not None); n = sum(c.values())
    if not n: return {"values": 0}
    half, k = 0, 0
    for _, v in c.most_common():
        half += v; k += 1
        if half * 2 >= n: break
    return {"values": len(c), "largest_share": round(c.most_common(1)[0][1] / n, 4), "values_holding_half": k, "median_clips": int(np.median(list(c.values()))), "min_clips": min(c.values()), "max_clips": max(c.values())}


def report(rows, pairs, name):
    """Plain summary of a finished manifest (dict; the CLI writes it as JSON and Markdown)."""
    ok = [r for r in rows if r["split"] != "excluded"]; f = collections.Counter(x for r in rows for x in r["flags"]); q = lambda k: [r[k] for r in ok if r[k] is not None]
    med = lambda k: round(float(np.median(q(k))), 3) if q(k) else None
    return {"dataset": name, "clips": len(rows), "usable": len(ok), "excluded": len(rows) - len(ok), "flags": {k: {"clips": v, "effect": "excluded" if k in EXCLUDE else "review", "meaning": {**EXCLUDE, **REVIEW}[k]} for k, v in f.most_common()},
            "near_duplicate_pairs": len(pairs), "signers": balance(ok, "signer_id"), "labels": balance(ok, "label_original"), "two_handed_clips": sum(r["hand_count"] == 2 for r in ok), "median_duration_s": med("duration_s"), "median_hand_visibility": med("hand_visibility"),
            "median_landmark_completeness": med("landmark_completeness"), "orientation": dict(collections.Counter("portrait" if r["height"] > r["width"] else "landscape" if r["width"] > r["height"] else "square" for r in ok if r["width"])),
            "source_fps": dict(collections.Counter(str(round(r["fps"])) for r in ok if r["fps"]).most_common(6))}


def write_exclusions(path, rows):
    from . import manifest
    return manifest.write(path, [{"dataset_id": r["dataset_id"], "recording_id": r["recording_id"], "signer_id": r["signer_id"], "label_original": r["label_original"], "reasons": [x for x in r["flags"] if x in EXCLUDE] or [r["training_reason"]]} for r in rows if r["split"] == "excluded"])
