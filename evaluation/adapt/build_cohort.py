"""Deterministic PopSign cohort for the SignRelay Adapt benchmark.

Usage: python build_cohort.py popsign_index.json OUT_DIR
(index: engine-v3/pipeline/list_popsign.py)

For every signer:
  taught   signs with >= 13 dated recordings: the 10 earliest are the enrolment pool,
           the 3 latest are test recordings. Enrolment is always earlier than test.
           Up to 3 confusable pairs, 8 further signs V3.1 knows, up to 6 signs outside its
           523-class vocabulary (stand-ins for personal and community signs).
  untaught 40 known signs x 1 recording: does personalisation harm unrelated vocabulary?
  unknown  remaining out-of-vocabulary signs x 2 recordings: neither system knows these.

Dev signers come from the PopSign val split (V3.1 used them for model selection and
thresholds). Eval signers come from its test split: V3.1 never trained or tuned on them.
Selection uses sha256 order only; no model output is consulted.
"""
import collections, hashlib, json, os, sys

HERE = os.path.dirname(os.path.abspath(__file__))
ENGINE = os.path.join(HERE, "..", "..", "engine-v3")
sys.path.insert(0, os.path.join(ENGINE, "pipeline"))
from labels import canonical, load_policy  # noqa: E402

POOL, TEST = 10, 3
SIGNERS = {"dev": ("val", ["2b19", "a459", "c6e5", "ebdb"]),
           "eval": ("test", ["111c", "616e", "66d7", "a1ba", "af6d", "af36"])}


def h(*parts):
    return hashlib.sha256("|".join(("signrelay-adapt-1",) + parts).encode()).hexdigest()


def main(index_path, out):
    policy = load_policy()
    unknown = {s for group in policy["unknown_signs"].values() for s in group}
    index = [r for r in json.load(open(index_path)) if r["signer"] and r["recorded"]]
    pairs = json.load(open(os.path.join(ENGINE, "ledger", "confusion-pairs-v3.0-val.json")))
    pairs = pairs if isinstance(pairs, list) else next(v for v in pairs.values() if isinstance(v, list))
    pairs = [(p[0], p[1]) if isinstance(p, list) else (p.get("true") or p.get("a"), p.get("pred") or p.get("b")) for p in pairs]
    os.makedirs(out, exist_ok=True)
    summary = {}
    for cohort, (split, signers) in SIGNERS.items():
        rows = []
        for signer in signers:
            by = collections.defaultdict(list)
            for r in index:
                if r["split"] == split and r["signer"] == signer: by[r["sign"]].append(r)
            for v in by.values(): v.sort(key=lambda r: (r["recorded"], r["file"]))
            label = lambda s: s.upper() if s in unknown else canonical(s, policy)
            # One directory per canonical label, so merged aliases cannot act as rivals.
            seen, usable = set(), []
            for s in sorted(by, key=lambda s: h(signer, s)):
                if label(s) not in seen: seen.add(label(s)); usable.append(s)
            deep = [s for s in usable if len(by[s]) >= POOL + TEST]
            of = {label(s): s for s in deep if s not in unknown}
            taught, n_pairs = [], 0
            for a, b in sorted(pairs, key=lambda p: h(signer, *map(str, p))):
                if n_pairs == 3: break
                if a in of and b in of and a != b and of[a] not in taught and of[b] not in taught:
                    taught += [of[a], of[b]]; n_pairs += 1
            paired = list(taught)
            taught += [s for s in deep if s not in unknown and s not in taught][:14 - len(taught)]
            oov = [s for s in deep if s in unknown][:6]
            for s in taught + oov:
                recs = by[s][:POOL] + by[s][-TEST:]
                enrol_days = {r["recorded"][:10] for r in by[s][:POOL]}
                for i, r in enumerate(recs):
                    rows.append({**r, "label": label(s), "role": "enrol" if i < POOL else "test", "order": i,
                                 "known_to_general": s not in unknown, "confusable": s in paired,
                                 "new_day": i >= POOL and r["recorded"][:10] not in enrol_days})
            rest = [s for s in usable if s not in taught + oov]
            for s in [s for s in rest if s not in unknown][:40]:
                rows.append({**by[s][-1], "label": label(s), "role": "untaught", "order": 0, "known_to_general": True})
            for s in [s for s in rest if s in unknown]:
                for i, r in enumerate(by[s][-2:]):
                    rows.append({**r, "label": label(s), "role": "unknown", "order": i, "known_to_general": False})
        files = [r["url"] for r in rows]
        assert len(files) == len(set(files))
        json.dump(rows, open(os.path.join(out, f"plan-{cohort}.json"), "w"))
        summary[cohort] = {"clips": len(rows), "signers": signers, "split": split,
                           "roles": dict(collections.Counter(r["role"] for r in rows)),
                           "test_on_new_day": sum(r.get("new_day", False) for r in rows),
                           "taught": {s: sorted({r["label"] for r in rows if r["signer"] == s and r["role"] == "enrol"}) for s in signers},
                           "sha256_of_urls": hashlib.sha256("\n".join(files).encode()).hexdigest()}
    json.dump(summary, open(os.path.join(HERE, "cohort.json"), "w"), indent=1)
    print(json.dumps(summary, indent=1))


if __name__ == "__main__":
    main(*sys.argv[1:3])
