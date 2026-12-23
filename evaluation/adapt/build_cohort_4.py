"""Adapt 4.0 cohorts. Deterministic; no model output is consulted.

Usage: python build_cohort_4.py POPSIGN_INDEX ASLC_INDEX PLANS_DIR      (PLANS_DIR also holds the sprint 3 and 3.1 plans)

dev4   development. All 18 PopSign signers Adapt has used so far, now exposed: everything already extracted for them, plus every
       further sign recorded at least 4 times (3 earliest are examples, the latest is the test).
aslc   independent test A. 8 ASL Citizen signers. Neither V3.1 nor Adapt has ever seen these people. Webcams at home. They
       recorded some signs twice: the first take is the example, the second the test. Evaluation only, totals only (licence).
new    independent test B. 8 PopSign *training* signers Adapt has never used: 4 with about 500 signs, 4 with 250 or more.
       V3.1's network was trained on the FIRST recording of each of their signs, so that recording is never used here.
       Reported separately, and never as evidence about people the network has not met.
"""
import collections, hashlib, json, os, re, sys

HERE = os.path.dirname(os.path.abspath(__file__))
ENGINE = os.path.join(HERE, "..", "..", "engine-v3")
sys.path.insert(0, os.path.join(ENGINE, "pipeline"))
from labels import canonical, load_policy  # noqa: E402

h = lambda *parts: hashlib.sha256("|".join(("signrelay-adapt-40",) + parts).encode()).hexdigest()
norm = lambda s: re.sub("[^A-Z]", "", s.upper())


def citizens(aslc_path, first, last, least=200, without=()):
    """Independent ASL Citizen signers with at least `least` repeated signs, in an order fixed by a hash. One example and one test per sign."""
    clips = json.load(open(aslc_path)); classes = json.load(open(os.path.join(ENGINE, "vocabulary", "classes-v3.0.json")))
    classes = classes["classes"] if isinstance(classes, dict) else classes
    names = {norm(c): c for c in classes}; blocked = set(names) | {norm(s) for s in json.load(open(os.path.join(ENGINE, "vocabulary", "popsign_signs.json")))}
    variants = collections.defaultdict(set)
    for r in clips: variants[norm(re.sub(r"\d+$", "", r["Gloss"]))].add(r["Gloss"])
    single = {next(iter(g)): k for k, g in variants.items() if len(g) == 1}   # a word with several variants is ambiguous: left out
    word = {g: names[k] if k in names else None if k in blocked else g for g, k in single.items()}
    takes = collections.defaultdict(lambda: collections.defaultdict(list))
    for r in clips:
        if word.get(r["Gloss"]): takes[r["Participant ID"]][r["Gloss"]].append(r)
    twice = {p: sum(len(v) >= 2 for v in g.values()) for p, g in takes.items()}
    signers = sorted([p for p, n in twice.items() if n >= least and p not in without], key=lambda p: h("aslc", p))[first:last]
    rows = []
    row = lambda r, role, order: {"split": "adapt4_aslc", "sign": "g" + h("gloss", r["Gloss"])[:12], "file": h("file", r["Video file"])[:16] + ".mp4", "signer": r["Participant ID"], "recorded": "", "role": role, "order": order,
                                  "label": word[r["Gloss"]].upper(), "known_to_general": single[r["Gloss"]] in names, "oov_group": None, "primary": True, "confusable": False, "new_day": False, "zip_member": "ASL_Citizen/videos/" + r["Video file"]}
    for p in signers:
        repeated = [g for g, v in takes[p].items() if len(v) >= 2]
        for g in repeated:
            a, *_, b = sorted(takes[p][g], key=lambda r: r["Video file"]); rows += [row(a, "enrol", 0), row(b, "test", 1)]
        once = sorted([g for g, v in takes[p].items() if len(v) == 1], key=lambda g: h(p, g))
        rows += [row(takes[p][g][0], "unknown", 0) for g in [g for g in once if single[g] not in names][:120]]
        rows += [row(takes[p][g][0], "untaught", 0) for g in [g for g in once if single[g] in names][:80]]
    return rows


