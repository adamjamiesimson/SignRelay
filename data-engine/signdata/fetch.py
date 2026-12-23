"""Resumable, integrity-checked downloads. Nothing here logs in, accepts terms or works around an access control.

download()    whole file: resumes a .partial file, checks size and sha256, then renames into place.
RemoteFile    seekable reads over HTTPS byte ranges, so one member of a 46 GB zip costs only its own bytes.
"""
import hashlib, io, json, os, subprocess, time, zipfile

UA = "sign-dataset-research/1.0"                  # generic on purpose: no project or personal details leave this machine


REFUSALS = (401, 403, 404, 410, 451)


class Refused(RuntimeError):
    """The server or network policy refused the request. Never retried, never worked around."""


def sha256_file(path, block=1 << 22):
    h = hashlib.sha256()
    with open(path, "rb") as f:
        while chunk := f.read(block): h.update(chunk)
    return h.hexdigest()


def curl(*args, timeout=600):
    return subprocess.run(["curl", "-sSL", "--fail", "-A", UA, "-m", str(timeout), *args], capture_output=True)


def download(url, dest, sha256=None, size=None, tries=6, timeout=3600):
    """Idempotent. Returns {"path","bytes","sha256","cached"}. A file that fails its checksum is kept as .bad, not used."""
    if os.path.exists(dest):
        got = sha256_file(dest)
        if (sha256 is None or got == sha256) and (size is None or os.path.getsize(dest) == size):
            return {"path": dest, "bytes": os.path.getsize(dest), "sha256": got, "cached": True}
        os.replace(dest, dest + ".bad")
    os.makedirs(os.path.dirname(os.path.abspath(dest)), exist_ok=True)
    part, err = dest + ".partial", ""
    for attempt in range(tries):
        r = curl("-C", "-", "-o", part, url, timeout=timeout)
        err = r.stderr.decode(errors="replace")
        if r.returncode == 0: break
        if any(f"error: {c}" in err for c in REFUSALS): raise Refused(f"{url}: {err.strip()[-160:]}")
        if "error: 416" in err: break             # nothing left to resume: the partial file is already complete
        time.sleep(min(60, 2 ** attempt))
    else: raise RuntimeError(f"{url}: {err.strip()[-160:]}")
    got, n = sha256_file(part), os.path.getsize(part)
    if (sha256 and got != sha256) or (size is not None and n != size):
        os.replace(part, dest + ".bad")
        raise RuntimeError(f"{url}: integrity check failed (sha256 {got}, {n} bytes); kept as {dest}.bad")
    os.replace(part, dest)
    return {"path": dest, "bytes": n, "sha256": got, "cached": False}


def download_parts(url, dest, sha256=None, md5=None, parts=4, tries=8):
    """Like download(), over a few byte-range connections. Each part resumes on its own. For large files on slow public servers:
    keep `parts` small. Zenodo publishes md5, so that can be checked as well."""
    from concurrent.futures import ThreadPoolExecutor
    if os.path.exists(dest): return download(url, dest, sha256)
    size = RemoteFile(url).size; os.makedirs(os.path.dirname(os.path.abspath(dest)), exist_ok=True); edge = [size * i // parts for i in range(parts + 1)]; names = [f"{dest}.part{i}of{parts}" for i in range(parts)]

    def one(i):
        for attempt in range(tries):
            have = os.path.getsize(names[i]) if os.path.exists(names[i]) else 0; want = edge[i + 1] - edge[i]
            if have >= want: return
            with open(names[i], "ab") as f: subprocess.run(["curl", "-sSL", "--fail", "-A", UA, "-m", "3600", "--speed-limit", "20000", "--speed-time", "60", "-r", f"{edge[i] + have}-{edge[i + 1] - 1}", url], stdout=f, stderr=subprocess.DEVNULL)
            if os.path.getsize(names[i]) == want: return
            time.sleep(min(60, 2 ** attempt))
        raise RuntimeError(f"{url}: part {i} did not complete")

    with ThreadPoolExecutor(parts) as ex: list(ex.map(one, range(parts)))
    a, b = hashlib.sha256(), hashlib.md5()
    with open(dest + ".partial", "wb") as out:
        for n in names:
            with open(n, "rb") as f:
                while c := f.read(1 << 22): out.write(c); a.update(c); b.update(c)
    if os.path.getsize(dest + ".partial") != size or (sha256 and a.hexdigest() != sha256) or (md5 and b.hexdigest() != md5):
        os.replace(dest + ".partial", dest + ".bad"); [os.remove(n) for n in names]; raise RuntimeError(f"{url}: integrity check failed; kept as {dest}.bad")
    os.replace(dest + ".partial", dest); [os.remove(n) for n in names]
    return {"path": dest, "bytes": size, "sha256": a.hexdigest(), "cached": False}


def record(home, dataset_id, version, url, result):
    """Append to HOME/<dataset>/acquired.jsonl: what was fetched, from where, when. One line per distinct file."""
    path = os.path.join(home, dataset_id, "acquired.jsonl"); os.makedirs(os.path.dirname(path), exist_ok=True)
    row = {"dataset_id": dataset_id, "version": version, "url": url, "file": os.path.relpath(result["path"], home), "bytes": result["bytes"], "sha256": result["sha256"]}
    old = [json.loads(x) for x in open(path)] if os.path.exists(path) else []
    if not any({k: o.get(k) for k in row} == row for o in old):
        with open(path, "a") as f: f.write(json.dumps({**row, "retrieved": time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime())}) + "\n")
    return row


