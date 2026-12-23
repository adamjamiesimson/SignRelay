"""Measure which PopSign v1.0 participant is which v2.1 signer.

  python data-engine/protection/crosswalk.py POPSIGN_V2_INDEX.json [tars_per_group]

Both releases keep the sign and a millisecond session time in the file name. This reads tar headers by HTTP range from a sample of
v1.0 archives (no video is downloaded) and looks each (sign, session time) up in the v2.1 index
(engine-v3/pipeline/list_popsign.py). Writes popsign-v1-crosswalk.json. A participant is mapped only if every match agrees.
"""
import collections, html, json, os, re, sys, tarfile
from concurrent.futures import ThreadPoolExecutor

HERE = os.path.dirname(os.path.abspath(__file__)); sys.path.insert(0, os.path.dirname(HERE))
from signdata import fetch  # noqa: E402

BASE = "https://signdata.cc.gatech.edu/data/popsign_v1_0"
NAME = re.compile(r"([^/]+?)-([^/]*)-(\d{4}(?:_\d\d){5}\.\d{3})-(\d+)")


def listing(path):
    for _ in range(6):                             # the server sometimes returns an empty listing under load
        r = fetch.curl(f"{BASE}/{path}/", timeout=60).stdout.decode(errors="replace")
        t = sorted({html.unescape(x).rstrip("/") for x in re.findall(r'href="([^"]+\.tar/?)"', r)})
        if t: return t
    raise SystemExit(f"no listing for {path}")


def members(url, limit=70):
    out, off = [], 0
    while len(out) < limit:
        r = fetch.curl("-r", f"{off}-{off + 511}", url, timeout=40).stdout
        if len(r) < 512 or r == b"\0" * 512: break
        t = tarfile.TarInfo.frombuf(r[:512], "utf-8", "replace"); out.append(t.name); off += 512 + (t.size + 511) // 512 * 512
    return out


def main(index, per_group=9):
    when, split = collections.defaultdict(set), {}
    for r in json.load(open(index)):
        split[r["signer"]] = r["split"]
        if r["recorded"]: when[r["sign"].lower(), r["recorded"]].add(r["signer"])
    jobs = []
    for kind in ("game", "non-game"):
        for sp in ("train", "val", "test"): t = listing(f"{kind}/{sp}"); jobs += [(sp, f"{BASE}/{kind}/{sp}/{x}", x[:-4]) for x in t[::max(1, len(t) // per_group)][:per_group]]
    with ThreadPoolExecutor(12) as ex: names = list(ex.map(lambda j: members(j[1]), jobs))
    link, old, n, hit = collections.defaultdict(collections.Counter), {}, 0, 0
    for (sp, _, sign), xs in zip(jobs, names):
        for x in xs:
            m = NAME.search(x)
            if not m: continue
            p = re.sub(r"^(gtsignstudy)?(4a\.)?", "", m[1]); old.setdefault(p, set()).add(sp); link[p]; n += 1; s = when.get((sign.lower(), m[3])); hit += bool(s)
            for a in s or (): link[p][a] += 1
    one = {p: next(iter(c)) for p, c in sorted(link.items()) if len(c) == 1}
    out = {"about": "PopSign ASL v1.0 participant -> v2.1 signer code. Measured by protection/crosswalk.py, not published by the dataset's authors.", "sampled_v1_files": n, "matched": hit,
           "participants_matched": len(one), "unmatched_participants": sorted(p for p, c in link.items() if not c), "ambiguous_participants": {p: dict(c) for p, c in sorted(link.items()) if len(c) > 1},
           "map": one, "matches": {p: sum(link[p].values()) for p in one}, "split_of": {p: ["/".join(sorted(old[p])), split[a]] for p, a in one.items()}}
    json.dump(out, open(os.path.join(HERE, "popsign-v1-crosswalk.json"), "w"), indent=1)
    print({k: v for k, v in out.items() if k not in ("map", "matches", "split_of", "about")}); print(collections.Counter(tuple(v) for v in out["split_of"].values()), "distinct v2.1 signers", len(set(one.values())))


if __name__ == "__main__": main(sys.argv[1], *map(int, sys.argv[2:3]))
