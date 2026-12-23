"""Real continuous signing: compare suggested words with the video's own gloss line.   python score_flores.py STREAMS.json PLAN.json NAME=EVENTS ...

A suggestion is supported when its word (or a listed synonym) is in the gloss, each occurrence counted once. The gloss has no
timing and interpreters gloss loosely, so this is a lower bound on right words and an upper bound on wrong ones."""
import collections, json, re, sys
SYN = {"DAD": ["FATHER"], "MOM": ["MOTHER"], "HELLO": ["HI"], "THANKYOU": ["THANK"], "COUCH": ["SOFA"], "TOILET": ["BATHROOM"], "BATHROOM": ["TOILET"], "CHILDREN": ["CHILD", "KIDS"], "CHILD": ["CHILDREN"], "PERSON": ["PEOPLE"], "PEOPLE": ["PERSON"], "NOT": ["DONT"], "FINISH": ["ALREADY"], "BICYCLE": ["BIKE"], "TELEPHONE": ["PHONE"], "PHONE": ["CALL"]}
stem = lambda w: re.sub(r"(ING|ED|ES|S)$", "", w) if len(w) > 4 else w
spec, plan = json.load(open(sys.argv[1])), {r["file"][:-4]: r["gloss"] for r in json.load(open(sys.argv[2]))}; out = {}
for s in sys.argv[3:]:
    n, f = s.split("=", 1); ev = json.load(open(f))["events"]; by = collections.defaultdict(list); [by[e["stream"]].append(e["best"]) for e in ev]; good = bad = 0; minutes = 0; words = collections.Counter()
    for i, st in enumerate(spec["streams"]):
        t = st["truth"][0]; minutes += (t["clip"][1] - t["clip"][0]) / 60000; g = collections.Counter(stem(re.sub("[^A-Z]", "", w)) for w in re.split(r"[\s+/]+", plan[t["key"].split("/")[-1]].upper()) if not w.startswith("#"))
        for b in by[i]:
            k = re.sub("[^A-Z]", "", b); c = next((stem(q) for q in [k, *SYN.get(k, [])] if g[stem(q)] > 0), None)
            if c: g[c] -= 1; good += 1
            else: bad += 1; words[b] += 1
    out[n] = {"videos": len(spec["streams"]), "minutes": round(minutes, 1), "supported": good, "unsupported": bad, "supported_share": round(good / max(1, good + bad), 3), "unsupported_per_minute": round(bad / minutes, 2), "common_unsupported": words.most_common(8)}; print(n, out[n])
json.dump(out, open(sys.argv[1].replace(".json", "-flores-score.json"), "w"), indent=1)
