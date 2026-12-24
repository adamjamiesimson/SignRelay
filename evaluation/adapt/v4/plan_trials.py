"""The trials of PROTOCOL-4.0.md for one cached cohort.   python plan_trials.py CACHE OUT.json EXAMPLES [SIZES]
Only chooses who is taught what and which recordings are tested. The answers come from benchmark-4.ts."""
import sys
from common import *

DRAWS = {5: 8, 10: 6, 25: 5, 50: 4, 100: 3, 250: 2, 400: 1, 500: 1}


def main(cache, out, k, sizes=None, language="asl"):
    D = Data(cache); trials = []
    for size, n in DRAWS.items():
        if size not in (sizes or (10, 25, 50, 100, 250, 500)): continue      # 5 and 400 only when asked for: they were not part of PROTOCOL-4.0
        for s in D.signers:
            for turn, (names, ex, q, t) in enumerate(D.draws(s, size, k, n, seed=4)):
                trials.append(dict(signer=s, size=size, turn=turn, signs=[dict(label=l, known=l in CLASS, examples=[int(i) for i in e]) for l, e in zip(names, ex)], queries=[int(i) for i in q], truth=[int(c) for c in t]))
    json.dump(dict(cache=cache, language=language, examples=k, trials=trials), open(out, "w")); print(len(trials), "vocabularies,", sum(len(t["queries"]) for t in trials), "tests;", {n: len({t["signer"] for t in trials if t["size"] == n}) for n in DRAWS})


if __name__ == "__main__": main(sys.argv[1], sys.argv[2], int(sys.argv[3]), [int(x) for x in sys.argv[4].split(",")] if len(sys.argv) > 4 else None, *sys.argv[5:6])
