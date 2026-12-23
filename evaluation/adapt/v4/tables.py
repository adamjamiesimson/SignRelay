"""The tables of EVALUATION-4.md from a result of score.py.   python tables.py SCORE.json"""
import json, sys

def cell(b, g, w, s): x = b[g][w][s]; return f"{x['pct']:.1f} % ({x['ci95'][0]:.0f} to {x['ci95'][1]:.0f})"
def row(*c): print("| " + " | ".join(map(str, c)) + " |")
def head(*c): print(); row(*c); row(*["---"] * len(c))


def main(path):
    global S
    r = json.load(open(path)); first = next(iter(r["sizes"].values()))["taught"]["right"]; S = [s for s in first if "minus" not in s]; D = [s for s in first if "minus" in s]; last = S[-1]; sizes = {int(n): b for n, b in r["sizes"].items()}
    measures = [("Taught: right word suggested", "taught", "right"), ("Taught: right word offered in a choice", "taught", "question with the right answer"), ("Taught: wrong word suggested", "taught", "wrong"), ("Unknown signs: wrong word suggested", "unknown signs", "wrong"), ("Unknown signs V3.1 never met: wrong word suggested", "unknown signs V3.1 never met", "wrong"), ("Unknown signs V3.1 never met: pointless question", "unknown signs V3.1 never met", "question"), ("Unknown signs: pointless question", "unknown signs", "question"), ("Other known words: right", "other known words", "right"), ("Other known words: wrong", "other known words", "wrong")]
    print(f"{r['recordings']} recordings, {r['examples']} example(s) per sign. Brackets: 95 % intervals.")
    for title, g, w in measures:
        if not any(g in b for b in sizes.values()): continue
        head(title, "Signers", *S, *D)
        for n, b in sizes.items():
            if g in b: row(f"{n} signs", b["signers"], *(cell(b, g, w, s) for s in S), *(f"{b[g][w][d]['points']:+.1f} ({b[g][w][d]['ci95'][0]:+.0f} to {b[g][w][d]['ci95'][1]:+.0f})" for d in D))
    head("Worst signer: taught, right", *S)
    for n, b in sizes.items(): row(f"{n} signs", *(f"{min(b['taught']['right'][s]['perSigner']):.0f} %" for s in S))
    head(f"Each signer, Adapt 3.1 → {last[6:]}", "Taught, right", "Unknown signs, wrong word")
    for n, b in sizes.items():
        f = lambda g, w: ", ".join(f"{x:.0f} → {y:.0f}" for x, y in zip(b[g][w]["Adapt 3.1"]["perSigner"], b[g][w][last]["perSigner"])) if g in b else "-"
        row(f"{n} signs", f("taught", "right"), f("unknown signs", "wrong"))
    head("Kind of sign", "Signs taught", "Tests", *(f"{s}: right / offered / wrong" for s in S))
    for g in ("taught, in V3.1", "taught, new to V3.1", "taught, similar to another taught sign", "taught, similar but not a same-sign pair", "taught, no same-sign pair", "unknown signs, no same-sign pair"):
        for n, b in sizes.items():
            if g in b and n >= 25: row(g, n, b[g]["tests"], *(" / ".join(f"{b[g][w][s]['pct']:.0f}" for w in ("right", "question with the right answer", "wrong")) for s in S))
    k = next(x for x in next(iter(sizes.values())) if x.startswith("most frequent"))
    print()
    for n, b in sizes.items(): print(f"- {n} signs: " + ", ".join(f"{x['signed']} shown as {x['shown']} ({x['share']} %)" for x in [x for x in b[k] if x["signed"] != x["shown"]][:6]))


if __name__ == "__main__": main(sys.argv[1])
