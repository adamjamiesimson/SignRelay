"""Deterministic FSBoard fingerspelling windows (CC BY 4.0): non-vocabulary motion.

fs_train: publisher train signers -> UNKNOWN training negatives. fs_cal: publisher validation signers -> threshold
calibration. Windows of 1.0-3.0 s start at a hashed offset inside the clip.
  python plan_fsboard.py DATA_DIR
"""
import collections, hashlib, json, subprocess, sys
BASE = "https://signdata.cc.gatech.edu/data/fsboard/daun_v3"
u = lambda s: int(hashlib.sha256(s.encode()).hexdigest()[:8], 16) / 2**32
if __name__ == "__main__":
    D = sys.argv[1]; rows = []
    for part, split, per in (("train", "fs_train", 8), ("validation", "fs_cal", 8)):
        subprocess.run(["curl", "-sS", "--fail", "-m", "120", "-C", "-", "-o", f"{D}/fs/{part}.json", f"{BASE}/metadata/daun_v3-{part}.json"], check=False)
        by = collections.defaultdict(list)
        for r in json.load(open(f"{D}/fs/{part}.json")):
            if not r["sensitiveContent"] and r["clipFileSize"] < 9e6 and r["clipEndTimeS"] - r["clipStartTimeS"] > 3.2: by[r["signerId"]].append(r)
        for s in sorted(by):
            for r in sorted(by[s], key=lambda r: u("s02-fs|" + r["clipFilename"]))[:per]:
                n = r["clipFilename"]; dur = 1 + 2 * u("d|" + n); total = r["clipEndTimeS"] - r["clipStartTimeS"]
                rows.append({"split": split, "sign": "__fingerspelling__", "file": n, "signer": s, "url": f"{BASE}/video_clips/daun_v3-{part}/{n}",
                             "window_start": round(u("o|" + n) * (total - dur), 3), "window_dur": round(dur, 3)})
    json.dump(rows, open(f"{D}/popsign/plan-FS.json", "w"))
    print(len(rows), {s: (sum(r["split"] == s for r in rows), len({r["signer"] for r in rows if r["split"] == s})) for s in ("fs_train", "fs_cal")})
