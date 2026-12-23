"""Leakage protection: who and what every earlier sprint has used, and what is held back.

  python -m signdata check PLAN.json --purpose train                    is anything here a test recording, a test signer or reserved?
  python -m signdata check PLAN.json --purpose test --model v4-l        has this model been trained on any of these recordings or people?

Identity rules
  * PopSign v2.1 and FSBoard use one set of signer codes (82 codes shared, 0.2 expected by chance; the publisher's splits agree
    for all of them). They share the namespace "google".
  * PopSign v1.0 participants are translated by the crosswalk in protection/popsign-v1-crosswalk.json.
  * ASL Citizen and WLASL codes appear only as hashes. Whether anyone in them also signs for PopSign is not known.
"""
import functools, hashlib, json, os, re

from . import ROOT, manifest

DIR = os.path.join(ROOT, "protection")
GOOGLE = {"popsign-v2.1", "fsboard-daun-v3", "fsboard-dmk-v3"}
HASHED = {"asl-citizen", "wlasl"}
h = lambda *s, n=16: hashlib.sha256("|".join(s).encode()).hexdigest()[:n]
_load = functools.lru_cache(None)(lambda f: json.load(open(os.path.join(DIR, f))))


@functools.lru_cache(None)
def ledger():
    return manifest.read(os.path.join(DIR, "ledger.jsonl.gz"))


def uses(): return _load("uses.json")
def reserve(): return _load("reserve.json")


def identity(dataset, signer):
    s = str(signer)
    if re.fullmatch(r"[a-z0-9-]+:.+", s): return s
    if dataset in GOOGLE: return "google:" + s
    if dataset == "popsign-v1.0":
        s = re.sub(r"^(gtsignstudy|popsign-)?(4a\.)?", "", s); m = _load("popsign-v1-crosswalk.json")["map"].get(s)
        return "google:" + m if m else "popsign-v1:" + s
    return f"{dataset}:{h(dataset, s, n=10)}" if dataset in HASHED | {"slovo"} else f"{dataset}:{s}"


def recording_id(dataset, r):
    if r.get("recording_id"): return r["recording_id"]
    f = r.get("zip_member") if dataset == "asl-citizen" and r.get("zip_member") else r["file"]
    stem = os.path.splitext(os.path.basename(f).replace(" ", "_"))[0]
    return h(dataset, stem) if dataset in HASHED else stem


def slovo_exposed_users(rows):
    """Publisher user ids in Slovo that any earlier evaluation has used."""
    hit = {e["signer"] for e in ledger() if e["dataset"] == "slovo"}
    return {r["user_id"] for r in rows if identity("slovo", r["user_id"]) in hit}


TESTS = ("test", "personalisation", "personalisation-dev")


def check(rows, purpose, model=None, led=None, use=None, held=None):
    """rows: plan rows or manifest rows. Returns a list of {level, rule, recording, signer, uses}; level error or warning.

    purpose train: error for a recording in any live test, development or personalisation set, a signer of a live test set, or a
                   reserved recording or signer. Finished sets (uses.json: live false) give a warning: the trained model may
                   never be scored on them again, which purpose test enforces once the model is registered in uses.json.
    purpose test:  error if `model` was trained on the recording or on the signer; warning if the recording or the signer has
                   been scored before, so the result is not a first look.
    """
    led, use, held = led if led is not None else ledger(), use or uses(), held or reserve(); out = []
    rec = {(e["dataset"], e["recording"]): e["uses"] for e in led}; people = {}
    for e in led:
        for u in e["uses"]: people.setdefault(e["signer"], set()).add(u)
    hs, hr = {s for x in held["signers"] for s in x["ids"]}, {(x["dataset"], r) for x in held["recordings"] for r in x["ids"]}
    whole = {x["dataset"]: x["reason"] for x in held["datasets"]}
    if purpose == "test" and model and model not in {m for u in use.values() for m in u["models"]}: raise ValueError(f"no training record for model {model!r}")
    for r in rows:
        d = r.get("dataset_id") or r.get("dataset") or "popsign-v2.1"; rid = recording_id(d, r); who = r.get("signer_id") or identity(d, r["signer"])
        add = lambda level, rule, u=(): out.append({"level": level, "rule": rule, "dataset": d, "recording": rid, "signer": who, "uses": sorted(u)})
        ru, pu = rec.get((d, rid), []), people.get(who, set())
        if purpose == "train":
            live = lambda us, roles: [x for x in us if use[x]["role"] in roles and use[x].get("live", True)]
            done = lambda us, roles: [x for x in us if use[x]["role"] in roles and not use[x].get("live", True)]
            if u := live(ru, TESTS + ("development",)): add("error", "recording belongs to an evaluation or development set", u)
            elif u := done(ru, TESTS + ("development",)): add("warning", "recording was in a finished evaluation or development set", u)
            if u := live(pu, ("test",)): add("error", "signer is in a test set", u)
            elif u := live(pu, ("development", "personalisation", "personalisation-dev")): add("warning", "signer is in a development or personalisation set", u)
            elif u := done(pu, ("test",)): add("warning", "signer was in a finished test set", u)
            if who in hs: add("error", "signer is reserved")
            if (d, rid) in hr: add("error", "recording is reserved")
            if d in whole: add("error", "dataset is reserved: " + whole[d])
        else:
            trained = lambda us: [x for x in us if model in use[x]["models"]]
            if u := trained(ru): add("error", f"{model} was trained on this recording", u)
            elif u := trained(pu): add("error", f"{model} was trained on this signer", u)
            if u := [x for x in ru if use[x]["role"] != "train"]: add("warning", "recording has been scored before", u)
            elif u := [x for x in pu if use[x]["role"] in TESTS]: add("warning", "signer has been scored before", u)
    return out


def summary(found, n):
    c = {}
    for f in found: k = (f["level"], f["rule"]); c.setdefault(k, [set(), set()]); c[k][0].add((f["dataset"], f["recording"])); c[k][1].add(f["signer"])
    lines = [f"{lv.upper():8}{rule}: {len(r)} of {n} recordings, {len(s)} signers" for (lv, rule), (r, s) in sorted(c.items())]
    return lines or [f"no conflict in {n} recordings"]
