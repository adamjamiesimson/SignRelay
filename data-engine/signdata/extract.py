"""Video -> landmarks with the models, frame rate and image size the browser uses (see docs/data/PREPROCESSING.md).

Output is a superset of engine-v3/pipeline/extract.py, so build_cache.py reads it unchanged. Added keys:
  obs, obs_label, obs_score   every detected hand in detection order, with MediaPipe's label (0 Left, 1 Right, -1 none)
  obs_world, pose_world       metric 3-D landmarks (hip- or hand-centred metres), independent of image aspect ratio
  left_right [T,2]            which observation is the signer's left / right hand (signdata.hands.identify)
  frame_ok [T]                False when no person was found: a missing frame, kept in place with its timestamp

  python -m signdata extract PLAN.json OUTDIR [--workers 4] [--limit N]

Resumable: a clip that has a status line is not processed again. Failures get a status line with the reason. The source video is
deleted after hashing and extraction unless it was already a local file.
"""
import hashlib, json, os, subprocess, tempfile, time
from concurrent.futures import ThreadPoolExecutor

import numpy as np

from . import data_home, fetch, hands as H

FPS, LONG_SIDE, VERSION = 15.0, 480, "signdata-extract-1"
MODELS = {"hand_landmarker.task": ("hand_landmarker/hand_landmarker/float16/1", "fbc2a30080c3c557093b5ddfc334698132eb341044ccee322ccf8bcf3607cde1"),
          "pose_landmarker_lite.task": ("pose_landmarker/pose_landmarker_lite/float16/1", "59929e1d1ee95287735ddd833b19cf4ac46d29bc7afddbbf6753c459690d574a")}


def models(home=None):
    d = os.environ.get("SIGNRELAY_MODELS") or os.path.join(home or data_home(), "models")
    for f, (path, sha) in MODELS.items(): fetch.download(f"https://storage.googleapis.com/mediapipe-models/{path}/{f}", os.path.join(d, f), sha)
    return d


def probe(path):
    out = subprocess.run(["ffprobe", "-v", "error", "-select_streams", "v:0", "-show_entries", "stream=width,height,avg_frame_rate,r_frame_rate,nb_frames,codec_name:stream_side_data=rotation:format=duration",
                          "-of", "json", path], capture_output=True, text=True, check=True).stdout
    j = json.loads(out); s = j["streams"][0]; w, h = int(s["width"]), int(s["height"])
    rot = next((int(d["rotation"]) for d in s.get("side_data_list") or [] if "rotation" in d), 0)
    if abs(rot) in (90, 270): w, h = h, w
    num, den = (s.get("r_frame_rate") or "0/1").split("/")
    return {"width": w, "height": h, "rotation": rot, "codec": s.get("codec_name"), "fps": float(num) / float(den or 1), "nb_frames": int(s.get("nb_frames") or 0),
            "duration": float(j.get("format", {}).get("duration") or 0)}


def out_size(w, h, long_side=LONG_SIDE):
    s = long_side / max(w, h); return int(round(w * s / 2) * 2), int(round(h * s / 2) * 2)


def decode(path, ow, oh, start=None, dur=None):
    win = (["-ss", f"{start:.3f}"] if start is not None else []) + (["-t", f"{dur:.3f}"] if dur is not None else [])
    raw = subprocess.run(["ffmpeg", "-v", "error", "-threads", "1", *win, "-i", path, "-vf", f"fps={FPS:g},scale={ow}:{oh}:flags=area", "-f", "rawvideo", "-pix_fmt", "rgb24", "-"],
                         capture_output=True, check=True).stdout
    return np.frombuffer(raw, np.uint8).reshape(-1, oh, ow, 3)


def aspect(p, w, h):
    """x and y in units of the longer image side. z is left as MediaPipe reports it (relative to image width)."""
    q = np.array(p, np.float32); L = max(w, h); q[..., 0] *= w / L; q[..., 1] *= h / L; return q


