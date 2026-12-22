"""Fake-camera reel of signs without pauses, for scripts/diagnostics/run-engine-comparison.mjs, and its scorer.

  python continuous_reel.py make CACHE PLAN.json VIDEO_DIR OUT_PREFIX [--per-signer 2]
  python continuous_reel.py score TRUTH.json REPORT.json

CONSTRUCTED: phrases of 4 signs by one validation signer; every recording is cut to the frames with a hand in signing space and
the cuts are hard, so hands jump between signs. It checks the whole browser path; the landmark benchmark is the measurement."""
import argparse, hashlib, json, os, subprocess, sys, urllib.request
import numpy as np
HERE = os.path.dirname(os.path.abspath(__file__)); sys.path[:0] = [f"{HERE}/../pipeline", HERE]
import labels  # noqa: E402
from make_streams import signing  # noqa: E402
from score_streams import score  # noqa: E402
W, H, FPS, PREROLL, GAP = 640, 480, 15, 44 * 15, 30
GRAY = b"FRAME\n" + b"\x7e" * (W * H) + b"\x80" * (W * H // 2)


def make(a):
    z = np.load(f"{a.cache}/val.npz"); meta = json.load(open(f"{a.cache}/val.json")); o, p = z["offsets"], z["pts"]
    classes, mp = labels.build(json.load(open(f"{HERE}/../vocabulary/popsign_signs.json")), labels.load_policy())
    plan = {r["file"][:-4]: r["url"] for r in json.load(open(a.plan))}; by = {}
    for i, m in enumerate(meta):
        t = mp.get(m["sign"]); f = m["key"].split("/")[-1]
        if isinstance(t, int) and f in plan: by.setdefault(m["signer"], []).append((hashlib.sha256(("s02-reel|" + m["key"]).encode()).hexdigest(), i, classes[t], plan[f]))
    os.makedirs(a.videos, exist_ok=True); n = PREROLL; segments = []
    with open(a.out + ".y4m", "xb") as out:
        out.write(f"YUV4MPEG2 W{W} H{H} F{FPS}:1 Ip A1:1 C420jpeg\n".encode()); out.write(GRAY * PREROLL)
        for signer in sorted(by):
            rows, used = sorted(by[signer]), 0
            for ph in range(a.per_signer):
                k = 0
                while k < 4:
                    _, i, label, url = rows[used]; used += 1
                    e = np.nonzero(signing(p[o[i]:o[i + 1]].astype(np.float32)))[0]
                    if len(e) < 5: continue
                    path = f"{a.videos}/{os.path.basename(url)}"
                    if not os.path.exists(path): open(path, "wb").write(urllib.request.urlopen(url, timeout=60).read())
                    vf = f"fps={FPS},trim=start_frame={e[0]}:end_frame={e[-1] + 1},scale={W}:{H}:force_original_aspect_ratio=decrease,pad={W}:{H}:(ow-iw)/2:(oh-ih)/2:color=0x808080,setsar=1,format=yuv420p"
                    raw = subprocess.run(["ffmpeg", "-v", "error", "-i", path, "-an", "-vf", vf, "-f", "rawvideo", "pipe:1"], capture_output=True, check=True).stdout
                    size = W * H * 3 // 2; frames = len(raw) // size
                    for j in range(frames): out.write(b"FRAME\n" + raw[j * size:(j + 1) * size])
                    segments.append({"trial_id": meta[i]["key"].split("/")[-1], "label": label, "category": f"{signer}-{ph}", "start": n / FPS, "end": (n + frames) / FPS, "source": url, "license": "CC BY 4.0"})
                    n += frames; k += 1
                out.write(GRAY * GAP); n += GAP
        out.write(GRAY * 45); n += 45
    json.dump({"width": W, "height": H, "fps": FPS, "duration": n / FPS, "segments": segments}, open(a.out + ".json", "w"), indent=1); print(len(segments), "signs", n / FPS, "s")


def rate(a):
    truth = json.load(open(a.truth))["segments"]; r = json.load(open(a.report))
    events = [e for row in r["intervals"] for e in row["events"]] + r["idleEvents"]
    spec = {"streams": [{"signer": "reel", "truth": [{"key": s["trial_id"], "label": s["label"], "role": "known", "start": s["start"] * 1000, "end": s["end"] * 1000, "clip": [s["start"] * 1000, s["end"] * 1000]} for s in truth]}]}
    ev = [{"stream": 0, "t": e["outputAt"] * 1000, "best": e["label"]} for e in events if e["status"] == "accepted"]
    for late in (1000, 2500): print("late", late, json.dumps(score(spec, sorted(ev, key=lambda e: e["t"]), lambda e: True, late=late)))
    print("fps", r["tracking"]["analysedOrForwardedFps"], "errors", r["runtimeErrors"], r["performance"])


if __name__ == "__main__":
    ap = argparse.ArgumentParser(); s = ap.add_subparsers(required=True)
    m = s.add_parser("make"); [m.add_argument(k) for k in ("cache", "plan", "videos", "out")]; m.add_argument("--per-signer", type=int, default=2); m.set_defaults(f=make)
    q = s.add_parser("score"); q.add_argument("truth"); q.add_argument("report"); q.set_defaults(f=rate)
    a = ap.parse_args(); a.f(a)
