"""Plans for the two datasets that neither model nor Adapt has met.   python plan_new.py lsfb INDEX_DIR OUT_DIR | minds LIST.json OUT_DIR
LSFB-ISOL: signs cut out of conversations. A person needs 25 signs with 4 takes of 0.4 to 3.2 s. People are ranked by number of signs and
dealt alternately into development and test, before anything was extracted. MINDS-Libras: everybody, test only."""
import collections, glob, json, random, re, sys
kind, src, out = sys.argv[1:4]; rng = random.Random(11)
if kind == "minds":
    rows = []
    for url, names in json.load(open(src)):
        for n, size, _ in names:
            if n.lower().endswith(".mp4") and "__MACOSX" not in n:
                f = n.split("/")[-1]; m = re.match(r"\d*\s*(\D+?)Sinalizador(\d+)", f); rows.append(dict(split="minds", sign=m[1].upper(), signer=f"minds{int(m[2]):02d}", file=f, url=url + "#zip=" + n, bytes=size))
    print(collections.Counter(r["signer"] for r in rows), len({r["sign"] for r in rows}), sorted({r["sign"] for r in rows})); rng.shuffle(rows); json.dump(rows, open(f"{out}/plan-minds.json", "w")); sys.exit()
R = {}
for f in glob.glob(f"{src}/index-*.json"): R.update(json.load(open(f)))
V = json.load(open(f"{src}/videos.json")); by = collections.defaultdict(lambda: collections.defaultdict(list))
for k, r in sorted(R.items()):
    b = json.loads(r["boundaries"])
    if 400 <= b["end_ms"] - b["start_ms"] <= 3200 and r["label"] != "gsign" and k + ".mp4" in V: by[r["signer"]][r["label"]].append(k)
signs = {s: sum(len(v) >= 4 for v in g.values()) for s, g in by.items()}; order = sorted((s for s in signs if signs[s] >= 25), key=lambda s: (-signs[s], s))
for name, people in (("dev", order[1::2]), ("test", order[0::2])):
    rows = []
    for s in people:
        few = [l for l, v in by[s].items() if len(v) < 4]; rng.shuffle(few); few = set(few[:150])
        for l, v in by[s].items():
            v = list(v); rng.shuffle(v)
            for k in v[:8 if len(v) >= 4 else 1] if len(v) >= 4 or l in few else []:
                a, n = V[k + ".mp4"]; rows.append(dict(split="lsfb", sign=re.sub(r"[^\w.\-]", "_", l), signer="lsfb" + s, file=k + ".mp4", session=R[k]["parent"], url=f"https://huggingface.co/datasets/ppoitier/lsfb-isol/resolve/main/videos.tar#bytes={a}-{a + n - 1}"))
    rng.shuffle(rows); json.dump(rows, open(f"{out}/plan-lsfb-{name}.json", "w")); print(name, len(people), "people", [signs[s] for s in people], len(rows), "clips")
