"""Sweep phrase-decoder options through the production TypeScript code and score every run.

  python sweep_phrases.py --model DIR --isolated PREFIX --continuous PREFIX [--motion PREFIX] --grid '{"continueMs":[700,1000]}' [--random N]

Options are ranked on half of the signers (sha256 parity) and reported on the other half, so the printed "check" columns are
not the numbers the choice was made on. Run run-streams.mjs's score cache first or let this script fill it."""
import argparse, hashlib, itertools, json, os, random, subprocess, tempfile
from score_streams import accepted, score

HERE = os.path.dirname(os.path.abspath(__file__))
half = lambda signer: int(hashlib.sha256(("s02-sweep|" + signer).encode()).hexdigest(), 16) % 2


def part(spec, events, h):
    keep = [i for i, s in enumerate(spec["streams"]) if h is None or half(s["signer"]) == h]; at = {i: k for k, i in enumerate(keep)}
    return {**spec, "streams": [spec["streams"][i] for i in keep]}, [{**e, "stream": at[e["stream"]]} for e in events if e["stream"] in at]


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--model", required=True); ap.add_argument("--isolated"); ap.add_argument("--continuous"); ap.add_argument("--motion")
    ap.add_argument("--grid", required=True); ap.add_argument("--random", type=int, default=0); ap.add_argument("--policy", default="strict"); ap.add_argument("--out"); ap.add_argument("--top", type=int, default=25); ap.add_argument("--late", type=int, default=1000); ap.add_argument("--parts", type=int, default=1)
    a = ap.parse_args(); grid = json.loads(a.grid); keys = list(grid)
    configs = [dict(zip(keys, v)) for v in itertools.product(*grid.values())]
    if a.random and len(configs) > a.random: configs = random.Random(1).sample(configs, a.random)
    policy = json.load(open(f"{a.model}/policy-{a.policy}.json")); rows = [{"options": c} for c in configs]
    procs = []
    for kind in ("isolated", "continuous", "motion"):
        prefix = getattr(a, kind)
        if not prefix: continue
        f = tempfile.NamedTemporaryFile("w", suffix=".json", delete=False); json.dump(configs, f); f.close()
        n = min(a.parts, len(json.load(open(prefix + ".json"))["streams"]))
        for k in range(n): procs.append((kind, prefix, f"{f.name}.{k}", subprocess.Popen(["node", "--experimental-strip-types", "--no-warnings", f"{HERE}/run-streams.mjs", prefix, f"{f.name}.{k}", "--part", f"{k}/{n}",
            "--model", a.model, "--sweep", f.name, "--cache", f"{prefix}-{os.path.basename(a.model)}.cache{k if n > 1 else ''}.json"], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)))
    events = {}
    for kind, prefix, out, p in procs:
        assert p.wait() == 0, kind
        for i, run in enumerate(json.load(open(out))["runs"]): events.setdefault((kind, prefix), {}).setdefault(i, []).extend(run["events"])
        os.unlink(out)
    for (kind, prefix), runs in events.items():
        spec = json.load(open(prefix + ".json"))
        for i, row in enumerate(rows):
            for name, h in (("all", None), ("tune", 0), ("check", 1)):
                row[f"{kind}/{name}"] = score(*part(spec, runs[i], h), lambda e: accepted(e, policy), late=a.late)
    if a.out: json.dump(rows, open(a.out, "w"))
    def utility(r, part="tune"):
        u = 0
        for k in ("isolated", "continuous"):
            s = r.get(f"{k}/{part}")
            if s: u += (s["correct"] - 3 * s["wrong"] - s["duplicate"]) / s["signs"]
        return u
    rows.sort(key=utility, reverse=True)
    for r in rows[:a.top]:
        line = []
        for k in ("isolated", "continuous"):
            for p in ("tune", "check"):
                s = r.get(f"{k}/{p}")
                if s: line.append(f"{k[:3]}/{p} {s['correct']:4d}/{s['signs']} w{s['wrong']:3d} d{s['duplicate']:2d}" + (f" u{s['unknown_accepted']}/{s['unknown']}" if s["unknown"] else ""))
        s = r.get("motion/all")
        if s: line.append(f"negatives {s['motion_accepts'] + s['unknown_accepted']}/{s['motion_items'] + s['unknown']} in {s['minutes']} min")
        print(f"{utility(r):6.3f}", " | ".join(line), json.dumps(r["options"]))


if __name__ == "__main__": main()
