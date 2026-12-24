"""In which unit does MediaPipe deliver z? The same pixels are padded to different image shapes, so the hand does not change at all.

  python zscale.py MODELS_DIR VIDEO.mp4 ...

If z is in image widths, padding the sides must shrink the delivered z by old width / new width, and padding top and bottom must not
change it. The metric hand landmarks give a second check that uses no padding: depth range per hand size, image against metres.
"""
import collections, json, sys
import cv2, mediapipe as mp, numpy as np
from mediapipe.tasks import python as mpt
from mediapipe.tasks.python import vision

M = sys.argv[1]; opt = lambda f: mpt.BaseOptions(model_asset_path=f"{M}/{f}")
hand = vision.HandLandmarker.create_from_options(vision.HandLandmarkerOptions(base_options=opt("hand_landmarker.task"), num_hands=1)); pose = vision.PoseLandmarker.create_from_options(vision.PoseLandmarkerOptions(base_options=opt("pose_landmarker_lite.task")))


def pad(f, shape):
    h, w = f.shape[:2]; W, H = (w, h) if shape == "original" else (max(w, round(h * shape)), max(h, round(w / shape))); x, y = (W - w) // 2, (H - h) // 2
    return cv2.copyMakeBorder(f, y, H - h - y, x, W - w - x, cv2.BORDER_CONSTANT)


R = collections.defaultdict(list)
for path in sys.argv[2:]:
    c = cv2.VideoCapture(path); frames = []
    while True:
        ok, f = c.read()
        if not ok: break
        frames.append(f)
    for f in frames[::6]:
        got = {}
        for s in ("original", 9 / 16, 3 / 4, 1., 4 / 3, 16 / 9):
            g = pad(f, s); h, w = g.shape[:2]; im = mp.Image(image_format=mp.ImageFormat.SRGB, data=cv2.cvtColor(g, cv2.COLOR_BGR2RGB)); a, p = hand.detect(im), pose.detect(im)
            if not a.hand_landmarks or not p.pose_landmarks: continue
            A = np.array([(q.x * w, q.y * h, q.z) for q in a.hand_landmarks[0]]); B = np.array([(q.x, q.y, q.z) for q in a.hand_world_landmarks[0]]); P = np.array([(q.x * w, q.y * h, q.z) for q in p.pose_landmarks[0]])[[11, 12, 13, 14, 15, 16]]
            got[s] = (w, h, A, B, P)
        if "original" not in got: continue
        w0, h0, A0, B0, P0 = got["original"]; size = lambda A: np.linalg.norm(A[5, :2] - A[17, :2]) + np.linalg.norm(A[0, :2] - A[9, :2])
        for s, (w, h, A, B, P) in got.items():
            if not .9 < size(A) / size(A0) < 1.1: continue                                      # the detector found something else
            z = lambda q: q[:, 2] - q[:, 2].mean(); k = (z(A) * z(A0)).sum() / (z(A0) ** 2).sum(); kp = (z(P) * z(P0)).sum() / (z(P0) ** 2).sum()
            xy = A[:, :2] - A[:, :2].mean(0); bx = B[:, :2] - B[:, :2].mean(0); scale = np.linalg.norm(xy) / np.linalg.norm(bx); metre = (z(A) * z(B)).sum() / (z(B) ** 2).sum()
            R[str(s)].append((w / w0, h / h0, k, kp, metre * w / scale, metre * max(w, h) / scale))
out = {}
for s, v in R.items():
    v = np.median(np.array(v), 0); out[s] = {"frames": len(R[s]), "width / old width": v[0], "height / old height": v[1], "hand z / old z": v[2], "pose z / old z": v[3], "expected if z is in widths": 1 / v[0], "expected if z is in longer sides": max(1, 0) * 1 / max(v[1], v[0] * w0 / h0) if h0 >= w0 else None, "z x width / metric scale": v[4], "z x longer side / metric scale": v[5]}
    out[s] = {k: round(float(x), 3) if x is not None else None for k, x in out[s].items()}; print(s, out[s])
json.dump(out, open(__file__.replace(".py", ".json"), "w"), indent=1)
