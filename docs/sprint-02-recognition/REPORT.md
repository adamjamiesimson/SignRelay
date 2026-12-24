# Sprint 02: recognition intelligence

2026-12-22 · branch `sprint/recognition-intelligence` · base `345a94d` (`main`) · [protocol](PROTOCOL.md) ·
[freeze](FREEZE.json) · [pipeline](PIPELINE.md) · aggregate results in [`results/`](results)

## Summary

**The proposed default is a modest accuracy gain and a large robustness gain. It does not reach the accuracy or false-activation targets.** On sealed recordings:

* **Isolated signs:** PopSign test signers 52.3 → 53.3 % correct; webcam signers the project had never used 31.7 → 35.6 %. Precision is unchanged.
* **When the device stalls** for 300 ms now and then: 5.5 → 47.6 % and 4.8 → 29.9 %. Production loses almost every sign in that situation.
* **Speed and size:** about a third less inference time, and a 3.9 MB model download instead of 13.7 MB.
* **Cost:** on webcam signers, more unknown signs are accepted (26 → 32 of 400).
* **Continuous signing** is available as an option: 5.5 → 48.1 % of signs in joined clips. It also shows many more wrong words, so it stays off by default.
* Two models were fine-tuned on 7,120 new clips. They tied V3.1 on validation and do not ship.

| Target | Result (sealed data, proposed default) | Met? |
|---|---|---|
| ≥ 20 % fewer recognition errors | Undisturbed: signs not recognised 47.7 → 46.7 % (−2 % relative), webcam 68.3 → 64.4 % (−6 %). With stalls: −45 % and −26 % | **No**, except under stalls |
| ≥ 30 % fewer false activations | Wrong words plus unknown signs accepted: PopSign 109 → 106, webcam 63 → 73 | **No** |
| More coverage without losing precision | +1.0 and +3.9 points; precision 93.8 → 94.1 % and 91.2 → 91.3 % | Yes |
| Better on unfamiliar signers | 34 new webcam signers: +3.9 points [+2.2, +5.7] | Yes |
| Median inference < 80 ms, P95 < 160 ms | 9.4 / 14.7 ms per sign (one WASM thread, server CPU) | Yes on this machine |

"Errors" counts every performed sign that did not produce its word, including the ones the system declined to answer. From the end of a sign to its word takes
about 0.6 s, because the system first waits 0.5 s for the hands to leave view.

## How to read the numbers

* **Production** is `main`: V3.1 Strict, 523 signs. **F-iso** is the proposed default. **F-cont** is F-iso with the continuous
  decoder switched on.
* *Correct* is the share of performed signs for which the right word was suggested in time. *Wrong* counts wrong words shown.
  *Precision* is correct ÷ (correct + wrong). A sign without a suggestion counts against *correct*, not against precision.
* Stream results replay recorded hand and body landmarks through the **complete recognition worker** (TypeScript, real ONNX
  model, virtual clock). They include segmentation, queueing, expiry and duplicate handling, but not the landmark tracker.
  The browser reels include everything.
* Brackets are 95 % intervals from a paired bootstrap over signers.
* Landmark benchmarks marked *constructed* were built in this sprint by joining isolated clips. They are not natural signing.
* Hardware: shared 4-core x86 cloud machine, 15 GB, no GPU, headless Chromium. No real webcam, phone or low-end laptop was used.

## Result on the sealed holdout

Registered before any training, frozen in commit `f658a06`, opened once. PopSign test round 2: 10 signers, 2,852 known and 158 unknown-sign clips.
ASL Citizen: 34 webcam signers, 1,204 known and 400 unknown-sign clips. Slovo: 235 ordinary-motion clips. The PopSign test signers appeared in earlier
sealed rounds with other recordings, but were never used for training or selection.

| Condition | Cohort | Production: correct / wrong / precision | F-iso | F-cont |
|---|---|---|---|---|
| Isolated | PopSign | 52.3 % / 98 / 93.8 % | **53.3 %** / 95 / 94.1 % | 54.1 % / 130 / 92.2 % |
| Isolated | Webcam | 31.7 % / 37 / 91.2 % | **35.6 %** / 41 / 91.3 % | 36.1 % / 47 / 90.3 % |
| Isolated, stalls | PopSign | 5.5 % / 29 / 84.5 % | **47.6 %** / 92 / 93.7 % | 48.2 % / 122 / 91.8 % |
| Isolated, stalls | Webcam | 4.8 % / 7 / 89.2 % | **29.9 %** / 37 / 90.7 % | 30.1 % / 39 / 90.3 % |
| Continuous, *constructed* | PopSign | 5.5 % / 17 / 90.1 % | 5.3 % / 17 / 89.9 % | **48.1 %** / 152 / 89.9 % |
| Continuous, *constructed* | Webcam | 2.2 % / 3 / 89.7 % | 2.2 % / 4 / 86.7 % | **34.3 %** / 51 / 88.9 % |

