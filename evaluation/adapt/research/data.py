"""Shared by the sprint 3.1 development experiments. Development signers only."""
import base64, collections, json, os
import numpy as np

ROOT = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "..", "..")
key = lambda s: "".join(c for c in s.upper() if c not in " -_'’")
_meta = json.load(open(os.path.join(ROOT, "public/models/asl-v31/meta.json")))
PROTO = np.frombuffer(base64.b64decode(_meta["prototypes_b64"]), np.float32).reshape(-1, 384)
CLASS = {key(c): i for i, c in enumerate(_meta["classes"])}
unit = lambda a: a / (np.linalg.norm(a, axis=-1, keepdims=True) + 1e-9)
logit = lambda p: np.log(np.clip(p, 1e-4, 1 - 1e-4) / (1 - np.clip(p, 1e-4, 1 - 1e-4)))


class Cohort:
    def __init__(self, prefix):
        self.rows = json.load(open(prefix + ".embedded.json"))
        self.emb = np.fromfile(prefix + ".emb.bin", np.float32).reshape(-1, 384)
        keep = [i for i, r in enumerate(self.rows) if r["general"]]
        self.no_embedding = len(self.rows) - len(keep)
        self.ok = np.zeros(len(self.rows), bool); self.ok[keep] = True
        self.signers = sorted({r["signer"] for r in self.rows})
        self.of = {s: [i for i in keep if self.rows[i]["signer"] == s] for s in self.signers}
        g = [r["general"] for r in self.rows]
        self.top = [key(x["top"][0]["label"]) if x else None for x in g]
        self.accepted = [key(x["accepted"]) if x and x["accepted"] else None for x in g]
        self.gen = np.array([[logit(x["top"][0]["p"]), x["pUnknown"], x["proto"], x["top"][0]["p"] - x["top"][1]["p"]] if x else [np.nan] * 4 for x in g])
        self.label = [key(r["label"]) for r in self.rows]
        self.known = np.array([r["known_to_general"] for r in self.rows])
        self.B = self.emb @ PROTO.T       # similarity to every general word

    def pools(self, signer, primary=False):
        pool, tests = collections.defaultdict(list), collections.defaultdict(list)
        for i in self.of[signer]:
            r = self.rows[i]
            if primary and r["role"] in ("enrol", "test") and not r.get("primary", True): continue
            if r["role"] == "enrol": pool[self.label[i]].append(i)
            elif r["role"] == "test": tests[self.label[i]].append(i)
        for v in pool.values(): v.sort(key=lambda i: self.rows[i]["order"])
        return pool, tests

    def episodes(self, size=20, k=3, repeats=4, seed=0, share=0.3, latest=False):
        """Random personal vocabularies: `share` of the signs are unknown to V3.1. Yields (signer, labels, examples, queries).
        A query is (clip, group): taught | known (a word V3.1 knows, not taught) | unknown (neither side knows it)."""
        for signer in self.signers:
            rng = np.random.default_rng(int.from_bytes(f"{signer}{seed}{size}{k}".encode(), "little") % 2 ** 32)
            pool, tests = self.pools(signer)
            usable = [l for l in sorted(pool) if len(pool[l]) >= k and tests[l]]
            new, old = [l for l in usable if not self.known[pool[l][0]]], [l for l in usable if self.known[pool[l][0]]]
            for _ in range(repeats):
                n_new = min(len(new), int(round(size * share))) if size > 2 else rng.integers(0, 2)
                labels = list(rng.permutation(new)[:n_new]) + list(rng.permutation(old)[:size - n_new])
                chosen = set(labels)
                examples = [list(pool[l][-k:]) if latest else sorted(rng.permutation(pool[l])[:k]) for l in labels]
                queries = []
                for i in self.of[signer]:
                    role = self.rows[i]["role"]
                    if role == "enrol": continue
                    queries.append((i, "taught" if self.label[i] in chosen else "known" if self.known[i] else "unknown"))
                yield signer, labels, examples, queries


def auc(pos, neg):
    pos, neg = np.asarray(pos), np.asarray(neg); order = np.argsort(np.r_[neg, pos], kind="stable")
    rank = np.empty(len(order)); rank[order] = np.arange(1, len(order) + 1)
    return (rank[len(neg):].sum() - len(pos) * (len(pos) + 1) / 2) / (len(pos) * len(neg))
