# Keeping tests honest

`data-engine/protection/` records every recording that earlier sprints trained, tuned or tested on: 123,684 recordings in 38 uses. Each cohort was rebuilt from its sprint's own script. Where a sprint had committed a hash of its file list, the rebuilt list matched it.

## Before you train or test

```bash
cd data-engine
python -m signdata check plan.json --purpose train --dataset popsign-v2.1 --clean plan-clean.json
python -m signdata check test.json --purpose test --model v4-l --dataset popsign-v2.1
```

The first fails if the plan contains recordings from a live test or development set, people from a live test, or anything reserved. `--clean` writes the plan without them and lists what it removed. The second fails if the model was trained on any of the recordings or people. Add a new model or cohort to `USES` in `protection/build_ledger.py` when you register it.

A **finished** test gives a warning, not an error. You may train on it, but the new model can never be scored on it again.

## Conflicts between V4 and Adapt 4

Both protocols were registered on 23 December 2026, and neither could see the other's plan.

| Conflict | Recordings |
|---|---|
| V4's PopSign training includes Adapt 4 test B (`new`, 8 people) | 2,052 |
| V4 track R training includes Adapt 4 test A (`aslc`, 4 of its 8 people) | 582 + 1,735 |
| Adapt 4 test A and V4's ASL Citizen holdout are partly the same recordings | 551 |
| Adapt 4's development set and V4's PopSign holdout are partly the same recordings | 227 |

- **Adapt 4 tested with V3.1 is not affected.** Adapt 4 tested on top of a V4 model is, unless V4 trains without those recordings.
- V4 can remove them with `--clean`: 2,052 of 31,777 PopSign rows, and 2,317 of 31,783 ASL Citizen rows.
- V4's PopSign holdout stays valid for V4 alone. It is not independent for a combined V4 and Adapt 4 system, because Adapt 4 was tuned on 227 of its recordings.

## Who is who

| Datasets | What is known |
|---|---|
| PopSign v2.1 and FSBoard | Same signer codes. 82 people are in both, always in the same split. Treated as the same people |
| PopSign v1.0 and v2.1 | 47 participants matched by comparing listed recordings. 20 of them changed split, so v1.0's split must not be used |
| Slovo | The published split is **not** signer-independent: 92 of 194 people are in both halves |
| ASL Citizen and PopSign | Not known. The codes cannot be compared |
| WLASL | Signer numbers are believed to come from automatic face grouping, which was not verified. Treat them as approximate |
| WLASL and SignRelay | V4 calls it new to the project. An older ASL-2000 checkpoint in this repository was trained on it. V3.1, Sprint 02 and V4 were not |

## What is left

**No untouched, signer-independent pool of isolated ASL signs remains** under current access. Every PopSign validation and test signer and every ASL Citizen signer has been used. V4's holdout is the last ASL test of its kind until new data arrives.

Reserved in `protection/reserve.json`:

| Pool | Size | For |
|---|---|---|
| Slovo, 69 people nobody has used | 1,825 clips | Cross-dataset and unsupported-sign tests |
| FSBoard, 19 validation and test people who are not in PopSign | 15,372 clips | Fingerspelling as negative movement. V4 tests on some of them already |
| 2M-Flores devtest, the rest | 916 videos | Continuous signing. Same signers as V4's sample |
| SWL-LSE, 64 of 338 recording sessions | 1,070 recordings | Unknown Spanish signs. Signers are not published, so a person may also be in the training part |
| MINDS-Libras | all, 12 people | Personalisation on signs the network has never seen |
| WLASL | all | V4's test |
| Sem-Lex | all, later only its test split | The next real ASL webcam test, once the owner has accepted its terms |

### Models already in the app

The ledger covers V3.1, Sprint 02, V4 and Adapt. The app also ships models for other languages, and their training data limits what can test them:

| Model | Trained on | Consequence |
|---|---|---|
| Russian, 1,000 signs | Slovo's published training half | 37 of the 69 reserved people are in that half, so the pool cannot test this model fairly |
| Spanish, 300 signs | SWL-LSE | SWL-LSE cannot test it. It is new to V3.1, V4 and Adapt |
| Indian, 263 signs | INCLUDE | Same for INCLUDE |
| ASL 100, 1000 and 2000 (older) | WLASL | Same for WLASL |

`protection/inventories.json` lists the six inventories: training, development, final test, cross-dataset, personalisation and negative movement. To open a reserved pool, add a use to `build_ledger.py` that names who opened it and why.