class Tracker:
    def __init__(self, model_dir):
        import mediapipe as mp
        from mediapipe.tasks import python as t
        from mediapipe.tasks.python import vision as v
        self.mp, self.v, self.base = mp, v, lambda f: t.BaseOptions(model_asset_path=os.path.join(model_dir, f))

    def run(self, frames, fps=FPS):
        mp, v, V, T = self.mp, self.v, self.v.RunningMode.VIDEO, len(frames)
        nan = lambda *s: np.full(s, np.nan, np.float32)
        obs, world, lab, score = nan(T, 2, 21, 3), nan(T, 2, 21, 3), np.full((T, 2), -1, np.int8), np.zeros((T, 2), np.float32)
        pose, pw, ts = nan(T, 33, 4), nan(T, 33, 3), np.array([round(i * 1000 / fps) for i in range(T)], np.int64)
        # New graphs per clip: tracking state must not leak between recordings.
        with v.HandLandmarker.create_from_options(v.HandLandmarkerOptions(base_options=self.base("hand_landmarker.task"), running_mode=V, num_hands=2)) as hand, \
             v.PoseLandmarker.create_from_options(v.PoseLandmarkerOptions(base_options=self.base("pose_landmarker_lite.task"), running_mode=V)) as body:
            for i, f in enumerate(frames):
                im = mp.Image(image_format=mp.ImageFormat.SRGB, data=np.ascontiguousarray(f))
                r = hand.detect_for_video(im, int(ts[i]))
                for k, (lm, lw, hd) in enumerate(zip(r.hand_landmarks, r.hand_world_landmarks, r.handedness)):
                    obs[i, k] = [[p.x, p.y, p.z] for p in lm]; world[i, k] = [[p.x, p.y, p.z] for p in lw]
                    lab[i, k] = 0 if hd[0].category_name == "Left" else 1; score[i, k] = hd[0].score
                r = body.detect_for_video(im, int(ts[i]))
                if r.pose_landmarks:
                    pose[i] = [[p.x, p.y, p.z, p.visibility] for p in r.pose_landmarks[0]]
                    pw[i] = [[p.x, p.y, p.z] for p in r.pose_world_landmarks[0]]
        return pack(obs, world, lab, score, pose, pw, ts)


def pack(obs, world, lab, score, pose, pose_world, ts):
    """Observations -> the engine-v3 slots plus the added keys. Pure numpy, so it is unit-tested without MediaPipe."""
    T = len(obs); slots, ss, dropped = np.full((T, 2, 21, 3), np.nan, np.float32), np.zeros((T, 2), np.float32), np.full((T, 21, 3), np.nan, np.float32)
    for i in range(T):
        for k in range(obs.shape[1]):
            s = lab[i, k]
            if s < 0: continue
            if ss[i, s] >= score[i, k]: dropped[i] = obs[i, k]; continue
            if ss[i, s] > 0: dropped[i] = slots[i, s]
            slots[i, s] = obs[i, k]; ss[i, s] = score[i, k]
    f = lambda a: a.astype(np.float16)
    return dict(hands=f(slots), hand_score=f(ss), hand_dropped=f(dropped), pose=f(pose), face=np.full((T, 478, 3), np.nan, np.float16), ts_ms=ts,
                obs=f(obs), obs_label=lab, obs_score=f(score), obs_world=f(world), pose_world=f(pose_world), frame_ok=np.isfinite(pose[:, 0, 0]) | np.isfinite(obs[:, :, 0, 0]).any(1))


def finish(res, w, h):
    """Adds left_right and returns (arrays, summary) for the status line."""
    obs, pose = aspect(res["obs"], w, h), aspect(res["pose"], w, h); who = H.identify(obs, res["obs_label"], res["obs_score"], pose, res["ts_ms"])
    res["left_right"] = who["index"].astype(np.int8); lr = H.gather(obs, who["index"])
    up = np.isfinite(res["pose"][:, 11:17, 0].astype(np.float32)) & (res["pose"][:, 11:17, 3].astype(np.float32) >= .5)
    return res, {"frames": len(obs), "missing_frames": int((~res["frame_ok"]).sum()), "hand_frames": int(np.isfinite(lr[:, :, 0, 0]).any(1).sum()), "pose_frames": int(np.isfinite(res["pose"][:, 0, 0].astype(np.float32)).sum()),
                 "face_frames": 0, "same_label_frames": int(np.isfinite(res["hand_dropped"][:, 0, 0].astype(np.float32)).sum()), **H.two_hand_stats(lr),
                 "upper_body_completeness": round(float(up.mean()), 4) if len(up) else 0.0, "identity_basis": who["basis"], "label_agreement": who["agreement"], "double_detections": who["doubles"]}


def key(r): return f"{r['split']}/{r['sign']}/{os.path.splitext(r['file'])[0]}"


def save(path, w, h, res):
    os.makedirs(os.path.dirname(path), exist_ok=True)
    np.savez_compressed(path + ".tmp.npz", width=w, height=h, fps=FPS, **res); os.replace(path + ".tmp.npz", path)


def load(path):
    """npz -> aspect-corrected arrays by physical hand: hands [T,2,21,3] (left, right), pose [T,33,4], ts_ms, frame_ok."""
    z = np.load(path); w, h = float(z["width"]), float(z["height"]); obs = aspect(z["obs"], w, h)
    return {"hands": H.gather(obs, z["left_right"]), "pose": aspect(z["pose"], w, h), "ts_ms": z["ts_ms"], "frame_ok": z["frame_ok"], "z_to_long_side": w / max(w, h)}


