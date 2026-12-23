"""Weighted scoring for the decision work: every signer counts the same in every cell, and a full sweep takes seconds."""
import itertools, warnings
from common import *
from decide import derive, weight, fit, chances, SETS, v31
warnings.filterwarnings("ignore")
SIZES = (5, 10, 25, 50, 100, 250, 400)


class Bench:
    """Trials of one file, with one weight per trial so that weighted sums are means over signers."""
    def __init__(s, path, ks=None):
        d = dict(np.load(path, allow_pickle=True))
        if ks: m = np.isin(d["k"], ks); d = {a: v[m] for a, v in d.items()}
        s.d = derive(d); s.F = folds(np.unique(d["signer"])); s.w = weight(s.d); _, s.sig = np.unique(d["signer"], return_inverse=True)
    def cells(s, rows, extra=None):
        """For these rows: cell id (size x group) and weight."""
        d = s.d; size = np.searchsorted(SIZES, d["size"][rows]); c = size * 3 + d["group"][rows]; key_ = c * 100 + s.sig[rows]; use = np.ones(len(rows), bool) if extra is None else extra[rows]
        n = np.bincount(key_[use], minlength=2100); people = np.array([(n[i * 100:(i + 1) * 100] > 0).sum() for i in range(21)]); return c, np.where(use, 1 / np.maximum(n[key_], 1) / np.maximum(people[c], 1), 0)
    def cross(s, cols):
        a, b = np.zeros(len(s.w)), np.zeros(len(s.w))
        for f in s.F: o = np.isin(s.d["signer"], f); x, y = chances(s.d, cols, fit(s.d, ~o, cols, s.w)); a[o], b[o] = x[o], y[o]
        return a, b


def outcome(d, own, other, suggest, general, ask, option=.15, twin=(.8, .1)):
    """0 right, 1 wrong personal, 2 wrong general, 3 question with the right answer, 4 pointless question, 5 nothing. The rules of lib/adapt/arbitration.ts."""
    top, best = d["_top"], d["_best"]; same = (d["pair"] >= twin[0]) & (d["next"] < twin[1]) & (own >= other) & (own + other >= ask)
    sp = ~same & (own >= suggest) & (own >= other); sg = ~same & ~sp & d["accepted"] & (d["agree"] == 0) & (other >= general) & (other >= own); a = ~same & ~sp & ~sg & (own + other >= ask)
    hit = (best & (own >= option)) | (top & (other >= option)) | (a & d["_second"]); both = best | ((d["second"] == d["truth"]) & (d["group"] == 0))
    return np.select([same & both, same, sp & (best | (d["agree"] > 0) & top), sp, sg & top, sg, a & hit, a], [3, 4, 0, 1, 0, 2, 3, 4], 5)


def rates(o, c, w): return 100 * np.bincount(c * 6 + o, w, minlength=126).reshape(7, 3, 6)


def curve(B, own, other, k, extra=None, general=.6):
    rows = np.flatnonzero(B.d["k"] == k); d = {a: v[rows] for a, v in B.d.items()}; c, w = B.cells(rows, extra); out = []
    for s in np.r_[np.arange(.05, .9, .05), .92, .94, .96, .97, .98, .99, .995, .998]: out.append(rates(outcome(d, own[rows], other[rows], s, general, 2.), c, w))
    return np.array(out)


def at(R, size, x):
    i = SIZES.index(size); u = R[:, i, 2, 1] + R[:, i, 2, 2]; t = R[:, i, 0, 0]; o = np.argsort(u); return np.interp(x, u[o], t[o], left=np.nan, right=np.nan)
