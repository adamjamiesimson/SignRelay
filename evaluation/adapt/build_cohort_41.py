"""Test C, added after test A was scored (PROTOCOL-4.0.md, "Revision"). All remaining ASL Citizen signers, built by the rule of test A, but from 100 repeated signs
instead of 200, because only four more have 200.
Usage: python build_cohort_41.py ASLC_INDEX PLANS_DIR"""
import collections, hashlib, json, os, sys
from build_cohort_4 import citizens, HERE


def main(index, plans):
    before = json.load(open(os.path.join(plans, "plan-aslc.json"))); rows = citizens(index, 0, None, 100, {r["signer"] for r in before}); assert {r["file"] for r in citizens(index, 0, 8)} == {r["file"] for r in before}
    assert not {r["signer"] for r in rows} & {r["signer"] for r in before} and len({r["file"] for r in rows}) == len(rows)
    turn, order = collections.Counter(), []
    for r in rows: order.append((turn[r["signer"]], r)); turn[r["signer"]] += 1
    json.dump([r for _, r in sorted(order, key=lambda x: (x[0], x[1]["signer"]))], open(os.path.join(plans, "plan-aslc2.json"), "w")); people = {}
    for s in sorted({r["signer"] for r in rows}):
        mine = [r for r in rows if r["signer"] == s]; taught = {r["label"]: r["known_to_general"] for r in mine if r["role"] == "enrol"}
        people[f"citizen-{len(people) + 9}"] = {"clips": len(mine), "taught": len(taught), "taught_new_to_V3.1": sum(not k for k in taught.values()), "unknown_signs": sum(r["role"] == "unknown" for r in mine)}
    out = {"aslc2": {"clips": len(rows), "sha256_of_files": hashlib.sha256("\n".join(sorted(r["file"] for r in rows)).encode()).hexdigest(), "signers": people}}
    json.dump(out, open(os.path.join(HERE, "cohort-4.1.json"), "w"), indent=1); print(json.dumps(out))


if __name__ == "__main__": main(*sys.argv[1:3])
