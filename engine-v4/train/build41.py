"""V4.1 stores next to the V4 ones: SWL-LSE and motion capture for track L, and the people-based subsets of ASL Citizen for measuring.

  python build41.py DATA_ENGINE_DIR SIGNDATA_HOME V4_CACHE OUT_DIR [--subset PLAN.json NAME ...]

swl_train    Spanish signs. `sign` is lse-NNN and only ever feeds a separate, discarded output.
slma_train   Motion capture seen by a virtual camera. `sign` is a vocabulary word when the archive's name matches it, "__outside__" for an
             ASL sign that is no variant of any vocabulary word; everything in between (e.g. "Book Extended") is left out.
Only rows their manifests mark training_eligible. z is stored as delivered; data41.py applies width / longer side.
"""
import argparse, gzip, json, os, re, sys
from multiprocessing import Pool
import numpy as np
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from clip4 import assign, gather  # noqa: E402
from data import vocabulary  # noqa: E402

n = lambda s: re.sub("[^A-Z]", "", s.upper())
OTHER_SENSE = {"BEAR": ("birth", "support"), "BREAK": ("pause",), "BALL": ("dance",)}      # same English word, another sign


def label(name, ix, words):
    base = re.sub(r"\(.*?\)", " ", name); base = re.sub(r"\b\d+\s*$", "", base.strip()).strip(); w = n(base); note = " ".join(re.findall(r"\((.*?)\)", name)).lower()
    if w in ix: return None if any(k in note for k in OTHER_SENSE.get(ix[w], ())) else ix[w]
    return None if {n(t) for t in re.split(r"[\s,/-]+", base) if t} & words else "__outside__"


def one(a):
    path, m = a; p, d = gather(np.load(path)); h = int(np.isfinite(p[:, [0, 21], 0]).any(1).sum()); return m | {"frames": len(p), "hand_frames": h}, p.astype(np.float16), assign(p).astype(np.float16), d


def write(out, split, got):
    off = np.cumsum([0] + [len(g[1]) for g in got]); np.savez(f"{out}/{split}.npz", raw=np.concatenate([g[1] for g in got]), pts=np.concatenate([g[2] for g in got]), dropped=np.concatenate([g[3] for g in got]), offsets=off.astype(np.int64)); json.dump([g[0] for g in got], open(f"{out}/{split}.json", "w")); print(split, len(got), "clips", off[-1], "frames", flush=True)


def main():
    ap = argparse.ArgumentParser(); [ap.add_argument(k) for k in ("engine", "home", "v4", "out")]; ap.add_argument("--subset", nargs="*", default=[]); a = ap.parse_args(); os.makedirs(a.out, exist_ok=True); rd = lambda f: [json.loads(x) for x in gzip.open(f"{a.engine}/manifests/{f}.jsonl.gz")]
    for i in range(0, len(a.subset), 2):
        rows = json.load(open(a.subset[i])); src = "aslc_train"; meta = json.load(open(f"{a.v4}/{src}.json")); z = np.load(f"{a.v4}/{src}.npz"); o, raw, pts, dr = (z[k] for k in ("offsets", "raw", "pts", "dropped")); at = {m["key"]: j for j, m in enumerate(meta)}
        write(a.out, a.subset[i + 1], [(meta[j] | {"role": r["role"], "key": r["key"]}, raw[o[j]:o[j + 1]], pts[o[j]:o[j + 1]], dr[o[j]:o[j + 1]]) for r in rows for j in [at[r["key"]]]])
    if a.subset: return
    classes, mp = vocabulary(); ix = {n(k): classes[v] for k, v in mp.items() if isinstance(v, int)} | {n(c): c for c in classes}; words = {n(t) for k in list(mp) + classes for t in re.split(r"[\s-]+", k)} | set(ix) | {n(k) for k in mp}
    with Pool(4) as pool:
        J = [(f"{a.home}/{r['landmarks']}", {"key": f"swl_train/{r['recording_id']}", "split": "swl_train", "sign": "lse-" + r["landmarks"].split("/")[-2], "signer": r["session_id"], "sha256": r["recording_id"], "width": 480, "height": 480, "licence": "CC BY 4.0"}) for r in rd("swl-lse-train") if r["training_eligible"]]
        got = [g for g in pool.imap(one, J, 64) if g[0]["hand_frames"] >= 3]; write(a.out, "swl_train", got); J = []
        for r in rd("slma-synthetic"):
            s = label(r["label_original"], ix, words) if r["training_eligible"] else None
            if s: J.append((f"{a.home}/{r['landmarks']}", {"key": f"slma_train/{r['recording_id']}", "split": "slma_train", "sign": s, "signer": "sg1", "sha256": r["recording_id"], "width": r["width"], "height": r["height"], "licence": "CC0", "hands": r["hand_count"]}))
        got = [g for g in pool.imap(one, J, 64) if g[0]["hand_frames"] >= 3]; write(a.out, "slma_train", got); print("vocabulary words", len({g[0]["sign"] for g in got} - {"__outside__"}), "views", sum(g[0]["sign"] != "__outside__" for g in got))


if __name__ == "__main__": main()
