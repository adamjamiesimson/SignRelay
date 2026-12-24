"""Which models met the people and recordings Adapt is tested on.   python audit.py DATA_ENGINE PLANS_DIR OUT.json
Uses the leakage ledger of the dataset sprint (data-engine/signdata/protect.py, PR #77). Writes counts only."""
import collections, json, os, sys
de, plans, out = sys.argv[1:4]; sys.path.insert(0, de)
from signdata import protect as P  # noqa: E402
SETS = [("development", "dev4", "popsign-v2.1"), ("test A", "aslc", "asl-citizen"), ("test B", "new", "popsign-v2.1"), ("test C", "aslc2", "asl-citizen"),
        ("LSFB development", "lsfb-dev", "lsfb-isol"), ("LSFB test", "lsfb-test", "lsfb-isol"), ("MINDS test", "minds", "minds-libras")]
led, U = P.ledger(), P.uses(); rec = {(e["dataset"], e["recording"]): e["uses"] for e in led}; person = collections.defaultdict(set)
for e in led: person[e["signer"]].update(e["uses"])
R = {}
for name, plan, data in SETS:
    rows = json.load(open(f"{plans}/plan-{plan}.json")); ids = [(P.recording_id(data, r), P.identity(data, r["signer"])) for r in rows]; people = sorted({s for _, s in ids}); R[name] = dict(dataset=data, recordings=len(rows), signers=len(people), models={}, other_uses={})
    for m in ("v3.1", "s2", "v4-l", "v4-r"):
        used = lambda us, roles=("train",): any(m in U[u]["models"] and U[u]["role"] in roles for u in us)
        R[name]["models"][m] = dict(trained_on_recordings=sum(used(rec.get((data, i), ())) for i, _ in ids), trained_on_signers=sum(used(person[s]) for s in people))
    for u in sorted({u for i, s in ids for u in {*rec.get((data, i), ()), *person[s]}}):
        if U[u]["role"] != "train": R[name]["other_uses"][u] = dict(role=U[u]["role"], recordings=sum(u in rec.get((data, i), ()) for i, _ in ids), signers=sum(u in person[s] for s in people))
    R[name]["whole_dataset_reserved"] = next((x["reason"] for x in P.reserve()["datasets"] if x["dataset"].startswith(data.split("-")[0])), None)
    print(name, json.dumps(R[name]))
json.dump(R, open(out, "w"), indent=1)