class RemoteFile(io.RawIOBase):
    def __init__(self, url, size=None, block=1 << 20):
        self.url, self.pos, self.block, self.cache = url, 0, block, {}
        if size is None:
            for attempt in range(6):
                r = curl("-I", url, timeout=60); err = r.stderr.decode(errors="replace").strip(); n = [int(x.split(":")[1]) for x in r.stdout.decode(errors="replace").splitlines() if x.lower().startswith("content-length")]
                if r.returncode == 0 and n: break
                if any(f"error: {c}" in err for c in REFUSALS): raise Refused(f"{url}: {err[-160:]}")
                time.sleep(2 ** attempt)
            else: raise IOError(f"{url}: {err[-160:]}")
            size = n[-1]
        self.size = size

    def readable(self): return True
    def seekable(self): return True
    def tell(self): return self.pos

    def seek(self, off, whence=0):
        self.pos = (0, self.pos, self.size)[whence] + off
        return self.pos

    def _range(self, a, b):
        for attempt in range(6):
            r = curl("-r", f"{a}-{b}", self.url)
            if r.returncode == 0 and len(r.stdout) == b - a + 1: return r.stdout
            time.sleep(2 ** attempt)
        raise IOError(f"range {a}-{b} of {self.url} failed")

    def read(self, n=-1):
        n = self.size - self.pos if n is None or n < 0 else min(n, self.size - self.pos)
        if n <= 0: return b""
        if n > 4 * self.block:
            data = self._range(self.pos, self.pos + n - 1); self.pos += n; return data
        out = bytearray()
        while n > 0:
            b = self.pos // self.block
            if b not in self.cache:
                if len(self.cache) > 64: self.cache.clear()
                self.cache[b] = self._range(b * self.block, min(self.size, (b + 1) * self.block) - 1)
            chunk = self.cache[b][self.pos - b * self.block:][:n]
            out += chunk; self.pos += len(chunk); n -= len(chunk)
        return bytes(out)

    def readinto(self, buf):
        d = self.read(len(buf)); buf[:len(d)] = d; return len(d)


_ZIPS = {}


def zip_member(url, member):
    """Bytes of one member of a remote zip. zipfile verifies the member's CRC-32."""
    if url not in _ZIPS: _ZIPS[url] = zipfile.ZipFile(RemoteFile(url))
    return _ZIPS[url].read(member)


def extract_member(url, member, dest, sha256):
    """One member of a remote zip as a file. Same result fields as download()."""
    if os.path.exists(dest) and sha256_file(dest) == sha256: return {"path": dest, "bytes": os.path.getsize(dest), "sha256": sha256, "cached": True}
    data = zip_member(url, member); got = hashlib.sha256(data).hexdigest()
    if got != sha256: raise RuntimeError(f"{url} {member}: integrity check failed (sha256 {got})")
    os.makedirs(os.path.dirname(os.path.abspath(dest)), exist_ok=True)
    with open(dest + ".partial", "wb") as f: f.write(data)
    os.replace(dest + ".partial", dest); return {"path": dest, "bytes": len(data), "sha256": got, "cached": False}
