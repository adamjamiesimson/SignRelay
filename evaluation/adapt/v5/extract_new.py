"""extract_landmarks.py for videos inside remote archives: url#bytes=A-B or url#zip=MEMBER. Same arguments. Videos are deleted at once."""
import os, subprocess, sys, threading, zipfile
sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), ".."))
import numpy as np  # noqa: E402
import extract_landmarks as L  # noqa: E402
from remote_zip import RemoteFile  # noqa: E402
plain, mine = L.extract.download, threading.local()  # a zip reader has one position, so each thread needs its own


def archive(url):
    """These archives pass 4 GB with 32-bit offsets, which wrapped around. Entries are in file order, so each step back is one wrap."""
    z = zipfile.ZipFile(RemoteFile(url)); last = add = 0
    for x in z.filelist:
        at = x.header_offset % 2 ** 32; add += 2 ** 32 * (at < last); last = at; x.header_offset = at + add; x._end_offset = None
    return z


def download(url, dest):
    url, _, part = url.partition("#"); how, _, what = part.partition("=")
    if how == "zip":
        zips = mine.__dict__
        if url not in zips: zips[url] = archive(url)
        with zips[url].open(what) as f, open(dest, "wb") as o: o.write(f.read())
    elif how == "bytes":
        r = subprocess.run(["curl", "-sSL", "--fail", "--retry", "6", "--retry-all-errors", "-m", "120", "-A", "SignRelay-research", "-r", what, "-o", dest, url], capture_output=True, text=True); a, b = map(int, what.split("-"))
        if r.returncode or os.path.getsize(dest) != b - a + 1: raise RuntimeError(f"download failed: {r.stderr[-200:]}")
    else: plain(url, dest)


class Hands:
    """The hand tracker, which also remembers a second hand with the same left/right label. V3.1's rule drops it; V4 can use it (hand_dropped, as in PR #80)."""
    def __init__(self, inner): self.inner, self.lost = inner, []
    def close(self): self.inner.close(); Hands.last = self.lost
    def detect_for_video(self, *a):
        r = self.inner.detect_for_video(*a); x = np.full((21, 3), np.nan, np.float16)
        if len(r.handedness) == 2 and r.handedness[0][0].category_name == r.handedness[1][0].category_name: x[:] = [[p.x, p.y, p.z] for p in r.hand_landmarks[1 if r.handedness[0][0].score >= r.handedness[1][0].score else 0]]
        self.lost.append(x); return r


def run(self, *a, **k):
    vision = self.vision
    class Proxy:
        def __getattr__(self, name): return getattr(vision, name)
        class HandLandmarker:
            create_from_options = staticmethod(lambda o: Hands(vision.HandLandmarker.create_from_options(o)))
    self.vision = Proxy()
    try: return {**tracked(self, *a, **k), "hand_dropped": np.array(Hands.last)}
    finally: self.vision = vision


tracked, L.extract.Tracker.run = L.extract.Tracker.run, run
L.extract.download = download
if __name__ == "__main__": L.extract.main()
