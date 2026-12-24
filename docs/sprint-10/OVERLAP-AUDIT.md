# Which model saw which recordings

Written 24 December 2026, before any Sprint 10 training. It replaces the *planned* training lists used in
[PR 77](https://github.com/adamjamiesimson/SignRelay/pull/77) with the lists the V4 networks were really trained from, and adds
Adapt 4's test C, which PR 77 did not know about.

**Files:** [`engine-v4/ledger/`](../../engine-v4/ledger): `ledger-v2.jsonl.gz` (recording, person, uses), `uses-v2.json` (what each use
was, which models trained on it, who scored it), `overlap-v2.json` (all counts below), `build.py` (rebuilds the three from PR 77's version 1).

## What each model was trained on

| Model | PopSign | FSBoard | ASL Citizen | People |
| --- | --- | --- | --- | --- |
| V3.1 (production), and the Sprint 2 engine, which runs the same weights | up to 19,587 clips, 58 people | 740 | 0 | 113 |
| V4 L (`v4.0-l1`) | 14,807 own clips, 29,761 with V3.1's | 735 | **0** | 113 |
| V4 R (`v4.0-r1`) | the same as L | 735 | **14,227 clips, 35 people** | 148 |

V3.1's own list was not kept, so its plan is an upper bound. Both V4 models contain V3.1 members and inherit those clips. The people in
PopSign and FSBoard overlap (39 use both). V4's plan named 31,777 + 31,783 clips; less than half was used.

## PR 77's findings, recounted

| Overlap | On the plans (PR 77) | On what was trained |
| --- | --- | --- |
| Adapt 4 test B (PopSign, 8 people) and V4 training | 2,052 recordings | **1,699** recordings, all 8 people. Both V4 models |
| Adapt 4 test A (ASL Citizen, 8 people) and V4 R training | 2,317 | **1,085** recordings, 4 of 8 people. **R only; L has none** |
| Adapt 4 test **C** (ASL Citizen, 14 people) and V4 R training | not checked | **866** recordings, 4 of 14 people. R only |
| Adapt 4 test A and V4's webcam test | 551 | 551 recordings, 4 people |
| Adapt 4 test **C** and V4's webcam test | not checked | **825** recordings, 7 people |
| Adapt 4 test C and V4's webcam development set | not checked | 437 recordings, 3 people |
| Adapt 4 development and V4's PopSign test | 227 | 227 recordings, all 10 people |
| Sprint 2's webcam test and V4 R training | not listed | 1,282 of 1,604 recordings, all 34 people |

One entry of version 1 was wrong: it lists plan E as training data of the Sprint 2 engine. Only discarded experiments used it.

## Which published results still stand

| Result | Status |
| --- | --- |
| V4 report, all of holdout-4 (R, L, S2, V3.1) | **Valid.** No test person or recording was in any training set. The PopSign test people were scored in earlier sprints, as that report says |
| Adapt 3.1 and Adapt 4 on V3.1 (tests A and C) | **Valid.** V3.1 saw none of these people |
| Adapt 4, test B | **Comparison only**, as its report says: V3.1 was trained on other recordings of all 8 people |
| Sprint 2's webcam test (holdout-3) | **Valid for V3.1 and S2.** Must never be used for V4 R |
| V4's few-shot comparison (8 PopSign validation signers) | **Development evidence.** V4's thresholds and epochs were chosen on the same people |

## What can test V4 together with Adapt

| Cohort | With V4 **L** | With V4 **R** |
| --- | --- | --- |
| Adapt development (18 PopSign people) | Fitting only. 8 of them chose V4's epochs and thresholds | Fitting only |
| Test A | **Usable, signer-independent.** Already scored with V3.1, so not a first look | Only the 4 people outside training (2,566 recordings) |
| Test B | **Not usable.** Trained on all 8 people and 1,699 of the recordings | **Not usable** |
| Test C | **Usable, signer-independent**, with the same remark. 3 of 14 people were V4 development people, 7 were in V4's final test | Only 10 people (6,112 recordings) |
| Holdout-4 | Spent for V4 recognition. Adapt has not used 2,708 of the 4,084 webcam recordings, but it has scored all 11 people | same |

**No recording of isolated ASL is left that neither project has a claim on and that shows a new person**, unless the owner accepts
Sem-Lex's terms. What is left for Sprint 10 is described in [PROTOCOL.md](PROTOCOL.md).

## What V4.1 added

`ledger-v41.jsonl.gz` and `overlap-v41.json`, built by `engine-v4/ledger/add_v41.py` from the clips the trainer really used.

| | Recordings | People | Shared with V4.1 L training |
| --- | --- | --- | --- |
| Additional PopSign training clips | 12,907 | 58 | |
| `aslc_h5`, final webcam test | 2,370 | 22 | none; no recording in any other evaluation |
| `pop_h5`, final phone test | 1,679 | 10 | none; people reused, recordings new |
| `aslc_dev5`, development | 2,373 | 12 | none; 509 recordings were in Sprint 2's test, 415 are in Adapt's tests A and C |

## Checking a new plan

```bash
cp engine-v4/ledger/ledger-v2.jsonl.gz DATA_ENGINE/protection/ledger.jsonl.gz      # DATA_ENGINE: a checkout of PR 77
python -c "import json;json.dump(json.load(open('engine-v4/ledger/uses-v2.json'))['uses'],open('DATA_ENGINE/protection/uses.json','w'))"
cd DATA_ENGINE && python -m signdata check PLAN.json --purpose train
```
