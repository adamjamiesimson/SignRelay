"""Table of live_policy.sh results against Sprint 2.  python live_policy.py WORK_DIR S2_EVENTS_SUFFIX STREAM_PREFIX ..."""
import glob, json, os, sys
sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), "../../engine-v3/bench"))
from score_streams import score  # noqa: E402
w, suf, *S = sys.argv[1:]; f = lambda r: f"right {r['correct'] / r['signs']:.3f} wrong {r['wrong']:3d} unknown {r['unknown_accepted']:3d} false {r['wrong'] + r['unknown_accepted'] + r['stray']:3d}"
sc = {s: json.load(open(s + ".json")) for s in S}; run = lambda s, e: score(sc[s], json.load(open(e))["events"], lambda x: True)
print("S2".ljust(18), " | ".join(f(run(s, s + suf)) for s in S))
for d in sorted(glob.glob(w + "/*,*")): print(os.path.basename(d).ljust(18), " | ".join(f(run(s, f"{d}/{os.path.basename(s)}.json")) for s in S))
