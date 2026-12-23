"""Offline isolated-clip challenge. No MediaPipe state crosses clip boundaries."""
import hashlib
import json
from pathlib import Path
import subprocess
import sys

import mediapipe as mp
import numpy as np
from mediapipe.tasks.python import BaseOptions, vision

def extract(row):
    path = Path(row["video"])
    if hashlib.sha256(path.read_bytes()).hexdigest() != row["sha256"]:
        raise ValueError("bad clip hash")
    args = ["ffmpeg","-v","error","-threads","1","-filter_threads","1","-i",str(path),
            "-vf","fps=15,scale=640:480:force_original_aspect_ratio=decrease,pad=640:480:(ow-iw)/2:(oh-ih)/2:color=0x808080",
            "-f","rawvideo","-pix_fmt","rgb24","-"]
    frames = np.frombuffer(subprocess.check_output(args),dtype=np.uint8).reshape(-1,480,640,3)
    if not len(frames):
        raise ValueError("empty video")
    def options(name):
        return BaseOptions(model_asset_path="public/vision/models/"+name+".task")
    mode = vision.RunningMode.VIDEO
    hand = vision.HandLandmarkerOptions(base_options=options("hand_landmarker"), running_mode=mode, num_hands=2)
    pose = vision.PoseLandmarkerOptions(base_options=options("pose_landmarker_lite"), running_mode=mode)
    result = []
    with vision.HandLandmarker.create_from_options(hand) as hands, vision.PoseLandmarker.create_from_options(pose) as body:
        for i, frame in enumerate(frames):
            image = mp.Image(image_format=mp.ImageFormat.SRGB, data=frame)
            t = round(1000*i/15)
            h = hands.detect_for_video(image,t)
            p = body.detect_for_video(image,t)
            out = [None]*(86*3)
            best = [0,0]
            for points, side in zip(h.hand_landmarks,h.handedness):
                slot = int(side[0].category_name != "Left")
                if best[slot] >= side[0].score:
                    continue
                best[slot] = side[0].score
                for j, pt in enumerate(points):
                    k = (slot*21+j)*3
                    out[k:k+3] = [pt.x,pt.y*0.75,pt.z]
            if p.pose_landmarks:
                for j, idx in enumerate([0,2,5,7,8,9,10,11,12,13,14,15,16]):
                    pt = p.pose_landmarks[0][idx]
                    if (pt.visibility or 0) >= 0.5:
                        k = (42+j)*3
                        out[k:k+3] = [pt.x,pt.y*0.75,pt.z]
            result.append(out)
    return result

if __name__ == "__main__":
    folder = Path("work/negative-features")
    folder.mkdir(exist_ok=True)
    for i, row in enumerate(json.loads(Path(sys.argv[1]).read_text())):
        dest = folder/(row["sha256"]+".json")
        if not dest.exists():
            data = extract(row)
            dest.write_text(json.dumps(data,allow_nan=False))
            print(i+1,row["trial_id"],len(data),flush=True)
