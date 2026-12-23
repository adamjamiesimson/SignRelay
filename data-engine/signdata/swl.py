"""SWL-LSE (CC BY 4.0): 8,000 Spanish health signs from people's own webcams and phones -> the extractor's format.

The release holds no video, only MediaPipe output as Python pickles. Each file has three results per frame. We use the Tasks
hand and pose results, the same API as the browser's (their pose model is Heavy, ours is Lite).

  * Unpickling a downloaded file can run code. safe_load() builds plain records for seven known class names and refuses all else.
  * The image shape is not published. image_shape() measures it from the ratio of image to metric hand landmarks (right for 98.4 %
    of 1,140 Slovo clips of known shape). Here every session centres on 1.0 and nothing clusters elsewhere, so all are square.
  * The frame rate is not published either. 30 is assumed, so every second frame is kept. Times are therefore uncertain.
  * Signers are not identified. File names are recording times, so sessions are runs without a gap of over 30 minutes.
"""
import csv, hashlib, io, json, os, pickle, time, zipfile

import numpy as np

from . import extract as X

SHAPES = {"9:16": (270, 480), "3:4": (360, 480), "1:1": (480, 480), "4:3": (480, 360), "16:9": (480, 270)}
GAP_S, RESERVED_SHARE, ASSUMED_FPS = 1800, .2, 30
URL = "https://zenodo.org/api/records/13691887/files/%s/content"
_L, _T = "mediapipe.tasks.python.components.containers.", "mediapipe.tasks.python.vision."
ALLOWED = {(_T + "pose_landmarker", "PoseLandmarkerResult"), (_T + "hand_landmarker", "HandLandmarkerResult"), (_L + "landmark", "NormalizedLandmark"), (_L + "landmark", "Landmark"), (_L + "category", "Category"),
           ("mediapipe.framework.formats.landmark_pb2", "NormalizedLandmarkList"), ("mediapipe.framework.formats.landmark_pb2", "LandmarkList")}


class Record:
    """Stands in for every MediaPipe class. Holds what was stored and does nothing."""
    def __init__(self, *a): pass
    def __setstate__(self, state): self.__dict__.update(state if isinstance(state, dict) else {"state": state})


class _Safe(pickle.Unpickler):
    def find_class(self, module, name):
        if (module, name) not in ALLOWED: raise pickle.UnpicklingError(f"refused {module}.{name}")
        return Record


def safe_load(data): return _Safe(io.BytesIO(data)).load()


def image_shape(obs, world):
    """Width / height from hands seen in the image (normalised) and in metres; NaN if too few hands."""
    ok = np.isfinite(obs[..., 0]).all(-1); a, b = obs[ok][..., :2], world[ok][..., :2]
    if len(a) < 5: return float("nan")
    a, b = a - a.mean(1, keepdims=True), b - b.mean(1, keepdims=True); den = (b * b).sum(1); k = (a * b).sum(1) / np.maximum(den, 1e-9); good = (den.min(1) > 1e-3) & (k > 0).all(1)
    return float(np.median(k[good, 1] / k[good, 0])) if good.sum() >= 5 else float("nan")


def snap(ratio): return min(SHAPES, key=lambda s: abs(np.log(ratio * SHAPES[s][1] / SHAPES[s][0])))


def convert(frames, shape="1:1"):
    """Pickled list -> (width, height, arrays, info). shape None: use the measured one. Raises ValueError if the clip is unusable."""
    frames = frames[::round(ASSUMED_FPS / X.FPS)]; T = len(frames); obs, world = np.full((T, 2, 21, 3), np.nan, np.float32), np.full((T, 2, 21, 3), np.nan, np.float32); lab, score = np.full((T, 2), -1, np.int8), np.zeros((T, 2), np.float32)
    pose, pw = np.full((T, 33, 4), np.nan, np.float32), np.full((T, 33, 3), np.nan, np.float32); xyz = lambda pts: [(p.x, p.y, p.z) for p in pts]
    if not T: raise ValueError("no frames")
    for t, f in enumerate(frames):
        h, p = f["hands"], f["pose"]
        for k in range(min(2, len(h.hand_landmarks))):
            c = h.handedness[k][0]; obs[t, k], world[t, k], score[t, k] = xyz(h.hand_landmarks[k]), xyz(h.hand_world_landmarks[k]), c.score; lab[t, k] = {"Left": 0, "Right": 1}.get(c.category_name, -1)
        if p.pose_landmarks: pose[t] = [(q.x, q.y, q.z, q.visibility) for q in p.pose_landmarks[0]]; pw[t] = xyz(p.pose_world_landmarks[0])
    ratio = image_shape(obs, world)
    if shape is None and not np.isfinite(ratio): raise ValueError("too few hands to recover the image shape")
    name = shape or snap(ratio); w, h = SHAPES[name]; res = X.pack(obs, world, lab, score, pose, pw, np.array([round(i * 1000 / X.FPS) for i in range(T)], np.int64)); res, info = X.finish(res, w, h)
    return w, h, res, {**info, "image_shape": name, "image_shape_measured": round(ratio, 3) if np.isfinite(ratio) else None}