| False activations | Production | F-iso | F-cont |
|---|---|---|---|
| Unknown isolated signs, PopSign (158) | 11 | 11 | 15 |
| Unknown isolated signs, webcam (400) | 26 | 32 | 38 |
| Unknown isolated signs with stalls, PopSign / webcam | 2 / 3 | 13 / 28 | 16 / 37 |
| Unknown signs without pauses, *constructed*, PopSign (158) | 2 | 2 | **24** |
| Unknown signs without pauses, *constructed*, webcam (396) | 1 | 2 | **41** |
| Ordinary motion (235 clips and 72 joined; 8.9 min) | 0 | 0 | 0 |

| Difference from production, points | Correct | Wrong | Unknown signs accepted |
|---|---|---|---|
| F-iso, PopSign | +1.05 [+0.50, +1.59] | −0.11 [−0.28, +0.06] | 0 |
| F-iso, webcam | +3.90 [+2.19, +5.69] | +0.33 [−0.41, +1.22] | +1.50 [0.00, +3.08] |
| F-iso with stalls, PopSign | +42.1 [+35.6, +49.6] | +2.2 [+1.0, +3.7] | +7.0 [+4.5, +9.4] |
| F-cont, continuous, PopSign | +42.6 [+34.3, +51.7] | +4.8 [+3.6, +6.3] | – |
| F-cont, continuous, webcam | +32.1 [+27.2, +36.4] | +4.0 [+2.7, +5.3] | – |

With the registered 1.0 s credit window the isolated results are the same. Continuous results are lower, because phrase words arrive late: F-cont 37.9 % correct
with 446 wrong on PopSign. F-cont also repeated a word 60 times on the isolated PopSign streams (production 2).

**Whole clips, no segmentation**

| Cohort | System | Top-1 / 3 / 5 | Macro F1 | ECE | Correct / wrong | Unknown accepted |
|---|---|---|---|---|---|---|
| PopSign | V3.1 production | 83.3 / 95.3 / 97.1 % | 0.824 | 0.030 | 54.1 / 2.0 % | 7.0 % |
| | proposed (INT8 + signing hand) | 83.3 / 95.4 / 97.0 % | 0.824 | 0.029 | 53.8 / 2.0 % | 7.0 % |
| | `ft7`, exploratory | 83.9 / 95.4 / 97.3 % | 0.829 | 0.024 | 51.3 / **0.7 %** | 6.3 % |
| Webcam | V3.1 production | 61.4 / 75.0 / 79.2 % | 0.607 | 0.125 | 33.8 / 3.1 % | 5.8 % |
| | proposed (INT8 + signing hand) | 62.4 / 75.8 / 79.5 % | 0.616 | 0.129 | 36.4 / 3.4 % | 8.0 % |
| | `ft7`, exploratory | 62.8 / 77.3 / 81.0 % | 0.625 | 0.128 | 33.9 / 2.7 % | 7.3 % |

On whole webcam clips the rise in accepted unknown signs is outside chance: +2.3 points [+0.3, +3.9]. INT8 costs 0.25 points of correct answers on PopSign clips
[−0.40, −0.11]; the pipeline fixes more than make up for it. V3.1 is overconfident on webcam signers (ECE 0.125 against 0.030).

### Adoption rule

| Clause | F-iso (off) | F-cont (on) |
|---|---|---|
| Correct words rise (F-iso: do not fall; rise under stalls) | yes | yes |
| False activations do not rise | **not cleanly**: PopSign fell, webcam unknown signs 26 → 32, and both rise under stalls, where production shows almost nothing | **no** |
| Webcam correct words do not fall | yes | yes |
| P95 < 160 ms; tests, builds, November reels pass | yes | yes |

## Development results

