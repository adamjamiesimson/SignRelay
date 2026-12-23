"""Extract hand + pose landmarks for the Adapt cohort with the Engine V3 reference extractor.

Usage: SIGNRELAY_MODELS=public/vision/models python extract_landmarks.py plan.json OUT [--workers 4]

Same decoding, 15 Hz rate, 480 px size and MediaPipe tasks as engine-v3/pipeline/extract.py.
The face landmarker is skipped: neither V3.1 nor the Adapt features use it. Videos are
deleted after processing. Resumable.
"""
import os, sys

sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "..", "engine-v3", "pipeline"))
import extract  # noqa: E402


class _NoFace:
    class _R: face_landmarks = []
    def detect_for_video(self, *_): return self._R
    def close(self): pass


_init = extract.Tracker.__init__


def _patched(self):
    _init(self)
    vision = self.vision
    class Proxy:  # the installed module itself stays unmodified
        def __getattr__(self, name): return getattr(vision, name)
        class FaceLandmarker:
            create_from_options = staticmethod(lambda _: _NoFace())
    self.vision = Proxy()


extract.Tracker.__init__ = _patched
SLOVO_URL = "https://rndml-team-cv.obs.ru-moscow-1.hc.sbercloud.ru/datasets/slovo/slovo.zip"
_fetch = extract.fetch_zip_member
# ASL Citizen files come from their own archive, everything else in a zip from Slovo.
extract.fetch_zip_member = lambda member, dest: _fetch(member, dest) if member.startswith("ASL_Citizen/") else _fetch(member, dest, url=SLOVO_URL)

if __name__ == "__main__":
    extract.main()