def _source(row, tmp):
    if row.get("path"): return row["path"], False
    dest = os.path.join(tmp, hashlib.sha256(key(row).encode()).hexdigest()[:20] + os.path.splitext(row["file"])[1])
    if row.get("zip_member"):
        with open(dest, "wb") as f: f.write(fetch.zip_member(row["zip_url"], row["zip_member"]))
    else: fetch.download(row["url"], dest, timeout=300)
    return dest, True


def _worker(wid, rows, outdir, status, model_dir):
    tr = Tracker(model_dir); tmp = tempfile.mkdtemp(prefix=f"sd{wid}-", dir="/dev/shm" if os.path.isdir("/dev/shm") else None)
    with ThreadPoolExecutor(1) as pool, open(status, "a") as log:       # one clip is fetched ahead while the current one is tracked
        nxt = pool.submit(_source, rows[0], tmp) if rows else None
        for i, row in enumerate(rows):
            cur, nxt, t0 = nxt, pool.submit(_source, rows[i + 1], tmp) if i + 1 < len(rows) else None, time.time()
            rec = {"key": key(row), "extractor": VERSION, **{k: v for k, v in row.items() if k not in ("url", "path")}}; path = None
            try:
                path, temp = cur.result(); rec.update(sha256=fetch.sha256_file(path), bytes=os.path.getsize(path)); m = probe(path); rec.update(m)
                ow, oh = out_size(m["width"], m["height"]); rec["analysis_size"] = [ow, oh]
                frames = decode(path, ow, oh, row.get("window_start"), row.get("window_dur"))
                if not len(frames): raise ValueError("no decodable frames")
                res, info = finish(tr.run(frames), ow, oh); rec.update(info); save(os.path.join(outdir, key(row) + ".npz"), ow, oh, res); rec["status"] = "ok"
            except Exception as e:                                       # recorded, never silently dropped
                rec.update(status="error", reason=repr(e)[:300]); temp = path is not None and not row.get("path")
            if path and temp and os.path.exists(path): os.remove(path)
            rec["seconds"] = round(time.time() - t0, 2); log.write(json.dumps(rec) + "\n"); log.flush()


def statuses(outdir):
    """Latest status per clip. status-refresh.jsonl is read last, so it replaces the summary written during extraction."""
    out = {}
    for f in sorted((x for x in os.listdir(outdir) if x.startswith("status-") and x.endswith(".jsonl")), key=lambda x: (x == "status-refresh.jsonl", x)):
        for line in open(os.path.join(outdir, f)):
            try: r = json.loads(line)
            except ValueError: continue                                  # a line cut off by a crash: that clip is simply redone
            out[r["key"]] = r
    return out


def refresh(outdir):
    """Recompute hand identity and the derived summary from the stored observations, e.g. after hands.py changed. No video needed."""
    recs = statuses(outdir); n = 0
    with open(os.path.join(outdir, "status-refresh.jsonl"), "w") as log:
        for k, r in recs.items():
            path = os.path.join(outdir, k + ".npz")
            if r["status"] == "ok" and os.path.exists(path):
                z = np.load(path); w, h = int(z["width"]), int(z["height"]); res, info = finish({f: z[f] for f in z.files if f not in ("width", "height", "fps")}, w, h)
                n += not np.array_equal(z["left_right"], res["left_right"]); save(path, w, h, res); r = {**r, **info}
            log.write(json.dumps(r) + "\n")
    print(f"{len(recs)} clips, hand identity changed in {n}"); return n


def run(plan, outdir, workers=4, limit=0, retry_errors=False):
    from multiprocessing import get_context
    os.makedirs(outdir, exist_ok=True); done = {k for k, r in statuses(outdir).items() if r["status"] == "ok" or not retry_errors}
    rows = json.load(open(plan)); todo = [r for r in rows if key(r) not in done]; todo = todo[:limit] if limit else todo
    print(f"{len(rows)} planned, {len(rows) - len([r for r in rows if key(r) not in done])} done, {len(todo)} to do", flush=True)
    if not todo: return 0
    d = models(); ctx = get_context("spawn"); n = min(workers, len(todo))
    ps = [ctx.Process(target=_worker, args=(i, todo[i::n], outdir, os.path.join(outdir, f"status-{os.getpid()}-{i}.jsonl"), d)) for i in range(n)]
    for p in ps: p.start()
    for p in ps: p.join()
    left = len(todo) - len({key(r) for r in todo} & set(statuses(outdir)))
    print(f"finished; {left} clips without a status line (re-run to complete)", flush=True); return int(left > 0)