def labels(annotations):
    """{recording: {class, split}} from ANNOTATIONS.zip."""
    z = zipfile.ZipFile(annotations); out = {}
    for sp in ("train", "val", "test"):
        for line in z.read(f"ANNOTATIONS/{sp}_labels.csv").decode().split(): rec, c = line.split(","); out[rec] = {"class": int(c), "publisher_split": sp}
    return out


def sessions(recordings):
    """{recording: session id}. Names are microseconds since 1970, except for the publisher's own studio reference signs."""
    out, last, start = {r: "reference" for r in recordings if not r.isdigit()}, None, None
    for r in sorted((r for r in recordings if r.isdigit()), key=int):
        if last is None or int(r) - last > GAP_S * 10 ** 6: start = r
        out[r] = "s" + start; last = int(r)
    return out


def reserved(recordings):
    """Whole sessions, chosen by hash, about a fifth. The same person may still come back in another session: nobody can tell."""
    ses = sessions(recordings); return sorted(r for r, s in ses.items() if s != "reference" and int(hashlib.sha256(("swl-reserve-1|" + s).encode()).hexdigest()[:8], 16) / 2 ** 32 < RESERVED_SHARE)


def _one(job):
    path, rec, meta, ses, names, lmdir = job; row = {"split": "swl_train", "key": f"swl_train/{meta['class']:03d}/{rec}", "recording": rec, "sign": f"lse-{meta['class']:03d}", "label_original": names[meta["class"]], "signer": "reference" if ses == "reference" else "unidentified", "session": ses, "publisher_split": meta["publisher_split"]}
    try:
        data = zipfile.ZipFile(path).read(f"MEDIAPIPE/{rec}.pkl"); row["sha256"] = hashlib.sha256(data).hexdigest(); frames = safe_load(data); row["source_frames"] = len(frames); w, h, res, info = convert(frames)
        X.save(os.path.join(lmdir, row["key"] + ".npz"), w, h, res); row.update(info, status="ok", duration=info["frames"] / X.FPS)
    except (ValueError, KeyError, IndexError, AttributeError, pickle.UnpicklingError, zipfile.BadZipFile) as e: row.update(status="error", reason=repr(e)[:200])
    return row


def process(home, lmdir, workers=4):
    from multiprocessing import get_context
    d = os.path.join(home, "swl"); lab = labels(os.path.join(d, "ANNOTATIONS.zip")); ses = sessions(lab); held = set(reserved(lab)); names = {int(r["CLASS_ID"]): r["LABEL"].strip() for r in csv.DictReader(open(os.path.join(d, "videos_ref_annotations.csv"), encoding="utf-8"))}
    jobs = [(os.path.join(d, "MEDIAPIPE.zip"), r, lab[r], ses[r], names, lmdir) for r in sorted(lab) if r not in held]; os.makedirs(lmdir, exist_ok=True); t = time.time()
    with get_context("spawn").Pool(workers) as p, open(os.path.join(lmdir, "status-swl.jsonl.tmp"), "w") as f:
        bad = 0
        for r in p.imap(_one, jobs, chunksize=16): f.write(json.dumps(r, ensure_ascii=False) + "\n"); bad += r["status"] != "ok"
    os.replace(f.name, f.name[:-4]); print(len(jobs), "recordings,", len(held), "reserved and not opened,", bad, "failed,", round(time.time() - t), "s")
