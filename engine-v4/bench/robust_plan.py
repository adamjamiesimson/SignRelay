"""Pixel-level stress versions of 30 known H4-aslc clips per signer (lowest hash first).  python robust_plan.py H4-aslc.json OUT_DIR"""
import collections, hashlib, json, sys
COND = {"far": "scale=trunc(iw/4)*2:-2,pad=iw*2:ih*2:(ow-iw)/2:(oh-ih)/2", "dark": "eq=brightness=-0.25:contrast=0.6,noise=alls=12:allf=t"}
by = collections.defaultdict(list)
for r in sorted((r for r in json.load(open(sys.argv[1])) if r["role"] == "known"), key=lambda r: hashlib.sha256(("v4-robust|" + r["file"]).encode()).hexdigest()): by[r["signer"]].append(r)
for c, vf in COND.items():
    p = [dict(r, split=f"aslc_h4_{c}", condition=c, vf_pre=vf) for s in sorted(by) for r in by[s][:30]]; json.dump(p, open(f"{sys.argv[2]}/H4-aslc-{c}.json", "w")); print(c, len(p), hashlib.sha256("\n".join(r["file"] for r in p).encode()).hexdigest()[:16])
