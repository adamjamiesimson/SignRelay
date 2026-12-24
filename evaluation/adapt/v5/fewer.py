"""The same signs, people and tests with fewer examples.   python fewer.py TRIALS.json K OUT.json"""
import json, sys
P = json.load(open(sys.argv[1])); k = int(sys.argv[2]); assert k < P["examples"]; P["examples"] = k
for t in P["trials"]:
    for s in t["signs"]: s["examples"] = s["examples"][:k]
json.dump(P, open(sys.argv[3], "w"))
