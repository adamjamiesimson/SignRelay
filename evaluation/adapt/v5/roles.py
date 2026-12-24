"""Who is taught what in the two new datasets.   python roles.py PLAN.json OUT.json
Every sign with at least 4 recordings can be taught: its first recordings are the examples (3) and the rest are tests.
Signs with fewer are unknown signs. LSFB: a sign's recordings come from conversations; examples are taken from the conversation with the most of them first,
so that most tests are from another one ("new_day"). MINDS: in the order they were recorded. Labels get a prefix, because a French or Portuguese gloss may be spelled like an English word."""
import collections, json, re, sys
rows = json.load(open(sys.argv[1])); by = collections.defaultdict(list)
for r in rows: by[r["signer"], r["sign"]].append(r)
for (s, l), v in by.items():
    n = collections.Counter(r.get("session") for r in v); turn = lambda r: int((re.findall(r"-(\d+)\.", r["file"]) or [0])[0])
    v.sort(key=lambda r: (-n[r.get("session")], str(r.get("session")), turn(r), r["file"])); k = 3 if len(v) >= 4 else 0; taught = {r.get("session") for r in v[:3]}
    for i, r in enumerate(v): r.update(label=f"{r['split']}:{l}", role="enrol" if i < k else "test" if k else "unknown", order=i, known_to_general=False, new_day=r.get("session") is not None and r["session"] not in taught)
json.dump(rows, open(sys.argv[2], "w")); print(collections.Counter(r["role"] for r in rows), "tests from another conversation:", sum(r["role"] == "test" and r["new_day"] for r in rows), {s: len({r["label"] for r in rows if r["signer"] == s and r["role"] == "enrol"}) for s in sorted({r["signer"] for r in rows})})