These recordings were used to choose the design, so they are optimistic. They come from PopSign validation: 8 signers, 2,339 known and 119
unknown-sign clips.

| Condition | Production: correct / wrong | F-iso | F-cont |
|---|---|---|---|
| Isolated signs | 51.0 % / 61 | 51.8 % / 60 | 52.0 % / 63 |
| … with a 300 ms stall every 1.7 s | 8.2 % / 10 | 45.8 % / 59 | not run on the final build |
| Continuous signing, *constructed* (2,290 signs) | 2.3 % / 7 | 2.2 % / 7 | 43.8 % / 63 |
| Unknown isolated signs accepted (119) | 11 | 12 | 12 |
| Unknown signs joined without pauses, *constructed* (216) | 2 | 2 | **39** |
| Slovo ordinary motion clips accepted (164) | 1 | 2 | 2 |
| Fingerspelling windows accepted (120) | 2 | 2 | 2 |

**Clip-level accuracy** (whole clip, no segmentation, float weights): top-1 81.4 %, top-3 93.8 %, top-5 96.1 %, macro F1 0.808, ECE 0.036.
V3.0: 77.6 / 91.9 / 94.4 %, 0.764, 0.028. Of 522 signs with validation clips, 242 are always right and 29 are right less than half of the
time. Hardest with at least four clips: CHAIR, GENTLE, GOTTO, WERE (0 of 4 each), LIPS (1 of 6). Most frequent confusions: LIPS→MOUTH,
AWAKE→WAKE, GENTLE→SOFT, WERE→WAS, BENCH→COUCH. Many are near-synonyms or share a handshape. Per-class precision and recall:
[`results/validation-clips.json`](results/validation-clips.json).

**Accuracy versus coverage** (validation clips, V3.1, ranked by confidence):

| Answered | 20 % | 40 % | 50 % | 60 % | 70 % | 80 % | 90 % | 100 % |
|---|---|---|---|---|---|---|---|---|
| Error among answered | 1.1 % | 1.3 % | 2.1 % | 3.1 % | 6.0 % | 9.5 % | 13.6 % | 18.6 % |

**Policies**: Strict answers 52.1 % correctly with 1.9 % wrong and accepts 13.3 % of unknown clips. Balanced: 64.1 %, 3.4 %, 28.0 %. Strict stays.

**Frame rate** (isolated, correct): 7.5 fps 45.3 → 45.6 %; 5 fps 34.8 → 35.1 %. F-cont on continuous signing: 43.7 % at 13.5 fps, 40.0 % at 7.5, 30.8 % at 5.

**Production in the real browser** (fake camera, full app, extraction paused; signs correct / wrong / unknown signs accepted):

| Reel | Production | F-iso | F-cont |
|---|---|---|---|
| shared (17 signs) | 10 / 0 / – | 12 / 0 / – | 9 / 0 / – |
| broad (12 + 4 unknown) | 3 / 1 / 0 | 3 / 2 / 0 | 3 / 2 / 0 |
| A (30 + 10 unknown) | 17 / 0 / 2 | 17 / 0 / 2 | not run |
| B (30 + 10 unknown) | 12 / 0 / 1 | 12 / 1 / 0 | not run |
| continuous, *constructed* (64) | 1 / 0 / – | 2 / 0 / – | 21 / 5 / – |
| Analysed frames per second | 14.5–14.8 | 14.3–14.8 | 14.3–14.7 |

The first four reels total 42 / 1 / 3 for production and 44 / 3 / 2 for F-iso. That difference is within run-to-run noise. F-cont lost three signs on
the shared reel. In the browser it found 33 % of continuous signs at 81 % precision, less than the 44 % at 94 % of the landmark replay.
No run crashed, and nothing entered the transcript without a tap.

## What was wrong, and what changed

1. **A short stall threw the sign away.** The worker discarded the movement when two frames were more than about 240 ms apart. A
   garbage-collection pause or a busy laptop does that. The model already interpolates over such gaps, so the limit is now 750 ms for V3.1.
   Limits of 240 / 500 / 750 ms gave 22 / 40 / 85 correct of 193 with 450 ms stalls.
2. **The model has only ever seen one-handed signing.** PopSign signers hold the phone in the other hand: about 1 % of hand-visible
   validation frames show two hands. No earlier report says so. With both hands visible, top-1 on webcam signers is 52 %, against 74 % with one.
   The worker now follows both hands by position and gives the model only the hand that moves most. On the webcam development
   signers that raised Strict correct from 33.1 to 35.5 % with wrong unchanged at 4.0 %. It is a mitigation, not a cure:
   signs that need both hands still lack training data.
