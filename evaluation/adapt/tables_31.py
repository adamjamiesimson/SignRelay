"""Markdown tables for docs/adapt/EVALUATION-3.1.md from benchmark-3.1 results.   python tables_31.py FRESH.json [HISTORICAL.json ...]"""
import json, os, sys

SYSTEMS = ["V3.1", "panel + V3.1", "sprint 3", "sprint 3.1"]
NAMES = dict(zip(SYSTEMS, ["V3.1 alone", "Original panel with V3.1", "Sprint 3 Adapt", "**Sprint 3.1 Adapt**"]))
ci = lambda r: "n/a" if not r else f"{r['pct']:.1f} % ({r['ci95'][0]:.0f} to {r['ci95'][1]:.0f})"
pc = lambda r: "n/a" if not r else f"{r['pct']:.1f} %"


def row(*c): print("| " + " | ".join(str(x) for x in c) + " |")
def head(*c): row(*c); row(*["---"] * len(c))


for path in sys.argv[1:]:
    R = json.load(open(path)); print(f"\n# {os.path.basename(path)}: {len(R['signers'])} signers, {R['recordings']} recordings")
    for k, T in R["byExamples"].items():
        print(f"\n## {k} example(s)\n"); t, kn, u = T["taught"], T.get("other known words", {}), T.get("unknown signs", {}); any_ = next(iter(t.values()))
        print(f"tests: taught {any_['trials']} ({any_['recordings']} recordings), known {next(iter(kn.values()))['trials'] if kn else 0}, unknown {next(iter(u.values()))['trials'] if u else 0} ({next(iter(u.values()))['recordings'] if u else 0} recordings)\n")
        head("", "Taught: right", "Taught: also offered", "Taught: wrong", "Other known words: right", "Known: wrong", "Unknown: wrong word", "Unknown: pointless question")
        for s in SYSTEMS:
            if s in t: row(NAMES[s], ci(t[s]["right"]), pc(t[s]["offered"]), ci(t[s]["wrong"]), ci(kn[s]["right"]) if s in kn else "", pc(kn[s]["wrong"]) if s in kn else "", ci(u[s]["wrong"]) if s in u else "", ci(u[s]["offered-wrong"]) if s in u else "")
        print("\nPer signer\n"); head("Signer", *[f"{NAMES[s]}: right" for s in SYSTEMS if s in t], "3.1: taught wrong", "3.1: unknown wrong")
        for i, who in enumerate(R["signers"]):
            v = lambda g, s, m: g[s][m]["perSigner"][i] if s in g and i < len(g[s][m]["perSigner"]) else ""
            row(f"{i + 1}", *[v(t, s, "right") for s in SYSTEMS if s in t], v(t, "sprint 3.1", "wrong"), v(u, "sprint 3.1", "wrong"))
        print("\nUnknown signs: wrong word (pointless question)\n"); head("", *[NAMES[x] for x in SYSTEMS if x in u])
        for g in [g for g in T if g.startswith("unknown signs, ")]: row(g[15:] + f" ({next(iter(T[g].values()))['trials']})", *[f"{ci(T[g][x]['wrong'])}, {pc(T[g][x]['offered-wrong'])}" for x in SYSTEMS if x in T[g]])
        print("\nKinds of taught sign: right (wrong)\n"); kinds = [g for g in T if g.startswith("taught, ")]; head("", *[NAMES[s] for s in SYSTEMS if s in t])
        for g in kinds: row(g[8:] + f" ({next(iter(T[g].values()))['trials']})", *[f"{pc(T[g][s]['right'])} ({pc(T[g][s]['wrong'])})" for s in SYSTEMS if s in t])
        if k in R["changes"]:
            print("\nTrial by trial against sprint 3.1\n"); head("Compared with", "Group", "Tests", "Lost right answers", "of which still offered", "Gained right answers", "Wrong answers removed", "Wrong answers added")
            for s, G in R["changes"][k].items():
                for g, c in G.items(): row(NAMES[s], g, c["trials"], c["rightBefore_notNow"], c["ofWhichStillOffered"], c["rightNow_notBefore"], c["wrongBefore_notNow"], c["wrongNow_notBefore"])
    for s, C in R.get("coverage", {}).items():
        print(f"\n## Accuracy against coverage, {s}\n"); head("Threshold", "Taught answered", "Right", "Wrong", "Other known right", "Unknown answered")
        for c in C: row(c["limit"], *[f"{c[x]} %" for x in ("taughtAnswered", "taughtRight", "taughtWrong", "knownRight", "unknownAnswered")])
    if "byVocabularySize" in R:
        print("\n## Vocabulary size, 3 examples\n"); head("Signs taught", "Signers", "Sprint 3: right", "3.1: right", "3.1: taught wrong", "Sprint 3: unknown wrong", "3.1: unknown wrong", "3.1: known right (V3.1 alone)")
        for n, T in R["byVocabularySize"].items():
            t, u, kn = T["taught"], T.get("unknown signs", {}), T.get("other known words", {}); g = lambda G, s, m: pc(G[s][m]) if s in G else ""
            row(T["signsTaught"], T["signers"], g(t, "sprint 3", "right"), g(t, "sprint 3.1", "right"), g(t, "sprint 3.1", "wrong"), g(u, "sprint 3", "wrong"), g(u, "sprint 3.1", "wrong"), f"{g(kn, 'sprint 3.1', 'right')} ({g(kn, 'V3.1', 'right')})")
