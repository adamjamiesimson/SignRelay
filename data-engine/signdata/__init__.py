"""SignRelay data engine: registry, licences, acquisition, landmarks, quality, vocabulary and leakage protection.

Core modules need only the standard library and numpy. Landmark extraction also needs mediapipe and ffmpeg.
"""
import os

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))          # data-engine/
REPO = os.path.dirname(ROOT)


def data_home():
    """Where datasets live. Always outside the repository: raw and restricted data must never be committed."""
    return os.path.abspath(os.path.expanduser(os.environ.get("SIGNDATA_HOME", "~/signdata")))
