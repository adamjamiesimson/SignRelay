"""Pack extracted landmarks for the TypeScript benchmark.

Usage: python export_clips.py plan.json LM_DIR OUT_PREFIX
Writes OUT_PREFIX.bin (float32, per clip [T, 75, 4]: 42 hand points xyz+score, 33 pose points
xyz+visibility, NaN = missing) and OUT_PREFIX.json. Exact duplicate recordings are dropped.
"""
import glob, json, os, sys
import numpy as np

plan, lm, out = sys.argv[1:4]
status = {}
for f in glob.glob(f"{lm}/status-*.jsonl"):
    for line in open(f):
        r = json.loads(line); status[r["key"]] = r
meta, seen, dropped, offset = [], {}, [], 0
with open(out + ".bin", "wb") as sink:
    for r in json.load(open(plan)):
        key = f"{r['split']}/{r['sign']}/{r['file'][:-4]}"
        s = status.get(key)
        if s is None: dropped.append([key, "not extracted yet"]); continue
        if s["status"] != "ok": dropped.append([key, s.get("reason")]); continue
        if s["sha256"] in seen: dropped.append([key, f"duplicate of {seen[s['sha256']]}"]); continue
        seen[s["sha256"]] = key
        z = np.load(f"{lm}/{key}.npz")
        T = len(z["hands"])
        a = np.full((T, 75, 4), np.nan, np.float32)
        a[:, :42, :3] = z["hands"].astype(np.float32).reshape(T, 42, 3)
        a[:, :42, 3] = np.repeat(z["hand_score"].astype(np.float32), 21, axis=1)
        a[:, 42:] = z["pose"].astype(np.float32)
        a.tofile(sink)
        meta.append({k: r.get(k) for k in ("signer", "label", "role", "order", "known_to_general", "confusable", "new_day", "recorded", "primary", "oov_group")}
                    | {"key": key, "offset": offset, "frames": T, "width": int(z["width"]), "height": int(z["height"])})
        offset += T
json.dump({"clips": meta, "dropped": dropped}, open(out + ".json", "w"))
print(len(meta), "clips,", len(dropped), "dropped", dropped[:5])
