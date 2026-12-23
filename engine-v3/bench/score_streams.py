"""Score run-streams output under any decision policy. Import `score` or run:
  python score_streams.py STREAMS.json EVENTS.json --policy policy.json [--policy ...]
Assignment (fixed in PROTOCOL.md): an accept can be credited to a sign when emitted between the sign's start and the
later of end + 1.0 s and the next sign's start + 0.5 s. Each sign is credited once. An accept that matches no open sign
of its label is wrong (or a false accept on unknown/motion items); a repeat of an already credited sign is a duplicate."""
import argparse, bisect, json


def accepted(e, pol):
    if e.get("kind") == "phrase": return True  # the phrase decoder applies its own gates
    return e["unk"] < pol["max_unknown"] and e["p"] >= pol["min_top1"] and e["hands"] >= pol.get("min_hand_frames", 3) \
        and (pol.get("min_proto") is None or e["proto"] >= pol["min_proto"]) and (pol.get("min_margin") is None or e["p"] - e["p2"] >= pol["min_margin"])


def score(spec, events, accept, detail=None, late=1000):
    """late: ms after a sign's end in which its word still counts (PROTOCOL: 1000; Amendment 2 also reports 2500)."""
    r = dict(signs=0, correct=0, wrong=0, duplicate=0, unknown=0, unknown_accepted=0, motion_items=0, motion_accepts=0, stray=0, wrong_signs=0)
    minutes = 0.0; delays = []
    by = {}
    for e in events: by.setdefault(e["stream"], []).append(e)
    for si, s in enumerate(spec["streams"]):
        T = s["truth"]; minutes += sum(t["clip"][1] - t["clip"][0] for t in T) / 60000
        hi = [max(t["end"] + late, (T[i + 1]["start"] + 500) if i + 1 < len(T) else 0) for i, t in enumerate(T)]
        hit, bad = [0] * len(T), [0] * len(T); starts = [t["start"] for t in T]
        for e in by.get(si, []):
            if not accept(e): continue
            j = bisect.bisect_right(starts, e["t"]) - 1
            c = [i for i in range(max(0, j - 4), j + 1) if e["t"] <= hi[i]]
            m = [i for i in c if T[i]["label"] == e["best"]]
            f = [i for i in m if not hit[i]]
            if f: hit[f[0]] = 1; delays.append(e["t"] - T[f[0]]["end"])
            elif m: r["duplicate"] += 1
            elif c: bad[c[0]] += 1
            else: r["stray"] += 1
        for i, t in enumerate(T):
            if t["role"] == "known": r["signs"] += 1; r["correct"] += hit[i]; r["wrong"] += bad[i]; r["wrong_signs"] += bad[i] > 0
            elif t["role"] == "motion": r["motion_items"] += 1; r["motion_accepts"] += bad[i]
            else: r["unknown"] += 1; r["unknown_accepted"] += bad[i] > 0
            if detail is not None: detail.append((s["signer"], t["key"], t["role"], hit[i], bad[i]))
    r["minutes"] = round(minutes, 2); n = r["signs"]
    if n:
        r["recall"] = r["correct"] / n; r["wrong_rate"] = r["wrong"] / n; r["precision"] = r["correct"] / max(1, r["correct"] + r["wrong"])
        delays.sort(); r["delay_p50"] = round(delays[len(delays) // 2]) if delays else None; r["delay_p95"] = round(delays[int(len(delays) * .95)]) if delays else None
    if r["unknown"]: r["unknown_far"] = r["unknown_accepted"] / r["unknown"]
    if r["motion_items"]: r["false_per_min"] = r["motion_accepts"] / minutes
    return {k: round(v, 4) if isinstance(v, float) else v for k, v in r.items()}


if __name__ == "__main__":
    ap = argparse.ArgumentParser(); ap.add_argument("spec"); ap.add_argument("events"); ap.add_argument("--policy", action="append", required=True)
    a = ap.parse_args(); spec = json.load(open(a.spec)); ev = json.load(open(a.events))["events"]
    for p in a.policy: print(p.split("/")[-1], json.dumps(score(spec, ev, lambda e, q=json.load(open(p)): accepted(e, q))))
