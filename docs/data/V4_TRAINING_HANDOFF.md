# Handoff to V4 training

What the data sprint has for you, in the order it matters.

## 1. Remove 2,052 clips from your PopSign training plan

They are in Adapt 4's registered test B. If V4 trains on them, Adapt 4 cannot be tested on top of V4. Track R has the same problem with 2,317 ASL Citizen clips.

```bash
cd data-engine
python -m signdata check pop-train.json --purpose train --dataset popsign-v2.1 --clean pop-train-clean.json
python -m signdata check aslc-train-named.json --purpose train --dataset asl-citizen --clean aslc-train-named-clean.json
python -m signdata check aslc-train-rest.json --purpose train --dataset asl-citizen --clean aslc-train-rest-clean.json
```

The plans are the ones `engine-v3/pipeline/plan_v4.py` writes. Changing a registered plan needs an amendment to your protocol. If you have already trained on them, record that V4 cannot be the base for Adapt 4's test B. Details: [EVALUATION_PROTECTION.md](EVALUATION_PROTECTION.md).

## 2. Data you can use now

Your dataset inventory says track L has no licence-clean source of real two-handed signing. SWL-LSE is one, with a limit: it is Spanish Sign Language. It can teach the network what two real hands on a webcam look like and what an unsupported sign looks like. It cannot teach ASL classes.

| Manifest in `data-engine/manifests/` | Rows for training | Track | What it adds | Use it as |
|---|---|---|---|---|
| `swl-lse-train.jsonl.gz` | 6,628 recordings of 300 signs, 4,101 with both hands | L (CC BY 4.0) | **Real two-handed signing on webcams and phones that may ship** | Unsupported-sign negatives, or pretraining. Labels are Spanish Sign Language and are not mapped to ASL |
| `slma-synthetic.jsonl.gz` | 4,959 views of about 2,500 motions, 3,541 of them two-handed | L (CC0) | Two-handed structure, 1,942 words outside the 523 classes | Pretraining, or an auxiliary task with low weight. Never for measuring accuracy |
| `slovo-train-candidates.jsonl.gz` | 1,140 clips, 69 people, 767 two-handed | SA | Real two-handed signing on people's own devices | Unsupported-sign negatives. Labels are Russian Sign Language and are not mapped to ASL |
| `fsboard-dmk-train.jsonl.gz` | 410 windows, 71 people | L (CC BY 4.0) | Fingerspelled everyday phrases, 17 of the set's people seen in no other set | Fingerspelling negatives |

- **Track L** may ship with attribution. **Track SA** may be trained on, but the owner has to decide whether its share-alike terms reach the weights. Keep SA data out of a model you intend to ship until then.
- `training_eligible` is the column to filter on. `split` says `training` or `negative`.
- Only the manifests are in Git. The landmarks are not: they were made in a temporary cloud container. Recreate them with the commands below.

```bash
export SIGNDATA_HOME=~/signdata
python -m signdata acquire swl-lse && python -m signdata swl                           # about 1 minute after a 3.5 GB download
python -m signdata acquire slma && python -m signdata mocap                          # about 1 minute after a 146 MB download
python -m signdata acquire slovo && python -m signdata plan slovo
python -m signdata extract $SIGNDATA_HOME/plans/slovo-train.json $SIGNDATA_HOME/lm/slovo      # about 20 minutes on 4 cores
python -m signdata acquire fsboard-dmk-v3 && python -m signdata plan fsboard
python -m signdata extract $SIGNDATA_HOME/plans/fsboard-train.json $SIGNDATA_HOME/lm/fsboard  # about 20 minutes, limited by the download
```

Your `engine-v4/train/build.py` (commit acb64b9) reads three of these folders without changes:

```bash
python engine-v4/train/build.py $SIGNDATA_HOME/lm/swl,$SIGNDATA_HOME/lm/slovo,$SIGNDATA_HOME/lm/fsboard OUT swl_train slovo_train fsb_dmk_train
```

This was run: it kept 6,921, 1,141 and 413 clips, and found both hands in 4,099 SWL-LSE clips. Three things to know:

- It does not read the manifests, so it keeps clips the manifests exclude. Drop every key whose `training_eligible` is false.
- Read the motion capture through its manifest. Its camera views share one source file, and `build.py` would drop them as duplicates.
- 9 of the 71 FSBoard people were in earlier development or finished test sets. `check` prints a warning for them. They are free to train on.

## 3. More PopSign

35,391 further recordings by the 58 training signers are free of every conflict. They were not downloaded, because they come to about 180 GB.

```bash
python engine-v3/pipeline/list_popsign.py popsign-index.json        # from the repository root; lists files, downloads no video
python -m signdata plan popsign --index popsign-index.json          # from data-engine/
```

They add repeats by the same people, not new people, and PopSign shows one hand. Do not expect them to fix two-handed signs or webcams.

## 4. Vocabulary

`data-engine/reports/vocabulary-coverage.csv` has one line per class.

| | Classes |
|---|---|
| At least 200 PopSign training clips from 30 people | 459 of 523 |
| Below that | 64. POLICE (126 clips, 10 people), SLEEPY and NAP are thinnest |
| Below that, and no other source has the name | 15: EVERY, EYE, FEET, FLIPFLOP, GARBAGE, GLASSWINDOW, JEANS, MITTEN, NAP, NUTS, PAJAMAS, POLICE, PUPPY, SLEEPY, SNACK |
| ASL Citizen has one sign with the name | 301 |
| ASL Citizen has several variants with the name | 86 |
| The motion capture has the name | 77, of which 44 are always two-handed |
| Need a fluent signer before labels are joined | 415 |

- Matching is by English word only, so a match is a *candidate*, not a verified pair. DAD and MOM show no other source because other sets call them FATHER and MOTHER.
- PopSign's folder and file labels agree for all 314,112 recordings.
- **Beyond 1,000 classes:** counting distinct words, PopSign, ASL Citizen and the motion capture reach about 4,100. Of the words outside today's classes, 1,912 are in ASL Citizen (research only) and 1,942 in the motion capture (one hearing signer), 253 in both. Only ASL Citizen or Sem-Lex can supply enough different people for these words, and both need the owner to accept terms.

## 5. Depth depends on the camera's shape

MediaPipe's z is about twice as large on a portrait phone as on a landscape webcam, relative to the hand. `engine-v4/train/clip4.py` scales x and y by the image shape but not z. Its own output shows a z range per palm length of 0.45 on SWL-LSE (square) against 0.94 on Slovo and 0.87 on FSBoard (mostly portrait). PopSign is portrait too, so the network would learn a depth that webcams do not produce.

Before you train, add `p[..., 2] *= w / L` in `gather()` and the same in `engine-v4/web/clip4.mjs`. This has not been tested for accuracy. See [PREPROCESSING.md](PREPROCESSING.md).

## 6. Limits you should state in your results

- H4-pop and H4-fs share five people. Resample those people jointly when you compute confidence intervals.
- H4-wlasl is new to V3.1, Sprint 02 and V4. It is not new to the project: the older ASL-2000 checkpoint was trained on WLASL.
- No large, licence-clean set of real two-handed ASL on webcams was found. This is still V4's main gap.