3. **Slower inference and a larger download than needed.** The matrix multiplications are now INT8: 13.7 → 3.9 MB, and WASM latency p50 / p95
   14.7 / 19.6 → 9.4 / 14.7 ms. Top-1 is 81.4 % for both (6 clips gained, 6 lost).
4. **Signs without a pause between them are almost never recognised.** Production waits for the hands to leave view for 500 ms, so a phrase becomes
   one unusable clip. The new decoder scores overlapping windows and keeps the best non-overlapping ones. It works, but it also shows wrong
   words that production never shows. It is therefore **off by default** and opt-in.
5. **The page can lose words.** It holds one suggestion and replaces it with the next one. Continuous mode needs the page to queue suggestions
   (see [PIPELINE.md](PIPELINE.md)). Presentation components were outside this sprint.

Checked and found correct: landmark order, normalisation, mirroring, padding and masks, label map, Python–browser parity, stale results after a session
change. MediaPipe swaps the left/right label in 28 % of clips. The model tolerates this; correcting it lowered accuracy.

## Queue comparison

| Inference time | One waiting slot (production) | FIFO of 5 |
|---|---|---|
| 20–1,000 ms | 103 of 193 correct | 104 (the extra one comes from the stall fix) |
| 2,000 ms | 68 | 72 |

The queue is not an accuracy improvement at realistic speeds. It is kept because it protects very slow devices and costs nothing.

## Models trained, and why none ships

The new training data is 7,120 PopSign clips that V3.1 never used (58 signers). The V3.1 training clips were not available here, so all runs fine-tune V3.1.
Ablations: 3,012 clips, up to 8 epochs; accuracy on validation signers after the last epoch.

| Change to training | Full clip | Clip with neighbours | With a synthetic second hand | Confident on a cut between signs (lower is better) |
|---|---|---|---|---|
| V3.1, starting point | 80.6 % | 73.4 % | 57.4 % | 14.8 % |
| More data only | 79.1 | 72.6 | 57.0 | 16.1 |
| + neighbouring signs spliced on | 79.1 | 75.2 | 56.4 | 16.0 |
| + cuts between signs as "unknown" | 78.5 | 71.3 | 55.4 | 2.8 |
| + synthetic second hand | 78.3 | 72.3 | 61.6 | 14.0 |
| + extra shape features | 79.1 | 72.3 | 57.0 | 16.5 |
| all three augmentations + distillation from V3.1 | 80.0 | 75.1 | 60.5 | 7.3 |
| **final `ft7`: same, 7,120 clips, 10 epochs** (member 1) | 80.4 | 76.3 | 62.2 | 6.6 |

Each augmentation does what it was designed for, and distillation prevents forgetting. As a two-model ensemble inside the real pipeline the gain disappears:

| Validation | V3.1 | `ft7` | average of weights | V3.1 + `ft7` (4 members) |
|---|---|---|---|---|
| Top-1 | 81.4 % | 81.4 % | 81.1 % | 81.4 % |
| Correct / wrong at the same calibration rule | 47.1 / 1.2 % | 48.0 / 1.2 % | 48.7 / 1.1 % | 48.7 / 1.1 % |
| Continuous signs correct / wrong / unknown accepted | 1,005 / 65 / 38 | 1,003 / 74 / 30 | – | – |

On the sealed holdout, `ft7` made about a third as many wrong accepts on PopSign clips (0.7 against 2.0 %) for 2.8 points fewer correct ones, and its confidence ranks answers better.
The protocol excluded it from adoption, and choosing it now would mean selecting on the test set. It is kept in
[`engine-v3/models/ft7-exploratory`](../../engine-v3/models/ft7-exploratory) as the first candidate for the next round.

Shipping new weights for a tie would add risk without a benefit, so V3.1 stays.

Lower learning rate and frozen batch normalisation behaved like "more data only" and were stopped early.

## Other experiments that did not work

* **Learned accept score** (logistic regression and boosted trees on nine confidence features, held-out signers and signs): at the same unknown-sign rate
  it halves wrong words but answers 44 % instead of 52 %. No overall gain over the three thresholds.
