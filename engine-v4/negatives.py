"""Freeze or rehydrate a development-only PopSign negative manifest. No test directory access."""
import concurrent.futures
import hashlib
import json
import re
import time
import sys
from pathlib import Path
from urllib.request import urlopen

sys.path.insert(0, str(Path("engine-v3/pipeline").resolve()))
from plan import tranche
from list_popsign import BASE, NAME

def read(path):
    return json.loads(Path(path).read_text(encoding="utf8"))

signs = read("engine-v3/vocabulary/policy.json")["unknown_signs"]["calibration_only"]
known = [r for k in ("shared", "broad", "A", "B") for r in read(
    f"docs/sprint-2026-11-23/evidence/replay/cand-{k}.json")["intervals"]]
exclude = {r["source"] for r in known}
val_ids = {s.split("/")[-1][:4] for s in exclude if s.startswith(BASE + "/val/")}
def download(url):
    for i in range(5):
        try:
            with urlopen(url, timeout=60) as response:
                assert response.geturl() == url
                return response.read(32*1024*1024)
        except OSError as err:
            print(url, err, flush=True)
            if i == 4:
                raise
            time.sleep(3 * 2**i)

def select(sign):
    result = []
    for split in ("train", "val"):
        url = f"{BASE}/{split}/{sign}/"
        rows = [dict(split=split, sign=sign, file=f, signer=f[:4], source=url+f)
                for f in sorted(set(re.findall(r'href="([^"/]+)/?"', download(url).decode()))) if NAME.fullmatch(f)]
        if not rows:
            raise ValueError(url)
        if split == "train":
            rows = tranche(rows, split, 1, 0, 6)
        else:
            rows = sorted((r for r in rows if r["source"] not in exclude),
                          key=lambda r: hashlib.sha256(("sr-dec26-neg:"+r["file"]).encode()).digest())[:6]
        result.extend(rows)
    return result

def fetch(row):
    split, sign, name = row["split"], row["sign"], row["file"]
    assert sign in signs and split in ("train", "val") and NAME.fullmatch(name)
    url = f"{BASE}/{split}/{sign}/{name}"
    assert row["source"] == url and url not in exclude and row["signer"] == name[:4]
    path = Path("work/negatives") / split / sign / name
    path.parent.mkdir(exist_ok=True, parents=True)
    if path.exists():
        data = path.read_bytes()
    else:
        data = download(url)
    assert 0 < len(data) < 32*1024*1024
    digest = hashlib.sha256(data).hexdigest()
    assert digest == row.get("sha256", digest)
    if not path.exists():
        path.write_bytes(data)
    return dict(row, video=path.as_posix(), label=sign.upper(), sha256=digest, license="CC BY 4.0",
                category="out_of_vocabulary", trial_id=split+"-"+digest[:12])

if __name__ == "__main__":
    manifest = Path(sys.argv[1])
    with concurrent.futures.ThreadPoolExecutor(4) as pool:
        rows = read(manifest) if manifest.exists() else [r for group in pool.map(select, signs) for r in group]
        train_ids = {r["signer"] for r in rows if r["split"] == "train"}
        val_ids.update(r["signer"] for r in rows if r["split"] == "val")
        assert train_ids.isdisjoint(val_ids)
        print(len(rows), "clips", len(train_ids), len(val_ids), "participant prefixes", flush=True)
        verified = list(pool.map(fetch, rows))
    hashes = {r["sha256"] for r in verified}
    assert len(hashes) == len(rows) and hashes.isdisjoint(r["sha256"] for r in known)
    if manifest.exists():
        assert verified == rows
    else:
        manifest.write_text(json.dumps(verified, indent=1)+"\n", encoding="utf8")
    print("verified", len(verified))