def main(index_path, aslc_path, plans):
    policy = load_policy(); group = {s: g for g, signs in policy["unknown_signs"].items() for s in signs}
    label = lambda s: s.upper() if s in group else canonical(s, policy)
    index = [r for r in json.load(open(index_path)) if r["signer"] and r["recorded"]]
    by = collections.defaultdict(lambda: collections.defaultdict(list))
    for r in index: by[r["signer"]][r["sign"]].append(r)
    for signs in by.values():
        for v in signs.values(): v.sort(key=lambda r: (r["recorded"], r["file"]))
    pairs = json.load(open(os.path.join(ENGINE, "ledger", "confusion-pairs-v3.0-val.json")))
    pairs = pairs if isinstance(pairs, list) else next(v for v in pairs.values() if isinstance(v, list))
    pairs = [(p[0], p[1]) if isinstance(p, list) else (p.get("true") or p.get("a"), p.get("pred") or p.get("b")) for p in pairs]
    out = {}

    def usable(signer):
        """One spelling per word, in hash order."""
        seen, signs = set(), []
        for s in sorted(by[signer], key=lambda s: h(signer, s)):
            if label(s) not in seen: seen.add(label(s)); signs.append(s)
        return signs

    def taught(rows, signer, s, recs, examples, tests, **more):
        pool, last = recs[:-tests][:examples], recs[-tests:]; days = {r["recorded"][:10] for r in pool}
        base = {"label": label(s), "known_to_general": s not in group, "oov_group": group.get(s), "signer": signer, **more}
        rows += [{**r, **base, "role": "enrol", "order": i} for i, r in enumerate(pool)]
        rows += [{**r, **base, "role": "test", "order": len(pool) + i, "new_day": r["recorded"][:10] not in days} for i, r in enumerate(last)]

    # ---- development: what exists, then more signs
    rows, have = [], collections.defaultdict(set)
    for name in ("dev2", "scale", "fresh", "eval"):
        for r in json.load(open(os.path.join(plans, f"plan-{name}.json"))):
            if r["signer"] == "c6e5" and name == "dev2" and r["role"] == "untaught": continue   # the larger plan teaches these
            if r["file"] in {x["file"] for x in rows if x["signer"] == r["signer"]} : continue
            if name == "scale" and r["label"] in have[r["signer"]]: continue
            rows.append({**r, "oov_group": group.get(r["sign"]), "primary": r.get("primary", True) and r["role"] in ("enrol", "test")})
        for r in rows: have[r["signer"]].add(r["label"]) if r["role"] != "untaught" else None
    old = len(rows); fresh = []
    for signer in sorted(have):
        new = []
        for s in usable(signer):
            if s in group or label(s) in have[signer] or len(by[signer][s]) < 4: continue
            taught(new, signer, s, by[signer][s], 3, 1, primary=False, confusable=False)
        used = {r["file"] for r in rows if r["signer"] == signer}
        for s in [s for s in usable(signer) if s in group and (label(s) not in have[signer] or any(r["label"] == label(s) and r["role"] == "unknown" for r in rows if r["signer"] == signer))]:
            new += [{**r, "label": label(s), "role": "unknown", "order": 90 + i, "known_to_general": False, "oov_group": group[s]} for i, r in enumerate(by[signer][s][-8:]) if r["file"] not in used]
        fresh.append(new)
    done = {r["file"] for new in fresh for r in new}
    rows = [r for r in rows if not (r["role"] == "untaught" and (r["file"] in done or r["label"] in {x["label"] for new in fresh for x in new if x["signer"] == r["signer"]}))]
    out["dev4"] = rows + [r for new in fresh for r in new]

    # ---- independent B
    count = {s: sum(len(by[s][x]) >= 5 and x not in group for x in usable(s)) for s in by if by[s][next(iter(by[s]))][0]["split"] == "train"}
    order = sorted(count, key=lambda s: h("new", s))
    large = [s for s in order if count[s] >= 500][:4]; large += [s for s in order if 460 <= count[s] < 500][:4 - len(large)]
    medium = [s for s in order if 250 <= count[s] < 460][:4]
    rows = []
    for signer in large + medium:
        first = {s: min(v, key=lambda r: r["file"])["file"] for s, v in by[signer].items()}   # engine-v3/pipeline/plan.py, round 0
        recs = {s: [r for r in by[signer][s] if r["file"] != first[s]] for s in by[signer]}
        signs = usable(signer); known, oov = [s for s in signs if s not in group], [s for s in signs if s in group]
        of = {label(s): s for s in known if len(recs[s]) >= 8}; paired = []
        for a, b in sorted(pairs, key=lambda p: h(signer, *map(str, p))):
            if len(paired) < 10 and a in of and b in of and a != b and of[a] not in paired and of[b] not in paired: paired += [of[a], of[b]]
        primary = paired + [s for s in known if len(recs[s]) >= 8 and s not in paired][:30 - len(paired)] + [s for s in oov if len(recs[s]) >= 8][:6]
        for s in primary: taught(rows, signer, s, recs[s], 5, 3, primary=True, confusable=s in paired)
        for s in [s for s in known if s not in primary and len(recs[s]) >= 4]: taught(rows, signer, s, recs[s], 3, 1, primary=False, confusable=False)
        for s in [s for s in oov if s not in primary]:
            rows += [{**r, "signer": signer, "label": label(s), "role": "unknown", "order": i, "known_to_general": False, "oov_group": group[s]} for i, r in enumerate(recs[s][-8:])]
    for r in rows: r["split"] = "adapt4"      # full-quality decoding, like every other evaluation cohort
    out["new"] = rows

    # ---- independent A
    out["aslc"] = citizens(aslc_path, 0, 8)

    summary = {}
    for name, rows in out.items():
        files = [r["file"] for r in rows]; assert len(files) == len(set(files)), name
        turn = collections.Counter(); order = []
        for r in rows: order.append((turn[r["signer"]], r)); turn[r["signer"]] += 1
        rows = [r for _, r in sorted(order, key=lambda x: (x[0], x[1]["signer"]))]
        json.dump(rows, open(os.path.join(plans, f"plan-{name}.json"), "w"))
        per = {}
        for s in sorted({r["signer"] for r in rows}):
            mine = [r for r in rows if r["signer"] == s]; n = lambda role: len({r["label"] for r in mine if r["role"] == role})
            per[s if name != "aslc" else f"citizen-{len(per) + 1}"] = {"clips": len(mine), "taught": len({r["label"] for r in mine if r["role"] == "enrol"} & {r["label"] for r in mine if r["role"] == "test"}), "unknown_signs": n("unknown"), "unknown_clips": sum(r["role"] == "unknown" for r in mine), "tests": sum(r["role"] == "test" for r in mine)}
        summary[name] = {"clips": len(rows), "roles": dict(collections.Counter(r["role"] for r in rows)), "sha256_of_files": hashlib.sha256("\n".join(sorted(files)).encode()).hexdigest(), "signers": per}
    json.dump(summary, open(os.path.join(HERE, "cohort-4.json"), "w"), indent=1)
    print(json.dumps(summary, indent=None)); print("dev4: already planned", old)


if __name__ == "__main__":
    main(*sys.argv[1:4])
