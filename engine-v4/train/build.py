"""Extracted .npz files -> one store per split: raw (V3 slots), assigned (V4 slots), offsets, metadata. Exact duplicates removed.

  python build.py LM_DIR[,LM_DIR...] OUT_DIR SPLIT [SPLIT...]
Quality control: clips that failed, show no hand, or show a hand in fewer than 3 frames are listed in <split>.excluded.json. They are
left out of training and kept (as misses) in development and test splits.
"""
import glob, json, os, sys, zipfile
from multiprocessing import Pool
import numpy as np
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from clip4 import assign, gather  # noqa: E402

KEEP = ("key", "split", "sign", "signer", "sha256", "frames", "hand_frames", "width", "height", "duration", "role", "aslc_gloss")


def one(a):
    d, r = a
    try: p, dropped = gather(np.load(f"{d}/{r['key']}.npz"))
    except (zipfile.BadZipFile, FileNotFoundError, KeyError) as e: return r, None, repr(e)
    return r, (p.astype(np.float16), assign(p).astype(np.float16), dropped), None


def main(dirs, out, splits):
    os.makedirs(out, exist_ok=True); status = {}
    for d in dirs.split(","):
        for f in glob.glob(f"{d}/status-*.jsonl"):
            for line in open(f):
                try: r = json.loads(line)
                except ValueError: continue
                if r["split"] in splits and (r["key"] not in status or r["status"] == "ok"): status[r["key"]] = (d, r)
    for s in splits:
        rows = sorted((v for v in status.values() if v[1]["split"] == s), key=lambda v: v[1]["key"]); bad, good, seen = [], [], {}
        for d, r in rows:
            if r["status"] != "ok": bad.append({"key": r["key"], "reason": r.get("reason", "error")}); continue
            if r["sha256"] in seen: bad.append({"key": r["key"], "reason": "duplicate of " + seen[r["sha256"]]}); continue
            seen[r["sha256"]] = r["key"]
            if "train" in s and r["hand_frames"] < 3: bad.append({"key": r["key"], "reason": f"{r['hand_frames']} hand frames"}); continue
            good.append((d, r))
        meta, raw, asg, drp, off = [], [], [], [], [0]
        with Pool(4) as pool:
            for r, x, err in pool.imap(one, good, 64):
                if err: bad.append({"key": r["key"], "reason": err}); continue
                raw.append(x[0]); asg.append(x[1]); drp.append(x[2]); off.append(off[-1] + len(x[0])); meta.append({k: r[k] for k in KEEP if k in r})
        np.savez(f"{out}/{s}.npz", raw=np.concatenate(raw), pts=np.concatenate(asg), dropped=np.concatenate(drp), offsets=np.array(off, np.int64))
        json.dump(meta, open(f"{out}/{s}.json", "w")); json.dump(bad, open(f"{out}/{s}.excluded.json", "w"), indent=0); print(s, len(meta), "clips", off[-1], "frames,", len(bad), "excluded", flush=True)


if __name__ == "__main__": main(sys.argv[1], sys.argv[2], sys.argv[3:])
