"""Rebuild only the four frozen public regression reels, with Windows startup padding."""
import hashlib
import json
from pathlib import Path
import runpy
import sys
from urllib.request import Request, urlopen

build = runpy.run_path("scripts/diagnostics/build-engine-comparison-reel.py")
build["make_reel"].__globals__["PREROLL_FRAMES"] = 44 * 15
root = Path("work/reels")
root.mkdir(parents=True, exist_ok=True)
for k in sys.argv[1:] or ["shared", "broad", "A", "B"]:
    assert k in ("shared", "broad", "A", "B")
    plan = Path("docs/showcase-2026-11-26/engine-comparison-development.json" if len(k)>1
                else "docs/sprint-2026-11-23/development-cohort.json")
    for r in json.loads(plan.read_text())[k]:
        if r["source"].startswith("https:"):
            continue
        # Read only the previously exposed v1 byte ranges, never an entire split.
        assert r["source"] in ("popsign-project-holdout-manifest.json", "popsign-development-2026-10-16.json")
        legacy = json.loads((Path("docs/evaluation")/r["source"]).read_text())
        row = next(x for x in legacy if x["recording_sha256"] == r["sha256"])
        path = Path(r["video"])
        assert path.parts[:2] == ("evaluation","videos") and ".." not in path.parts
        if path.exists():
            continue
        start, n = row["archive_offset"], row["bytes"]
        assert row["source"].startswith("https://signdata.cc.gatech.edu/data/popsign_v1_0/game/")
        with urlopen(Request(row["source"], headers={"Range": f"bytes={start}-{start+n-1}"}), timeout=60) as f:
            data = f.read(n)
        if hashlib.sha256(data).hexdigest() != r["sha256"]:
            raise ValueError("v1 checksum mismatch")
        path.parent.mkdir(exist_ok=True, parents=True)
        path.write_bytes(data)
    build["make_reel"](plan, root/f"{k}-pad.y4m", root/f"{k}-pad.json", k, True)
