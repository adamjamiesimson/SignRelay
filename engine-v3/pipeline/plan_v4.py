"""Sprint 05 (V4) extraction plans and evaluation registration. Deterministic: sha256 order only, no model output is read.

  python plan_v4.py DATA_DIR WLASL_v0.3.json WLASL_samples.json FLORES_DIR ADAPT_PLAN_DIR

Writes DATA_DIR/v4/plans/*.json and prints counts and file-list hashes, which are committed in vocabulary/holdout-4.json.
ASL Citizen and WLASL allow non-commercial / academic use only: anything built from them stays local, except aggregate results.
"""
import collections, csv, glob, hashlib, json, os, re, sys
from labels import load_policy, build
from plan import tranche
from plan_external import gloss_map, norm

HERE = os.path.dirname(os.path.abspath(__file__))
sha = lambda *s: hashlib.sha256("|".join(("v4",) + s).encode()).hexdigest()
FLORES = "https://huggingface.co/datasets/facebook/2M-Flores-ASL/resolve/main/data"
WL = "https://huggingface.co/datasets/Voxel51/WLASL/resolve/main/"
FS = "https://signdata.cc.gatech.edu/data/fsboard/daun_v3"
TWOWAY = {"dad": "DAD", "mom": "MOM", "hello": "HELLO", "teddybear": "TEDDY-BEAR", "couch": "COUCH", "rabbit": "RABBIT", "rock": "ROCK", "cat": "CAT", "toilet": "TOILET"}