* **Early words in a phrase**: showing a sign before the next one is found doubled wrong words (21 → 42 on webcam signers; BEDROOM→BED, SNOWMAN→SNOW).
* **Re-slotting hands by tracked identity**, and keeping the second same-label detection: both lowered top-1.
* **Dynamic-programming decoding**: no better than greedy. **Six window lengths** instead of three: +3 signs of 195 for twice the work.
  **One length**: 93 instead of 110.
* **INT8 convolutions**: no speed gain.

## Data

| Source | Use | Licence |
|---|---|---|
| PopSign ASL v2.1 (Georgia Tech, DPAN) | training, validation, holdout | CC BY 4.0 |
| FSBoard (Google) | fingerspelling as unknown examples and calibration | CC BY 4.0 |
| ASL Citizen (Microsoft Research) | evaluation only, aggregates only | research licence, no training |
| Slovo `no_event` clips | evaluation and thresholds only; no signs used, no weights | CC BY-SA variant |

WLASL, MS-ASL, Sem-Lex and How2Sign were not used: their terms do not permit it. No new openly licensed, two-handed webcam ASL dataset was found.
Audit of the local data: no recording is shared between training and validation and there are no duplicates; signers are disjoint; new training clips per sign range from 3 to 35 (median 13);
0.2 % of clips have no detected hand; the largest training signer contributes 2.9 %, the largest validation signer 20.7 %.
Synthetic changes were used for training only, never in the holdout.

## Limits

* No natural continuous ASL was available. Joined clips lack co-articulation, grammar and facial expression.
* Webcam signers remain much harder than PopSign signers. Left-handed signers, distance and lighting could not be measured separately because the data has no such labels.
* Unknown isolated signs are still accepted in about 7–8 % of cases, and 10–15 % when signed without pauses in continuous mode.
* Speed was measured on one server CPU. Phones and low-end laptops were not measured.
* The model covers 523 isolated signs. It does not translate ASL sentences.

## Recommended configuration

1. **Adopt F-iso** (the default of this branch): V3.1 Strict, INT8 weights, signing-hand selection, 750 ms gap limit, continuous decoding off. The one cost is
   six more unknown signs accepted per 400 on webcam signers, against 47 more correct words per 1,204. Because the false-activation clause is not cleanly met, this is a judgement for the owner, not an automatic pass.
2. **Keep F-cont off** until the page can queue suggestions and unknown signs inside phrases are rejected better. Enable it for tests with `aslContinuous: true`.
3. Keep suggestions manual. Precision of 91–94 % is not enough to speak without a tap.

**Rollback:** set `ASL_V31_MODEL_FILE = "model.onnx"` in `lib/asl-v31-assets.mjs` for the float weights, or revert the pull request. The original
V3.1 files are unchanged and still shipped.

## Next steps, by expected value

1. Record or license **two-handed webcam ASL** with consent. Nothing else in this report addresses the largest gap.
2. Let the page queue several suggestions, then test continuous mode with signers.
3. Test on real phones and low-end laptops.

## Reproduce

`D` is a data directory outside the repository.

```bash
python engine-v3/pipeline/plan_sprint02.py && python engine-v3/pipeline/extract.py $D/popsign/plan-H3-test-r2.json $D/lm --workers 5
```

```bash
python engine-v3/pipeline/build_cache.py $D/lm $D/cache val
```

```bash
python engine-v3/train/finetune.py --init $D/runs/v31-s0 --cache $D/cache --out $D/runs/ft7-s0 --epochs 10 --ema .995 --lr 4e-4 --splice .5 --straddle .25 --second .35 --distill .5 --teacher $D/runs/v31-s0 $D/runs/v31-bal
```

```bash
python engine-v3/train/quantize_int8.py public/models/asl-v31/model.onnx public/models/asl-v31/model-int8.onnx
```

```bash
python engine-v3/bench/make_streams.py --cache $D/cache --split val --kind isolated --out $D/val-isolated
```

```bash
ORT_NATIVE=$D/ortnode node engine-v3/bench/run-worker.mjs $D/val-isolated $D/new.json --continuous false
```

```bash
python engine-v3/bench/compare_streams.py $D/val-isolated.json production=$D/main.json new=$D/new.json
```

Production is run by the same script with `--root` pointing at a checkout of `345a94d` and `--both-hands`. `ORT_NATIVE` is a folder with `onnxruntime-node` 1.23.2.
