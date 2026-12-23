"""What each source offers for the 523 SignRelay classes, and what new vocabulary exists.

A shared English word is only ever a *candidate*: ASL has several signs for many words, and one sign serves several words. Status:
  verified    the class was defined from this source (PopSign, under engine-v3/vocabulary/policy.json)
  candidate   one variant in the source has the class's name. A fluent signer has to confirm that it is the same sign
  ambiguous   the source has several variants under that name: someone has to choose
Nothing here merges classes. Original labels stay in the manifests.
"""
import collections, csv, json, os, re

from . import REPO, data_home

norm = lambda s: re.sub("[^A-Z]", "", s.upper())
base = lambda g: norm(re.sub(r"\d+$", "", g))
ENOUGH_CLIPS, ENOUGH_SIGNERS = 200, 30


def policy(): return json.load(open(os.path.join(REPO, "engine-v3", "vocabulary", "policy.json")))


def popsign_class(sign, pol):
    for name, group in pol["merges"].items():
        if sign in group: return name
    return {"thankyou": "THANK-YOU"}.get(sign, sign.upper())


def status(n): return "none" if not n else "candidate" if n == 1 else "ambiguous"


def coverage(classes, index, aslc, slma, pol):
    """index: PopSign rows; aslc: {gloss: (train clips, train signers)}; slma: manifest rows, view 0. Returns (rows, new words)."""
    names = {norm(c): c for c in classes}; held = {s for g in pol["unknown_signs"].values() for s in g}; P = collections.defaultdict(lambda: [0, set(), set()])
    for r in index:
        if r["sign"] in held: continue
        p = P[norm(popsign_class(r["sign"], pol))]; p[2].add(r["sign"])
        if r["split"] == "train": p[0] += 1; p[1].add(r["signer"])
    A, S = collections.defaultdict(list), collections.defaultdict(list)
    for g in aslc: A[base(g)].append(g)
    for r in slma: S[norm(r["gloss"])].append(r)
    unsure = {norm(popsign_class(s, pol)): sorted(g) for g in pol["merge_candidates_resolved_on_validation_only"] for s in g}; rows = []
    for k, c in sorted(names.items(), key=lambda x: x[1]):
        n, who, dirs = P[k]; a, s = A.get(k, []), S.get(k, []); two = [r["hand_count"] == 2 for r in s if r["split"] != "excluded"]; notes = []
        if unsure.get(k): notes.append("PopSign prompt words may share a sign: " + "/".join(unsure[k]))
        if status(len(a)) == "ambiguous": notes.append(f"{len(a)} ASL Citizen variants")
        if status(len(s)) == "ambiguous": notes.append(f"{len(s)} mocap variants")
        rows.append({"class": c, "popsign_folders": "/".join(sorted(dirs)), "popsign_train_clips": n, "popsign_train_signers": len(who), "aslc_status": status(len(a)), "aslc_train_clips": sum(aslc[g][0] for g in a), "aslc_train_signers": max([aslc[g][1] for g in a], default=0),
                     "mocap_status": status(len(s)), "mocap_clips": len(s), "mocap_two_handed": "" if not two else "yes" if all(two) else "no" if not any(two) else "varies", "enough_popsign": n >= ENOUGH_CLIPS and len(who) >= ENOUGH_SIGNERS,
                     "needs_signer_review": bool(a or s or unsure.get(k)), "notes": "; ".join(notes)})
    heldn = {norm(s) for s in held}
    new = [{"word": S[k][0]["gloss"], "mocap_variants": len(S[k]), "also_in_asl_citizen": k in A, "held_unknown_sign": k in heldn} for k in sorted(S) if k and k not in names and S[k][0]["provenance"]["zip_member"].find("/Fingerspelling/") < 0]
    return rows, new, {"asl_citizen_words_not_in_classes": len([k for k in A if k not in names]), "in_both": len([k for k in A if k not in names and k in S])}


def main(index, aslc_dir, out):
    from . import cli, manifest
    count = collections.defaultdict(lambda: [0, set()])
    for sp in ("train", "val", "test"):
        f = next(os.path.join(aslc_dir, n) for n in (f"{sp}.csv", f"ASL_Citizen_splits_{sp}.csv") if os.path.exists(os.path.join(aslc_dir, n)))
        for r in csv.DictReader(open(f)):
            e = count[r["Gloss"]]
            if sp == "train": e[0] += 1; e[1].add(r["Participant ID"])
    slma = [r for r in manifest.read(os.path.join(out, "manifests", "slma-synthetic.jsonl.gz")) if r["recording_id"].endswith("#v0")]; C = cli.classes()
    rows, new, more = coverage(C, json.load(open(index)), {g: (n, len(s)) for g, (n, s) in count.items()}, slma, policy())
    d = os.path.join(out, "reports"); os.makedirs(d, exist_ok=True)
    for name, rr in (("vocabulary-coverage.csv", rows), ("vocabulary-new-words.csv", new)):
        with open(os.path.join(d, name), "w", newline="") as f: w = csv.DictWriter(f, list(rr[0]), lineterminator="\n"); w.writeheader(); w.writerows(rr)
    n = lambda f: sum(map(f, rows)); st = lambda k: dict(collections.Counter(r[k] for r in rows))
    s = {"classes": len(rows), "enough_popsign_training": n(lambda r: r["enough_popsign"]), "thin_popsign_training": [r["class"] for r in rows if not r["enough_popsign"]], "threshold": {"clips": ENOUGH_CLIPS, "signers": ENOUGH_SIGNERS}, "asl_citizen": st("aslc_status"), "mocap": st("mocap_status"),
         "classes_with_any_additional_source": n(lambda r: r["aslc_status"] != "none" or r["mocap_status"] != "none"), "classes_with_no_additional_source": [r["class"] for r in rows if r["aslc_status"] == r["mocap_status"] == "none"],
         "mocap_two_handed": st("mocap_two_handed"), "needs_signer_review": n(lambda r: r["needs_signer_review"]), "new_words_in_mocap": len(new), "new_words_in_mocap_and_asl_citizen": sum(r["also_in_asl_citizen"] for r in new), **more}
    s["reachable_words"] = len(rows) + len({norm(r["word"]) for r in new}) + s["asl_citizen_words_not_in_classes"] - s["in_both"]
    json.dump(s, open(os.path.join(d, "vocabulary.json"), "w"), indent=1); print(json.dumps({k: v for k, v in s.items() if not isinstance(v, list)}, indent=1)); print("thin:", len(s["thin_popsign_training"]), "no additional source:", len(s["classes_with_no_additional_source"]))