def main(D, wl_ann, wl_samples, flores, adapt):
    signs = json.load(open(f"{HERE}/../vocabulary/popsign_signs.json")); policy = load_policy()
    classes, mapping = build(signs, policy)
    reserved = {norm(s) for g in ("calibration_only", "test_only_never_seen") for s in policy["unknown_signs"][g]}
    csvs = {s: f"{D}/aslc/ASL_Citizen_splits_{s}.csv" for s in ("train", "val", "test")}
    A = {s: list(csv.DictReader(open(f))) for s, f in csvs.items()}
    known, oov = gloss_map(csvs.values(), classes, signs)                 # the one-to-one map frozen at V3.0
    names = {norm(c): c for c in classes}
    base = lambda g: norm(re.sub(r"\d+$", "", g))
    # Unknown signs nobody may train on. First 400 test the final systems, next 150 calibrate thresholds.
    u = sorted((g for g in oov if base(g) not in reserved), key=lambda g: sha("oov", g)); u_test, u_dev = set(u[:400]), set(u[400:550])
    row = lambda r, split, role: {"split": split, "sign": r["Gloss"].replace("/", "_"), "file": r["Video file"].replace(" ", "_"), "signer": r["Participant ID"],
                                  "aslc_gloss": r["Gloss"], "role": role, "label": known.get(r["Gloss"]), "zip_member": "ASL_Citizen/videos/" + r["Video file"]}
    def per(rows, glosses, n_signers, n_each):
        by = collections.defaultdict(lambda: collections.defaultdict(list))
        for r in rows:
            if r["Gloss"] in glosses: by[r["Gloss"]][r["Participant ID"]].append(r)
        return [r for g in sorted(by) for p in sorted(by[g], key=lambda p: sha("s", g, p))[:n_signers] for r in sorted(by[g][p], key=lambda r: sha("f", r["Video file"]))[:n_each]]
    P = {}
    train = [r for r in A["train"] if r["Gloss"] not in u_test | u_dev and base(r["Gloss"]) not in reserved]
    named = lambda r: base(r["Gloss"]) in names
    P["aslc-train-named"] = sorted((row(r, "aslc_train", "named") for r in train if named(r)), key=lambda r: sha(r["file"]))
    P["aslc-train-rest"] = sorted((row(r, "aslc_train", "other") for r in train if not named(r)), key=lambda r: sha(r["file"]))
    P["aslc-dev"] = [row(r, "aslc_dev4", "known") for r in per(A["val"], known, 9, 2)] + [row(r, "aslc_dev4", "unknown") for r in per(A["val"], u_dev, 3, 1)]
    P["H4-aslc"] = [row(r, "aslc_h4", "known") for r in per(A["test"], known, 11, 1)] + [row(r, "aslc_h4", "unknown") for r in per(A["test"], u_test, 2, 1)]
    # PopSign: training rounds 0 and 1; test round 3+, minus every recording an earlier sprint or Adapt has planned.
    index = json.load(open(f"{D}/popsign/index.json"))
    have = {r["file"] for r in json.load(open(f"{D}/popsign/plan-E-hash.json"))[:7120]}
    P["pop-train"] = sorted((r for t in (0, 1) for r in tranche(index, "train", t, 0, 99) if r["file"] not in have), key=lambda r: sha(r["file"]))
    used = {r["file"] for f in glob.glob(f"{D}/popsign/plan-*test*.json") + glob.glob(f"{adapt}/plan-*.json") for r in json.load(open(f))}
    test = collections.defaultdict(list)
    for r in index:
        if r["split"] == "test" and r["file"] not in used: test[r["sign"], r["signer"]].append(r)
    P["H4-pop"] = [dict(min(v, key=lambda r: sha(r["file"])), split="pop_h4") for _, v in sorted(test.items())]
    P["adapt-dev2"] = [dict(r, split="adapt_dev2") for r in json.load(open(f"{adapt}/plan-dev2.json"))]
    # WLASL: never touched by this project. Labels are matched by name only, so an ASL variant can count as an error for every system.
    ann = {i["video_id"]: (g["gloss"], i) for g in json.load(open(wl_ann)) for i in g["instances"]}
    s = json.load(open(wl_samples)); s = s.get("samples", s); W, U = [], collections.defaultdict(list)
    for x in s:
        vid = os.path.basename(x["filepath"])[:-4]
        if vid not in ann: continue
        g, i = ann[vid]; r = {"split": "wlasl_h4", "sign": g.replace("/", "_"), "file": vid + ".mp4", "signer": f"w{i['signer_id']}", "url": WL + x["filepath"], "source": i["source"], "variation": i["variation_id"]}
        if norm(g) in names: W.append(dict(r, role="known", label=names[norm(g)]))
        elif norm(g) not in reserved | {norm(q) for q in signs}: U[g].append(dict(r, role="unknown", label=None))
    P["H4-wlasl"] = sorted(W, key=lambda r: r["file"]) + [min(U[g], key=lambda r: sha(r["file"])) for g in sorted(U, key=lambda g: sha("wu", g))[:400]]
    # Genuine continuous signing (2M-Flores-ASL, CC BY-SA 4.0): dev split tunes, devtest split is the holdout.
    for name, part, n in (("flores-dev", "dev", 60), ("H4-flores", "devtest", 100)):
        rr = [r for r in csv.DictReader(open(f"{flores}/{part}.csv")) if r["gloss"].strip()]
        P[name] = [{"split": "flores_" + ("dev" if part == "dev" else "h4"), "sign": "__continuous__", "file": r["file_name"].rsplit(".", 1)[0] + ".mp4", "signer": "flores", "role": "continuous",
                    "gloss": r["gloss"], "sentence": r["sentence"], "url": f"{FLORES}/{part}/{r['file_name']}"} for r in sorted(rr, key=lambda r: sha("fl", r["file_name"]))[:n]]
    fsu = lambda x: int(sha("fs", x)[:8], 16) / 2**32; F = []
    m = f"{D}/fs/test.json"
    if os.path.exists(m):
        by = collections.defaultdict(list)
        for r in json.load(open(m)):
            if not r["sensitiveContent"] and r["clipFileSize"] < 9e6 and r["clipEndTimeS"] - r["clipStartTimeS"] > 3.2: by[r["signerId"]].append(r)
        for sg in sorted(by):
            for r in sorted(by[sg], key=lambda r: fsu(r["clipFilename"]))[:max(4, 240 // len(by))]:
                n = r["clipFilename"]; dur = 1 + 2 * fsu("d" + n); F.append({"split": "fs_h4", "sign": "__fingerspelling__", "file": n, "signer": sg, "role": "fingerspelling",
                    "url": f"{FS}/video_clips/daun_v3-test/{n}", "window_start": round(fsu("o" + n) * (r["clipEndTimeS"] - r["clipStartTimeS"] - dur), 3), "window_dur": round(dur, 3)})
        P["H4-fs"] = F
    os.makedirs(f"{D}/v4/plans", exist_ok=True); reg = {}
    for n, rows in P.items():
        json.dump(rows, open(f"{D}/v4/plans/{n}.json", "w"))
        reg[n] = {"clips": len(rows), "signers": len({r["signer"] for r in rows}), "signs": len({r["sign"] for r in rows}), "roles": dict(collections.Counter(r.get("role") for r in rows)),
                  "file_list_sha256": hashlib.sha256("\n".join(sorted(r["file"] for r in rows)).encode()).hexdigest()}
        print(n, json.dumps(reg[n]))
    H = {r["signer"] for r in P["H4-aslc"]}; assert not H & {r["signer"] for k in ("aslc-train-named", "aslc-train-rest", "aslc-dev") for r in P[k]}
    json.dump({"plans": reg, "unknown_glosses_test": sorted(u_test), "unknown_glosses_dev": sorted(u_dev)}, open(f"{D}/v4/registration.json", "w"), indent=1)

if __name__ == "__main__": main(*sys.argv[1:])
