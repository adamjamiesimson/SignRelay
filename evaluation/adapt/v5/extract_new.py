"""extract_landmarks.py for videos inside remote archives: url#bytes=A-B or url#zip=MEMBER. Same arguments. Videos are deleted at once."""
import os, subprocess, sys, threading, zipfile
sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), ".."))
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


L.extract.download = download
if __name__ == "__main__": L.extract.main()
