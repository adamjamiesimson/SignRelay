"""The gloss-to-class map used for evaluation: one ASL Citizen variant, one SignRelay class, same name. Frozen at V3.0."""
import functools, json, os
D = os.environ.get("SIGNRELAY_DATA", "/home/user/data")


@functools.lru_cache
def known_map():
    from data import vocabulary; ix = {c: i for i, c in enumerate(vocabulary()[0])}; M = {}
    for f in ("H4-aslc", "aslc-dev"): M.update({r["aslc_gloss"]: ix[r["label"]] for r in json.load(open(f"{D}/v4/plans/{f}.json")) if r["label"]})
    return M
