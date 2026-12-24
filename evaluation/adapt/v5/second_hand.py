"""What a lost second hand costs.   python second_hand.py PLAN_WITH_ROLES LM_DIR OUT.json
When the tracker gives both hands the same left/right label, V3.1's input rule keeps one, and so does every saved example. extract_new.py keeps the other one too.
Each recording is read twice: as stored today, and with the second hand put into the free place. Then everybody's signs are matched by the average of 3 examples:
both ways the same, and with the examples taught one way and the tests seen the other. Only recordings that were extracted with the second hand kept."""
import glob
from embed import *
sys.path.insert(0, os.path.join(ROOT, "engine-v3", "pipeline"))
import collections, cache as C
from common import unit

S, T = 8192, 48


def pack(p):
    p = p[:, :55]; hand = np.isfinite(p[:, :42, 0]).any(1)
    if hand.sum() < 4: return None
    i = np.flatnonzero(hand); p = p[max(0, i[0] - 2):i[-1] + 3]
    if len(p) > T: p = p[np.floor(np.arange(T) * (len(p) - 1) / (T - 1) + .5).astype(int)]
    return np.clip(np.round(p * S), -32767, 32767) / S


def both(z):
    p = C.gather(z); q = p.copy(); d = z["hand_dropped"].astype(np.float32); w, h = float(z["width"]), float(z["height"]); d[..., 0] *= w / max(w, h); d[..., 1] *= h / max(w, h); n = 0
    for t in np.flatnonzero(np.isfinite(d[:, 0, 0])):
        for s in (0, 1):
            if not np.isfinite(q[t, s * 21, 0]): q[t, s * 21:s * 21 + 21] = d[t]; n += 1; break
    hand = np.isfinite(p[:, [0, 21], 0]); return pack(p), pack(q), n / max(1, hand.any(1).sum()), hand.all(1).sum() / max(1, hand.any(1).sum())


if __name__ == "__main__":
    plan, lm, out = sys.argv[1:4]; rows = []; s4 = session(); s3, _ = C.session(); clips = []
    for r in json.load(open(plan)):
        f = f"{lm}/{r['split']}/{r['sign']}/{r['file'][:-4]}.npz"
        if r["role"] == "unknown" or not os.path.exists(f): continue
        try: z = np.load(f)
        except Exception: continue
        if "hand_dropped" not in z: continue
        a, b, lost, two = both(z)
        if a is not None: rows.append(dict(r, lost=lost, two=two)); clips.append((a, b))
    three = lambda cs: np.concatenate([s3.run(["embedding"], C.batch([c]))[0] for c in cs])
    with ThreadPoolExecutor(2) as pool: E = {(m, w): np.concatenate(list(pool.map(f, [[c[w] for c in clips[i:i + 32]] for i in range(0, len(clips), 32)]))) for m, f in (("V3.1", three), ("V4 L", lambda cs: run(s4, cs)[0])) for w in (0, 1)}
    lost, two = np.array([r["lost"] for r in rows]), np.array([r["two"] for r in rows]); res = dict(recordings=len(rows), lost_over_10=round(float((lost > .1).mean()) * 100, 1), lost_over_30=round(float((lost > .3).mean()) * 100, 1), two_hands_seen_over_30=round(float((two > .3).mean()) * 100, 1), models={})
    by = collections.defaultdict(list)
    for i, r in enumerate(rows): by[r["signer"], r["label"]].append(i)
    for m in ("V3.1", "V4 L"):
        R = collections.defaultdict(lambda: collections.defaultdict(list)); same = (E[m, 0] * E[m, 1]).sum(1)
        for s in sorted({r["signer"] for r in rows}):
            names = [l for (p, l), v in by.items() if p == s and len(v) >= 4]
            if len(names) < 10: continue
            for how, (te, qu) in {"as stored today": (0, 0), "second hand kept": (1, 1), "taught before, seen after": (0, 1)}.items():
                P = unit(np.array([E[m, te][by[s, l][:3]].mean(0) for l in names]))
                for c, l in enumerate(names):
                    for i in by[s, l][3:]: ok = (E[m, qu][i] @ P.T).argmax() == c; R[how]["all"].append((s, ok)); worst = max(lost[by[s, l][:3]].max(), lost[i]); R[how]["a second hand was lost" if worst > .1 else "none lost"].append((s, ok))
        res["models"][m] = dict(similarity_between_readings={k: round(float(np.median(same[q])), 3) for k, q in (("lost over 10 %", lost > .1), ("lost over 30 %", lost > .3)) if q.any()}, right={h: {g: dict(tests=len(v), pct=round(100 * float(np.mean([o for _, o in v])), 1)) for g, v in x.items()} for h, x in R.items()})
    json.dump(res, open(out, "w"), indent=1); print(json.dumps(res, indent=1))
