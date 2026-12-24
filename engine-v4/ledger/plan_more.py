"""More PopSign training clips for V4.1 (docs/sprint-10/PROTOCOL.md, amendment 1).   python plan_more.py DATA_ENGINE_DIR DATA_DIR PER_SIGN

Training people only. Leaves out every recording V4 already holds and every recording the ledger lists in any evaluation, Adapt's included.
Per sign, the person with the fewest clips of it comes first; ties by sha256. No model output is read.
"""
import collections, hashlib, json, os, sys
HERE = os.path.dirname(os.path.abspath(__file__)); BASE, D, per = sys.argv[1], sys.argv[2], int(sys.argv[3]); sys.path[:0] = [BASE, f"{HERE}/../train"]
from signdata import manifest, protect  # noqa: E402
from data import vocabulary  # noqa: E402
sha = lambda *s: hashlib.sha256("|".join(("v41more",) + s).encode()).hexdigest(); mp = vocabulary()[1]
use = json.load(open(f"{HERE}/uses-v2.json"))["uses"]; led = {(e["dataset"], e["recording"]): e["uses"] for e in manifest.read(f"{HERE}/ledger-v2.jsonl.gz")}
scored = lambda f: any(use[u]["role"] != "train" for u in led.get(("popsign-v2.1", protect.recording_id("popsign-v2.1", {"file": f})), []))
rows = json.load(open(f"{D}/v4/c4/train.json")); have = {m["key"].split("/")[-1] for m in rows}; index = json.load(open(f"{D}/popsign/index.json")); held = {r["signer"] for r in index if r["split"] != "train"}
n = collections.Counter((m["sign"], m["signer"]) for m in rows); by = collections.defaultdict(list); out = collections.Counter()
for r in index:
    if r["split"] != "train" or r["sign"] not in mp or not (isinstance(mp[r["sign"]], int) or mp[r["sign"]] == "unknown_train"): continue
    if r["file"].rsplit(".", 1)[0] in have: out["held already"] += 1
    elif r["signer"] in held: out["person also in val or test"] += 1
    elif scored(r["file"]): out["used in an evaluation"] += 1
    else: by[r["sign"]].append(r)
P = []
for s in sorted(by):
    q = {}
    for r in sorted(by[s], key=lambda r: sha(r["file"])): q.setdefault(r["signer"], []).append(r)
    c = collections.Counter({p: n[s, p] for p in q})
    for _ in range(per):
        w = [p for p in q if q[p]]
        if not w: break
        p = min(w, key=lambda p: (c[p], sha(s, p))); c[p] += 1; P.append(dict(q[p].pop(0), split="train_more"))
P.sort(key=lambda r: sha("o", r["file"])); json.dump(P, open(f"{D}/v41/plans/train_more.json", "w"))
reg = {"clips": len(P), "people": len({r["signer"] for r in P}), "signs": len({r["sign"] for r in P}), "left_out": dict(out), "list_sha256": hashlib.sha256("\n".join(sorted(r["file"] for r in P)).encode()).hexdigest()}; json.dump(reg, open(f"{HERE}/train-more-v41.json", "w"), indent=1); print(reg)
