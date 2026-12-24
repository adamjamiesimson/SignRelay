"""Sprint 02 external evaluation plans (no training use).

H3-aslc-train  ASL Citizen *train-split* signers, never used by V3.0/V3.1. Evaluation only, aggregate results
               only (Microsoft Research licence: non-commercial research, no redistribution).
SL-noevent     Slovo `no_event` clips: ordinary non-signing people at webcams and phones (CC BY-SA variant).
               Split by user into calibration and test halves. Never used to train weights.

  python plan_external.py DATA_DIR   (expects DATA_DIR/aslc/ASL_Citizen_splits_*.csv, DATA_DIR/slovo/annotations.csv)
"""
import collections, csv, hashlib, json, os, re, sys

HERE = os.path.dirname(os.path.abspath(__file__))
sha = lambda s: hashlib.sha256(s.encode()).hexdigest()
norm = lambda s: re.sub("[^A-Z]", "", s.upper())

def gloss_map(csvs, classes, signs):
    """One-to-one name matches: a gloss with a single ASL Citizen variant and a single V3 class of that name."""
    glosses = sorted({r["Gloss"] for f in csvs for r in csv.DictReader(open(f))})
    var = collections.defaultdict(list)
    for g in glosses: var[norm(re.sub(r"\d+$", "", g))].append(g)
    names = {norm(c): c for c in classes}
    known = {g[0]: names[k] for k, g in var.items() if k in names and len(g) == 1}
    blocked = set(names) | {norm(s) for s in signs}
    return known, sorted(x for k, g in var.items() if k not in blocked for x in g)

if __name__ == "__main__":
    D = sys.argv[1]
    classes = json.load(open(f"{HERE}/../vocabulary/classes-v3.0.json")); classes = classes["classes"] if isinstance(classes, dict) else classes
    classes = [c if isinstance(c, str) else c.get("label") or c.get("class") or c.get("name") for c in classes]
    signs = json.load(open(f"{HERE}/../vocabulary/popsign_signs.json"))
    f = {s: f"{D}/aslc/ASL_Citizen_splits_{s}.csv" for s in ("train", "val", "test")}
    known, oov = gloss_map(f.values(), classes, signs)
    train = list(csv.DictReader(open(f["train"])))
    inv = {}
    for s in signs: inv.setdefault(norm(s), s)
    merged = {"DAD": "dad", "MOM": "mom", "HELLO": "hello", "TEDDYBEAR": "teddybear", "COUCH": "couch", "RABBIT": "rabbit", "ROCK": "rock", "CAT": "cat", "TOILET": "toilet"}
    row = lambda r, sign, role: {"split": "aslc_h3", "sign": sign, "file": r["Video file"].replace(" ", "_"), "signer": r["Participant ID"],
                                 "aslc_gloss": r["Gloss"], "role": role, "zip_member": "ASL_Citizen/videos/" + r["Video file"]}
    by = collections.defaultdict(list)
    for r in train: by[r["Gloss"]].append(r)
    pick = lambda g, n: [min(v, key=lambda r: sha("s02-aslc|" + r["Video file"])) for _, v in sorted(
        {p: [r for r in by[g] if r["Participant ID"] == p] for p in {r["Participant ID"] for r in by[g]}}.items(),
        key=lambda kv: sha(f"s02|{g}|{kv[0]}"))[:n]]
    rows = [row(r, merged.get(norm(c), inv.get(norm(c))), "known") for g, c in sorted(known.items()) for r in pick(g, 4)]
    o = sorted(oov, key=lambda g: sha("s02-oov|" + g))[:400]
    rows += [row(r, "__oov__", "unknown") for g in sorted(o) for r in pick(g, 1)]
    # Already exposed by V3.1's holdout-2: ASL Citizen *validation-split* signers, for diagnosing the webcam gap only.
    train = list(csv.DictReader(open(f["val"]))); by.clear()
    for r in train: by[r["Gloss"]].append(r)
    dv = [dict(row(r, merged.get(norm(c), inv.get(norm(c))), "known"), split="aslc_dev") for g, c in sorted(known.items()) for r in pick(g, 2)]
    dv += [dict(row(r, "__oov__", "unknown"), split="aslc_dev") for g in sorted(o[:150]) for r in pick(g, 1)]
    ne = [r for r in csv.DictReader(open(f"{D}/slovo/annotations.csv"), delimiter="\t") if r["text"] == "no_event"]
    users = sorted({r["user_id"] for r in ne}, key=lambda u: sha("s02-noevent|" + u)); cal, n = set(), [0, 0]
    for u in users:  # greedy: each user, in hash order, joins the half with fewer clips
        k = sum(r["user_id"] == u for r in ne); half = int(n[1] < n[0]); n[half] += k
        if half == 0: cal.add(u)
    sl = [{"split": "ne_cal" if r["user_id"] in cal else "ne_test", "sign": "__noevent__", "file": r["attachment_id"] + ".mp4", "signer": r["user_id"],
           "role": "ordinary_motion", "zip_url": "slovo", "zip_member": ("train/" if r["train"] == "True" else "test/") + r["attachment_id"] + ".mp4"} for r in ne]
    for n, rr in (("H3-aslc-train", rows), ("SL-noevent", sl), ("AD-aslc-val", sorted(dv, key=lambda r: sha(r["file"])))):
        json.dump(rr, open(f"{D}/popsign/plan-{n}.json", "w"))
        print(n, len(rr), dict(collections.Counter((r["split"], r["role"]) for r in rr)), len({r["signer"] for r in rr}), "signers", sha("\n".join(r["file"] for r in rr)))
