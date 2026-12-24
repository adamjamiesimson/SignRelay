"""Sprint 3.1 cohorts. Deterministic; no model output is consulted.

Usage: python build_cohort_31.py popsign_index.json OUT_DIR

dev2   development only: the 8 PopSign validation signers (4 used in sprint 3, 4 new).
fresh  independent evaluation: the 4 PopSign test signers sprint 3 never touched. V3.1 never trained or tuned on them.
scale  one validation signer with every sign they recorded often enough, for vocabularies up to about 450 signs.

Per signer:
  primary  taught signs with a full enrolment pool: up to 14 known (3 confusable pairs first) + 6 unknown to V3.1 (fresh),
           or 34 + 6 (dev2, so that vocabularies can be resampled). The 3 latest recordings are tests (2 if there are few).
  extra    further known signs with >= 4 recordings: the 3 earliest are examples, the latest a test (vocabulary size).
  unknown  every other sign V3.1 does not know, up to 8 recordings each.
  untaught further known signs, latest recording only.
Every example is recorded before every test of the same sign.
"""
import collections, hashlib, json, os, sys

HERE = os.path.dirname(os.path.abspath(__file__))
ENGINE = os.path.join(HERE, "..", "..", "engine-v3")
sys.path.insert(0, os.path.join(ENGINE, "pipeline"))
from labels import canonical, load_policy  # noqa: E402

COHORTS = {
    "dev2": ("val", ["2b19", "a459", "c6e5", "ebdb", "d5fd", "f56c", "661f", "6aaa"], dict(known=34, extra=0, untaught=80)),
    "fresh": ("test", ["3d3f", "16f0", "66e7", "933d"], dict(known=14, extra=230, untaught=0)),
    "scale": ("val", ["c6e5"], dict(known=0, extra=999, untaught=0)),
}


def h(*parts):
    return hashlib.sha256("|".join(("signrelay-adapt-31",) + parts).encode()).hexdigest()


def main(index_path, out):
    policy = load_policy()
    group = {s: g for g, signs in policy["unknown_signs"].items() for s in signs}
    index = [r for r in json.load(open(index_path)) if r["signer"] and r["recorded"]]
    pairs = json.load(open(os.path.join(ENGINE, "ledger", "confusion-pairs-v3.0-val.json")))
    pairs = pairs if isinstance(pairs, list) else next(v for v in pairs.values() if isinstance(v, list))
    pairs = [(p[0], p[1]) if isinstance(p, list) else (p.get("true") or p.get("a"), p.get("pred") or p.get("b")) for p in pairs]
    label = lambda s: s.upper() if s in group else canonical(s, policy)
    summary = {}
    for cohort, (split, signers, want) in COHORTS.items():
        rows = []
        for signer in signers:
            by = collections.defaultdict(list)
            for r in index:
                if r["split"] == split and r["signer"] == signer: by[r["sign"]].append(r)
            for v in by.values(): v.sort(key=lambda r: (r["recorded"], r["file"]))
            seen, usable = set(), []
            for s in sorted(by, key=lambda s: h(signer, s)):
                if label(s) not in seen: seen.add(label(s)); usable.append(s)
            known, oov = [s for s in usable if s not in group], [s for s in usable if s in group]
            deep = lambda s: len(by[s]) >= 8
            if sum(map(deep, known)) < want["known"]: deep = lambda s: len(by[s]) >= 5   # two dev signers record less
            of = {label(s): s for s in known if deep(s)}
            primary, n_pairs = [], 0
            for a, b in sorted(pairs, key=lambda p: h(signer, *map(str, p))):
                if n_pairs == 3 or not want["known"]: break
                if a in of and b in of and a != b and of[a] not in primary and of[b] not in primary:
                    primary += [of[a], of[b]]; n_pairs += 1
            paired = list(primary)
            primary += [s for s in known if deep(s) and s not in primary][:max(0, want["known"] - len(primary))]
            primary_oov = [s for s in oov if deep(s)][:6] if want["known"] else []
            add = lambda r, s, role, order, **more: rows.append({**r, "label": label(s), "role": role, "order": order,
                                                                 "known_to_general": s not in group, "oov_group": group.get(s), **more})
            def taught(s, tests, most, **more):
                recs = by[s]; pool = recs[:-tests][:most]
                days = {r["recorded"][:10] for r in pool}
                for i, r in enumerate(pool): add(r, s, "enrol", i, **more)
                for i, r in enumerate(recs[-tests:]): add(r, s, "test", len(pool) + i, new_day=r["recorded"][:10] not in days, **more)
            for s in primary + primary_oov:
                few = len(by[s]) < 8
                taught(s, 2 if few else 3, 3 if few else 10 if cohort == "fresh" else 5, primary=True, confusable=s in paired)
            rest = [s for s in known if s not in primary]
            extra = [s for s in rest if len(by[s]) >= 4][:want["extra"]]
            for s in extra: taught(s, 1, 3, primary=False, confusable=False)
            for s in [s for s in rest if s not in extra][:want["untaught"]]: add(by[s][-1], s, "untaught", 0)
            for s in [s for s in oov if s not in primary_oov]:
                for i, r in enumerate(by[s][-8:]): add(r, s, "unknown", i)
        files = [r["url"] for r in rows]
        assert len(files) == len(set(files))
        # Interleave signers, so a partly finished extraction is still balanced.
        turn = collections.Counter(); order = []
        for r in rows: order.append((turn[r["signer"]], r)); turn[r["signer"]] += 1
        rows = [r for _, r in sorted(order, key=lambda x: (x[0], x[1]["signer"]))]
        json.dump(rows, open(os.path.join(out, f"plan-{cohort}.json"), "w"))
        of_signer = lambda s, **q: [r for r in rows if r["signer"] == s and all(r.get(k) == v for k, v in q.items())]
        summary[cohort] = {"split": split, "clips": len(rows), "roles": dict(collections.Counter(r["role"] for r in rows)),
                           "sha256_of_urls": hashlib.sha256("\n".join(sorted(files)).encode()).hexdigest(),
                           "signers": {s: {"clips": len(of_signer(s)), "taught": len({r["label"] for r in of_signer(s, role="enrol")}),
                                           "primary": len({r["label"] for r in of_signer(s, role="enrol", primary=True)}),
                                           "unknown_signs": len({r["label"] for r in of_signer(s, role="unknown")}),
                                           "unknown_clips": len(of_signer(s, role="unknown")),
                                           "tests_on_new_day": sum(bool(r.get("new_day")) for r in of_signer(s, role="test")),
                                           "tests": len(of_signer(s, role="test"))} for s in signers}}
    json.dump(summary, open(os.path.join(HERE, "cohort-3.1.json"), "w"), indent=1)
    print(json.dumps(summary, indent=1))


if __name__ == "__main__":
    main(*sys.argv[1:3])
