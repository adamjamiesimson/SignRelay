"""Cross-language check: Russian Sign Language signs from Slovo, one user at a time.

Usage: python build_slovo_cohort.py annotations.csv OUT_DIR   (annotations.csv is inside slovo.zip)

Only four users recorded at least 10 signs 4 or more times. Per user: up to 20 taught signs
(first 3 recordings in file order enrol, the 4th is the test) and 10 untaught signs. Nothing is
tuned on this set. Slovo publishes no recording dates, so sessions cannot be separated.
"""
import collections, csv, hashlib, json, os, sys

h = lambda *p: hashlib.sha256("|".join(("signrelay-adapt-slovo-1",) + p).encode()).hexdigest()
rows = list(csv.DictReader(open(sys.argv[1]), delimiter="\t"))
by = collections.defaultdict(lambda: collections.defaultdict(list))
for r in rows:
    if r["text"] != "no_event": by[r["user_id"]][r["text"]].append(r)
users = sorted((u for u, s in by.items() if sum(len(v) >= 4 for v in s.values()) >= 10), key=lambda u: h(u))[:30]
plan = []
for n, u in enumerate(users):
    deep = sorted((t for t, v in by[u].items() if len(v) >= 4), key=lambda t: h(u, t))
    rest = sorted((t for t in by[u] if t not in deep[:20]), key=lambda t: h(u, t))[:10]
    for role, texts in (("taught", deep[:20]), ("untaught", rest)):
        for t in texts:
            recs = sorted(by[u][t], key=lambda r: r["attachment_id"])
            for i, r in enumerate(recs[:4] if role == "taught" else recs[:1]):
                folder = "train" if r["train"] == "True" else "test"
                plan.append({"split": "slovo", "signer": f"u{n:02d}", "sign": hashlib.sha256(t.encode()).hexdigest()[:10], "label": t,
                             "file": r["attachment_id"] + ".mp4", "zip_member": f"{folder}/{r['attachment_id']}.mp4",
                             "role": ("enrol" if i < 3 else "test") if role == "taught" else "untaught", "order": i, "known_to_general": False})
json.dump(plan, open(os.path.join(sys.argv[2], "plan-slovo.json"), "w"))
print(len(plan), "clips", len(users), "users", collections.Counter(p["role"] for p in plan))
