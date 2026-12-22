"""Print a benchmark result as tables. python show.py RESULT.json"""
import json, sys
R = json.load(open(sys.argv[1]))
cell = lambda v: "-" if v is None else f"{v['pct']:.1f}"
def table(T):
    for g, S in T.items():
        for s, v in S.items():
            print(f"  {g:33s} {s:26s} n={v['trials']:5d} right {cell(v['right']):>5s} [{v['right']['ci95'][0]}-{v['right']['ci95'][1]}] wrong {cell(v['wrong']):>5s} offered {cell(v['offered']):>5s} offered-wrong {cell(v['offered-wrong']):>5s} none {cell(v['none']):>5s} | wrong personal {cell(v['personalWrong'])}")
for k, T in R["examplesPerSign"].items(): print(f"--- {k} example(s) per sign"); table(T)
print("--- general words not taught: right general answers lost / gained", {k: (v["lost"], v["gained"], v["trials"]) for k, v in R["generalWordsNotTaught"].items()})
c = R["corrections"]; print(f"--- corrections: {c['corrections']} in {c['used']} uses"); 
for w in ("before", "after"): print(w); table({g: {s: v for s, v in S.items() if s != "personal"} for g, S in c[w].items()})
print("--- checks", R["teachingChecks"])
