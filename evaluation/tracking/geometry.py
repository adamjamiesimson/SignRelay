"""Does the shape of the camera frame decide whether MediaPipe finds the hands? And does cropping fix it?

    SIGNRELAY_MODELS=public/vision/models python evaluation/tracking/geometry.py CLIPS_DIR CLIPS.json OUT_PREFIX

Every recording is placed in frames of different shapes, as a camera at that aspect ratio would see the same person, and
tracked with the native MediaPipe tasks the reference extractor uses (15 fps, fresh graph per recording). Landmarks are
mapped back to the whole frame, so recognition can be compared. OUT_PREFIX-CONDITION.bin/.json use the Adapt export format.
"""
import json, os, subprocess, sys
import cv2, numpy as np
from multiprocessing import get_context

cv2.setNumThreads(1)
MODELS = os.environ["SIGNRELAY_MODELS"]


def fit(f, W, H, scale=1.0):
    h, w = f.shape[:2]; s = min(W / w, H / h) * scale; a, b = int(round(w * s)), int(round(h * s))
    o = np.full((H, W, 3), 128, np.uint8); x, y = (W - a) // 2, H - b if scale < 1 else (H - b) // 2
    o[y:y + b, x:x + a] = cv2.resize(f, (a, b), interpolation=cv2.INTER_AREA); return o


def portrait(f):
    h, w = f.shape[:2]; s = 480 / max(h, w); return cv2.resize(f, (round(w * s / 2) * 2, round(h * s / 2) * 2), interpolation=cv2.INTER_AREA)


# name: (frame given to the tracker, crop used for hand tracking)
CONDITIONS = {
    "portrait": (portrait, None),
    "4x3": (lambda f: fit(f, 640, 480), None), "4x3-body": (lambda f: fit(f, 640, 480), "body"),
    "16x9": (lambda f: fit(f, 1280, 720), None), "16x9-square": (lambda f: fit(f, 1280, 720), "square"), "16x9-body": (lambda f: fit(f, 1280, 720), "body"),
    "16x9-far": (lambda f: fit(f, 1280, 720, .6), None), "16x9-far-square": (lambda f: fit(f, 1280, 720, .6), "square"), "16x9-far-body": (lambda f: fit(f, 1280, 720, .6), "body"),
}


def body_box(pose, W, H):
    """Square around the signing space: 3.6 shoulder widths, from above the head to the waist. None without shoulders."""
    (ax, ay, _, av), (bx, by, _, bv) = pose[11], pose[12]
    if min(av, bv) < .5: return None
    sw = np.hypot((ax - bx) * W, (ay - by) * H); side = min(3.6 * sw, H)
    if side < 64: return None
    cx, cy = (ax + bx) / 2 * W, (ay + by) / 2 * H + .2 * sw
    x, y = np.clip(cx - side / 2, 0, W - side), np.clip(cy - side / 2, 0, H - side)
    return tuple(int(round(v)) for v in (x, y, side))


def run(frames, crop):
    import mediapipe as mp
    from mediapipe.tasks import python as mpt
    from mediapipe.tasks.python import vision
    V = vision.RunningMode.VIDEO; base = lambda f: mpt.BaseOptions(model_asset_path=f"{MODELS}/{f}")
    hand = vision.HandLandmarker.create_from_options(vision.HandLandmarkerOptions(base_options=base("hand_landmarker.task"), running_mode=V, num_hands=2))
    pose = vision.PoseLandmarker.create_from_options(vision.PoseLandmarkerOptions(base_options=base("pose_landmarker_lite.task"), running_mode=V))
    T, (H, W) = len(frames), frames[0].shape[:2]
    out = np.full((T, 75, 4), np.nan, np.float32); score = np.zeros((T, 2)); count = []
    box = ((W - H) // 2, 0, H) if crop == "square" else None
    for i, f in enumerate(frames):
        t = int(round(i * 1000 / 15)); image = lambda a: mp.Image(image_format=mp.ImageFormat.SRGB, data=np.ascontiguousarray(a))
        r = pose.detect_for_video(image(f), t)
        if r.pose_landmarks:
            out[i, 42:] = [[p.x, p.y, p.z, p.visibility] for p in r.pose_landmarks[0]]
            if crop == "body" and box is None: box = body_box(out[i, 42:], W, H)  # chosen once, then left alone: tracking needs a steady frame
        x, y, s = box or (0, 0, 0)
        r = hand.detect_for_video(image(f[y:y + s, x:x + s] if s else f), t)
        count.append(len(r.hand_landmarks))
        for lm, hd in zip(r.hand_landmarks, r.handedness):
            slot = 0 if hd[0].category_name == "Left" else 1
            if score[i, slot] >= hd[0].score: continue
            score[i, slot] = hd[0].score
            out[i, slot * 21:slot * 21 + 21] = [[(p.x * s + x) / W, (p.y * s + y) / H, p.z * s / W, hd[0].score] if s else [p.x, p.y, p.z, hd[0].score] for p in lm]
    hand.close(); pose.close()
    return out, count, W, H


def job(args):
    path, clip, names = args
    w, h = map(int, subprocess.run(["ffprobe", "-v", "error", "-select_streams", "v", "-show_entries", "stream=width,height", "-of", "csv=p=0", path], capture_output=True, text=True, check=True).stdout.strip().split(",")[:2])
    raw = subprocess.run(["ffmpeg", "-v", "error", "-threads", "1", "-i", path, "-vf", "fps=15", "-f", "rawvideo", "-pix_fmt", "rgb24", "-"], capture_output=True, check=True).stdout
    frames = np.frombuffer(raw, np.uint8).reshape(-1, h, w, 3)
    return clip, {n: run([CONDITIONS[n][0](f) for f in frames], CONDITIONS[n][1]) for n in names}


if __name__ == "__main__":
    folder, listing, prefix = sys.argv[1:4]; names = sys.argv[4:] or list(CONDITIONS)
    clips = json.load(open(listing))[:int(os.environ.get("LIMIT", 10 ** 9))]
    with get_context("spawn").Pool(int(os.environ.get("LANES", 4))) as pool:
        results = pool.map(job, [(os.path.join(folder, c["file"][:-4] + ".mkv"), c, names) for c in clips], chunksize=1)
    for n in names:
        meta, offset = [], 0
        with open(f"{prefix}-{n}.bin", "wb") as sink:
            for clip, r in results:
                a, count, W, H = r[n]; a.tofile(sink)
                meta.append({"signer": clip["signer"], "label": clip["label"], "role": "test", "order": 0, "known_to_general": True, "confusable": False, "new_day": False,
                             "key": clip["file"], "offset": offset, "frames": len(a), "width": W, "height": H, "hands": count}); offset += len(a)
        json.dump({"clips": meta, "dropped": []}, open(f"{prefix}-{n}.json", "w"))
        seen = [np.array(m["hands"]) > 0 for m in meta]
        first = [np.argmax(s) for s in seen if s.any()]
        print(f"{n:18s} recordings {len(meta)}  frames with a hand {100 * np.mean([s.mean() for s in seen]):5.1f} %  under 3 hand frames {100 * np.mean([s.sum() < 3 for s in seen]):5.1f} %  "
              f"median first detection {1000 / 15 * np.median(first):.0f} ms", flush=True)
