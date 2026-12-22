"""Why does one signer get 41 % and another 80 %? (Priority 2)   python variation.py PREFIX [PREFIX ...]

Every tested recording is described by things that could make it hard. Each is compared between failed and successful
tests, first across everyone and then within signers, so that a difference between people is not mistaken for a cause."""
import collections, os, sys
import numpy as np
from data import Cohort, auc, unit
import representations
from representations import within_class
from whitening import low_rank, apply


def shape(prefix, C):
    """Measured on the landmarks: length, visibility, size in the picture, label flips, two hands, movement, jitter."""
    raw = np.memmap(prefix + ".bin", np.float32, "r").reshape(-1, 75, 4); out = np.full((len(C.rows), 8), np.nan)
    for i, r in enumerate(C.rows):
        a = np.array(raw[r["offset"]:r["offset"] + r["frames"]]); asp = np.array([r["width"], r["height"]]) / max(r["width"], r["height"]); xy = a[..., :2] * asp
        L, R = np.isfinite(a[:, 0, 0]), np.isfinite(a[:, 21, 0]); h = L | R
        if h.sum() < 3: continue
        f, l = np.argmax(h), len(h) - np.argmax(h[::-1]); span = slice(f, l); sh = np.linalg.norm(xy[:, 42 + 11] - xy[:, 42 + 12], axis=1); w = np.where(np.isfinite(xy[:, 21, :1]), xy[:, 21], xy[:, 0])[span]
        one = (L ^ R)[span]; side = R[span][one]; step = np.linalg.norm(np.diff(w, axis=0), axis=1) / np.nanmedian(sh)
        out[i] = [(l - f) / 15, h[span].mean(), np.nanmedian(sh), np.abs(np.diff(side.astype(int))).sum() if len(side) else 0, (L & R)[span].mean(), np.nansum(step), np.nanmedian(np.abs(np.diff(step))) if len(step) > 1 else np.nan, float(side.mean() < .5) if len(side) else np.nan]
    return out


NAMES = ["length of the sign (s)", "frames with a hand", "shoulder width in picture", "left/right label flips", "frames with two hands", "path length", "jitter", "signs with the other hand label", "length differs from examples", "examples disagree", "closest other taught sign", "closest other word", "recorded on a new day", "unknown to V3.1", "similar pair", "V3.1 unknown score"]
rows = []
for prefix in sys.argv[1:]:
    C = Cohort(prefix); representations.C, representations.E = C, C.emb; S = shape(prefix, C)
    for s in C.signers:
        X = apply(C.emb, low_rank(within_class([o for o in C.signers if o != s]), .05, 32))
        for signer, labels, ex, queries in C.episodes(20, 3, 2):
            if signer != s: continue
            P = unit(np.array([X[e].mean(0) for e in ex])); PP = P @ P.T - 2 * np.eye(len(P))
            for i, g in queries:
                if g != "taught": continue
                j = labels.index(C.label[i]); sim = P @ X[i]; e = ex[j]; r = C.rows[i]
                rows.append((os.path.basename(prefix) + ":" + s, sim.argmax() == j and sim[j] > .5, C.accepted[i] == C.label[i], [*S[i], abs(np.log(S[i, 0] / np.nanmean(S[e, 0]))), -np.mean([X[a] @ X[b] for a in e for b in e if a < b]), PP[j].max(), C.B[i].max(), r["new_day"], not r["known_to_general"], r["confusable"], C.gen[i, 1]]))
who = np.array([r[0] for r in rows]); ok = np.array([r[1] for r in rows]); F = np.array([r[3] for r in rows], float); gen = np.array([r[2] for r in rows])
print(f"{len(rows)} tests of taught signs, {100 * ok.mean():.1f} % matched\n")
print(f"{'':34s}{'failed':>8s} {'matched':>8s}   AUC for failing: all   within signer (range over signers with 5+ failures)")
for k, n in enumerate(NAMES):
    f = np.isfinite(F[:, k]); W = [auc(F[(who == s) & ~ok & f, k], F[(who == s) & ok & f, k]) for s in np.unique(who) if ((who == s) & ~ok & f).sum() >= 5]
    print(f"{n:34s}{np.median(F[~ok & f, k]) if len(np.unique(F[f, k])) > 2 else F[~ok & f, k].mean():8.2f} {np.median(F[ok & f, k]) if len(np.unique(F[f, k])) > 2 else F[ok & f, k].mean():8.2f}       {auc(F[~ok & f, k], F[ok & f, k]):.2f}         {np.mean(W):.2f}  ({min(W):.2f} to {max(W):.2f})" if W else n)
print(f"\n{'signer':16s} matched  V3.1 right | " + "  ".join(n[:18] for n in (NAMES[0], NAMES[1], NAMES[3], NAMES[4], NAMES[9], NAMES[10])))
for s in np.unique(who): m = who == s; print(f"{s:16s} {100 * ok[m].mean():6.1f} {100 * gen[m].mean():9.1f}   | " + "  ".join(f"{np.nanmean(F[m, k]):18.2f}" for k in (0, 1, 3, 4, 9, 10)))
