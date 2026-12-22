"""One decision over three hypotheses (your sign, the general word, neither) against sprint 3's ordered rules. (Priority 1)
python joint.py PREFIX [sizes] [ks]
Coefficients AND thresholds come from the other signers, so every row is what a new user would get."""
import collections, itertools, os, sys, warnings
import numpy as np
from data import Cohort, CLASS, PROTO, unit
warnings.filterwarnings("ignore")
from sklearn.linear_model import LogisticRegression
import representations, whitening
from representations import within_class
from whitening import low_rank, apply

C = Cohort(sys.argv[1]) if len(sys.argv) > 1 else None
sig = lambda z: 1 / (1 + np.exp(-z))
FEATURES = ["sim", "next", "general", "agree", "g", "pu", "proto", "agree_g", "logk"]


def trials(sizes, ks, repeats=2, rank=64, h=.05, seed=0):
    representations.C, representations.E = C, C.emb; whitening.C, whitening.E = C, C.emb
    T = {s: low_rank(within_class([o for o in C.signers if o != s]), h, rank) for s in C.signers}
    X = {s: apply(C.emb, T[s]) for s in C.signers}; G = {s: apply(PROTO, T[s]) for s in C.signers}; B = {s: X[s] @ G[s].T for s in C.signers}
    out = collections.defaultdict(list)
    for size, k in itertools.product(sizes, ks):
        for signer, labels, ex, queries in C.episodes(size, k, repeats, seed):
            q = np.array([i for i, _ in queries]); r = np.arange(len(q)); own = np.array([CLASS.get(l, -1) for l in labels])
            for tag, E, bg in (("old_", C.emb, C.B), ("", X[signer], B[signer])):
                S = E[q] @ unit(np.array([E[e].mean(0) for e in ex])).T; b = S.argmax(1); s = S[r, b]; O = S.copy(); O[r, b] = -1; o = O.argmax(1)
                W = bg[q].copy(); m = own[b] >= 0; W[r[m], own[b][m]] = -1
                out[tag + "sim"].append(s); out[tag + "next"].append(np.minimum(s - O.max(1), .5)); out[tag + "general"].append(s - W.max(1)); out[tag + "best"].append(np.array(labels)[b])
                out[tag + "second"].append(np.array(labels)[o]); out[tag + "second_sim"].append(S[r, o])
            g = C.gen[q]; top = np.array([C.top[i] for i in q]); agree = (top == out["best"][-1]) * 1.
            for n, v in dict(agree=agree, g=g[:, 0], pu=g[:, 1], proto=g[:, 2], agree_g=agree * g[:, 0], logk=np.full(len(q), np.log(k)), top=top, accepted=np.array([C.accepted[i] or "" for i in q]), truth=np.array([C.label[i] for i in q]),
                             group=np.array([x for _, x in queries]), signer=np.full(len(q), signer), size=np.full(len(q), size), k=np.full(len(q), k), clip=q).items(): out[n].append(v)
    d = {n: np.concatenate(v) for n, v in out.items()}
    d["target"] = np.where((d["best"] == d["truth"]) & (d["group"] == "taught"), 0, np.where(d["top"] == d["truth"], 1, 2)); return d


def weights(d, mix):
    cell = list(zip(d["signer"], d["group"], d["size"], d["k"])); n = collections.Counter(cell); w = np.array([mix[c[1]] / n[c] for c in cell]); return w * len(w) / w.sum()


def fit(d, m, cols, mix={"taught": .5, "known": .25, "unknown": .25}):
    A = np.stack([d[c] for c in cols], 1); mu, sd = A[m].mean(0), A[m].std(0) + 1e-9
    model = LogisticRegression(C=10, max_iter=3000).fit((A[m] - mu) / sd, d["target"][m], sample_weight=weights(d, mix)[m])
    return lambda D: model.predict_proba((np.stack([D[c] for c in cols], 1) - mu) / sd)


def outcomes(d, P, suggest, offer, general=None):
    """right, wrong, offered, offered without the right answer, nothing. `general` is the bar for a word V3.1 itself accepts."""
    lead, second = np.where(P[:, 0] >= P[:, 1], 0, 1), None
    name = np.where(lead == 0, d["best"], d["top"]); other = np.where(lead == 0, d["top"], d["best"]); p = P[:, :2].max(1)
    # A general word is only ever suggested when V3.1's own policy accepts it. Adapt may hold one back, never add one.
    ok, alt = name == d["truth"], other == d["truth"]; S = np.where(lead == 0, p >= suggest, (p >= (suggest if general is None else general)) & (d["accepted"] != "")); O = ~S & (P[:, :2].sum(1) >= offer)
    return np.stack([S & ok, S & ~ok, O & (ok | alt), O & ~(ok | alt), ~S & ~O], 1)


