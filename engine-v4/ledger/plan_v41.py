"""Sprint 10 evaluation cohorts. Deterministic: sha256 order only, no model output is read.

  python plan_v41.py DATA_ENGINE_DIR DATA_DIR

webcam people  35 people of ASL Citizen's train split. Track R trained on them, track L never touched them in any way.
               12 become extra development people for L (dev5), 23 are its final test (h5). A person is only ever in one of the two.
               h5 takes no recording that any evaluation in the ledger has used before.
h5-pop         PopSign test people (reused in every sprint), recordings nobody has used: up to 3 per sign, plus unused unknown signs.
Writes DATA_DIR/v41/plans/*.json and engine-v4/ledger/cohorts-v41.json (counts and hashes; no sign or file names of ASL Citizen).
"""
import collections, hashlib, json, os, sys
HERE = os.path.dirname(os.path.abspath(__file__)); BASE, D = sys.argv[1:3]; sys.path[:0] = [BASE, f"{HERE}/../train", f"{HERE}/../../engine-v3/pipeline"]
from signdata import manifest, protect  # noqa: E402
from data import vocabulary  # noqa: E402
from knownmap import known_map  # noqa: E402
sha = lambda *s: hashlib.sha256("|".join(("v41",) + s).encode()).hexdigest()
use = json.load(open(f"{HERE}/uses-v2.json"))["uses"]; led = {(e["dataset"], e["recording"]): e["uses"] for e in manifest.read(f"{HERE}/ledger-v2.jsonl.gz")}
scored = lambda ds, f: any(use[u]["role"] != "train" for u in led.get((ds, protect.recording_id(ds, {"file": f})), []))
classes, mp = vocabulary(); K = known_map(); P = {}
rows = json.load(open(f"{D}/v4/c4/aslc_train.json")); people = sorted({r["signer"] for r in rows}, key=lambda s: sha("person", s)); dev = set(people[:12])
norm = lambda s: "".join(c for c in s.upper() if c.isalpha()); known_names = {norm(c) for c in classes} | {norm(s) for s in mp}
import re  # noqa: E402
outside = lambda g: norm(re.sub(r"\d+$", "", g)) not in known_names                       # by name: no variant of a vocabulary word
for name, who in (("dev5", dev), ("h5", set(people) - dev)):
    mine = [r for r in rows if r["signer"] in who and not (name == "h5" and scored("asl-citizen", r["key"].split("/")[-1] + ".mp4"))]
    kn = [dict(key=r["key"], signer=r["signer"], aslc_gloss=r["aslc_gloss"], role="known") for r in mine if r["aslc_gloss"] in K]; by = collections.defaultdict(list)
    for r in mine:
        if outside(r["aslc_gloss"]): by[r["aslc_gloss"]].append(r)
    un = [dict(key=r["key"], signer=r["signer"], aslc_gloss=g, role="unknown") for g in sorted(by) for r in sorted(by[g], key=lambda r: sha("u", r["key"]))[:1]]
    P[f"aslc_{name}"] = kn + sorted(un, key=lambda r: sha("uu", r["key"]))[:600 if name == "dev5" else 1000]
index = json.load(open(f"{D}/popsign/index.json")); test = collections.defaultdict(list)
for r in index:
    if r["split"] == "test" and not scored("popsign-v2.1", r["file"]): test[r["sign"]].append(r)
pick = []
for s in sorted(test):
    seen = set(); n = 0
    for r in sorted(test[s], key=lambda r: sha("p", r["file"])):
        if isinstance(mp.get(s), int) and (r["signer"] in seen or n >= 3): continue
        if not isinstance(mp.get(s), int) and (mp.get(s) == "unknown_train" or n >= 20): continue
        seen.add(r["signer"]); n += 1; pick.append(dict(r, split="pop_h5"))
P["pop_h5"] = sorted(pick, key=lambda r: sha("o", r["file"])); os.makedirs(f"{D}/v41/plans", exist_ok=True); reg = {}
for n, rr in P.items():
    json.dump(rr, open(f"{D}/v41/plans/{n}.json", "w")); ids = [r.get("file") or r["key"] for r in rr]
    reg[n] = {"clips": len(rr), "signers": len({r["signer"] for r in rr}), "known": sum(r.get("role") == "known" or isinstance(mp.get(r.get("sign")), int) for r in rr), "signs": len({r.get("aslc_gloss") or r["sign"] for r in rr}), "list_sha256": hashlib.sha256("\n".join(sorted(ids)).encode()).hexdigest()}; print(n, reg[n])
c = collections.Counter(r["signer"] for r in P["aslc_h5"] if r["role"] == "known"); print("h5 known per person", sorted(c.values()))
json.dump(reg, open(f"{HERE}/cohorts-v41.json", "w"), indent=1)