def sprint3(d):
    """lib/adapt/arbitration.ts as frozen in sprint 3."""
    conf = lambda s, m: sig(-1.0557 + 3.5999 * s + 6.1949 * m); lead = np.minimum(d["old_next"], d["old_general"]); c = conf(d["old_sim"], lead); c2 = conf(d["old_second_sim"], d["old_second_sim"] - d["old_sim"])
    g = sig(-2.134 + .6567 * d["g"] - 10.122 * d["pu"] + 1.402 * d["proto"]); t = d["truth"]; b, w = d["old_best"], d["accepted"]; has = w != ""
    strong, possible = c >= .9, c >= .3; agree = (b == d["top"]) & (has | possible)
    right = np.zeros((len(t), 5), bool); say = np.full(len(t), "", object); ask = np.zeros(len(t), bool)
    say[agree] = b[agree]; rest = ~agree; m = rest & has & ~possible; say[m] = w[m]; m = rest & has & strong & (c - g >= .1); say[m] = b[m]; ask |= rest & has & possible & ~m
    n = rest & ~has; m = n & strong & ~(c2 >= .9); say[m] = b[m]; ask |= n & strong & (c2 >= .9); ask |= n & possible & ~strong
    hit = (b == t) | (has & (w == t)) | (~has & (((c2 >= .3) & (d["old_second"] == t)) | ((g >= .3) & (d["top"] == t)))); s = say != ""
    return np.stack([s & (say == t), s & (say != t), ask & hit, ask & ~hit, ~s & ~ask], 1)


def general_only(d): s = d["accepted"] != ""; ok = d["accepted"] == d["truth"]; z = np.zeros_like(s); return np.stack([s & ok, s & ~ok, z, z, ~s], 1)


def rates(d, O, m, mean=True):
    per = [O[m & (d["signer"] == s)].mean(0) * 100 for s in C.signers if (m & (d["signer"] == s)).sum()]
    return np.mean(per, 0) if mean else np.array(per)


def pick(d, P, m, limit):
    """Most right answers for taught signs and other known words on the signers in `m`, minus a price for exceeding each limit."""
    best = None; people = [m & (d["signer"] == s) for s in C.signers if (m & (d["signer"] == s)).any()]
    R = [[np.flatnonzero(x & (d["group"] == g)) for x in people] for g in ("taught", "known", "unknown")]
    before = np.mean([general_only(d)[i, 0].mean() for i in R[1] if len(i)]) * 100  # what V3.1 alone gets right among other known words
    for s, o, g in itertools.product(np.arange(.5, .97, .04), np.arange(.3, .95, .08), np.arange(.2, .95, .1)):
        O = outcomes(d, P, s, o, g); t, k, u = (np.mean([O[i].mean(0) for i in r if len(i)], 0) * 100 for r in R)
        value = t[0] + .4 * t[2] + k[0] + .4 * k[2] - 6 * max(0, u[1] - limit["unknown"]) - 6 * max(0, t[1] - limit["wrong"]) - 2 * max(0, u[3] - limit["ask"]) - 6 * max(0, limit.get("keep", 0) * before - k[0])
        if best is None or value > best[0]: best = (value, s, o, g)
    return best[1:]


def report(name, d, O, each=False):
    at = lambda g: rates(d, O, d["group"] == g); t, k, u = at("taught"), at("known"), at("unknown")
    print(f"{name:44s} taught: right {t[0]:5.1f} offered {t[2]:5.1f} wrong {t[1]:4.1f} | other known words: right {k[0]:5.1f} offered {k[2]:4.1f} wrong {k[1]:4.1f} | unknown: wrong {u[1]:4.1f} pointless question {u[3]:5.1f}", flush=True)
    if each: print("      per signer: right", np.round(rates(d, O, d["group"] == "taught", False)[:, 0]).astype(int), "unknown wrong", np.round(rates(d, O, d["group"] == "unknown", False)[:, 1], 1))


def crossfit(d, cols, limit, mix={"taught": .5, "known": .25, "unknown": .25}):
    O = np.zeros((len(d["truth"]), 5), bool); chosen = []
    for s in C.signers:
        m = d["signer"] != s; P = fit(d, m, cols, mix)(d); a = pick(d, P, m, limit); chosen.append(tuple(np.round(a, 3))); O[~m] = outcomes(d, P, *a)[~m]
    return O, chosen


if __name__ == "__main__":
    sizes = [int(x) for x in (sys.argv[2] if len(sys.argv) > 2 else "20").split(",")]; ks = [int(x) for x in (sys.argv[3] if len(sys.argv) > 3 else "3").split(",")]
    d = trials(sizes, ks); print(len(d["truth"]), "trials", collections.Counter(d["group"]), "distinct unknown clips", len(set(d["clip"][d["group"] == "unknown"])))
    report("V3.1 alone", d, general_only(d), True); report("sprint 3 Adapt", d, sprint3(d), True)
    for unknown in (3, 5, 7, 9):
        O, chosen = crossfit(d, FEATURES, dict(unknown=unknown, wrong=1.5, ask=8., keep=.95 if unknown > 5 else 0)); report(f"joint, unknown limit {unknown}", d, O, unknown == 5); print("      suggest, ask, general:", collections.Counter(tuple(float(v) for v in c) for c in chosen).most_common(2))
