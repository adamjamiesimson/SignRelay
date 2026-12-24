# Sprint 05 (V4): evaluation protocol

Committed 2026-12-23, before any V4 model was trained and before any holdout-4 clip was extracted or scored.
Base: `72eb6ea` (the finished Sprint 2 branch, PR 75).

## Two licence tracks

| Track | Training data | Where its weights may go |
| --- | --- | --- |
| **L** (licence-clean) | PopSign v2.1 and FSBoard (CC BY 4.0) | public repository; may be shipped with attribution |
| **R** (research) | Track L plus the ASL Citizen *train* split (Microsoft Research licence: non-commercial research, no redistribution) | **not published and not shippable** until the owner has Microsoft's permission |

Anything distilled from, initialised from or selected by a track R model is also track R.

## Cohorts

File lists are fixed by `engine-v3/pipeline/plan_v4.py`. Counts and hashes: [`holdout-4.json`](../../engine-v3/vocabulary/holdout-4.json).

| Cohort | Clips | Role |
| --- | --- | --- |
| PopSign `train` signers | rounds 0 and 1 | training, both tracks |
| ASL Citizen `train` split, 35 signers | up to 31,783 | training, track R only |
| PopSign `val` round 0 (8 signers) | 2,458 | development |
| ASL Citizen `val` split (5 signers) | 1,137 known, 448 unknown | development: selection and thresholds for both tracks |
| 2M-Flores-ASL `dev` | 60 videos | development, real continuous signing |
| **H4-aslc**: ASL Citizen `test` split, 11 signers | 3,284 known (300 signs), 800 unknown (400 signs) | final test: unfamiliar webcam signers |
| **H4-pop**: PopSign `test`, recordings nobody has used | 2,826, 10 signers | final test: isolated PopSign |
| **H4-wlasl**: WLASL | 2,540 known, 400 unknown, 70 signers | final test: a data source new to the project |
| **H4-flores**: 2M-Flores-ASL `devtest` | 100 videos | final test: real continuous signing |
| **H4-fs**: FSBoard `test` signers | 240 windows | final test: fingerspelling |

Limits, known in advance:

* The 11 H4-aslc signers were scored once in October for V3.0 (1,204 known clips, file list not kept), so some clips
  may repeat. No model was ever trained or tuned on these signers. The clips are independent of V4, but not new to the project.
* The ten PopSign test signers are the same as in earlier holdouts. The recordings are new; the Adapt cohorts are excluded.
* WLASL is matched by English word. A clip that shows another ASL variant of the word counts as an error for every system.
* V4 development uses ASL Citizen *validation* signers for selection. Sprint 2 used them for diagnosis only.
* Slovo `ne_test` was opened in Sprint 2. Results on it are reported as a regression check, not as independent evidence.

**Unknown signs.** 550 ASL Citizen signs are removed from training altogether: 150 calibrate thresholds and 400 are only seen
in the final test. ASL Citizen signs named like the 20 PopSign calibration and test unknowns are removed too.

**Two-handed signs.** A sign counts as two-handed when, for most ASL Citizen *training* signers, both hands are visible in at
least half of the frames that show a hand. The list is computed from the training split before the holdout is opened.

## Systems

* **V3.1**: production (`main`), and **S2**: the finished Sprint 2 engine (INT8, signing-hand selection, continuous decoder off).
* V4 candidates, compared on development data. At most one per track is frozen and opened on holdout-4.

## Measures

* Clips: top-1, top-5, macro recall, results per sign, per signer and by handedness, calibration.
* Operating point: correct, wrong and withheld suggestions per known sign; unknown signs accepted.
* Streams through the real recognition worker: the same, plus stalls, low frame rate and false activations per minute.
* Real continuous signing: suggested words that appear in the video's own gloss, words that do not, per minute.
* Intervals resample signers.

## Choosing the operating point

One threshold set per model, fitted on development data only: maximise correct minus wrong suggestions, subject to the rate of
accepted unknown signs being no higher than S2's on the same development clips, for PopSign and ASL Citizen separately.

## Recommendation rule

A V4 model is recommended over S2 only if, on holdout-4:

1. correct suggestions rise on H4-aslc, with a 95 % interval of the paired difference above zero;
2. correct suggestions on H4-pop do not fall by more than 1 point (lower interval bound above −1);
3. false activations (wrong words + accepted unknown signs + fingerspelling + motion) do not rise in total. Any part that
   rises is reported;
4. the browser model is below 15 MB and its median inference is below 80 ms on the test machine.

The sprint's targets are reported as met or missed: ≥ 60 % correct suggestions on unfamiliar webcam signers, ≥ 70 % on isolated
PopSign, ≥ 30 % fewer false activations, ≥ 20 % fewer two-handed errors. Holdout-4 is opened once. Nothing is tuned afterwards.

## Amendment 1 (2026-12-23, before any holdout-4 clip was scored)

Landmarks of the holdout were being extracted, unscored, when this was written.

* **Stress versions** of 330 known H4-aslc clips (30 per signer, `engine-v4/bench/robust_plan.py`): the signer at half size, and a
  dim, noisy camera. Applied to the pixels before tracking. File-list hashes: far and dark share `5fdc0770ab4268d8`.
* **Stream conditions** on 1,100 H4-aslc clips: a 0.7 s camera stall every 5 s, at most 8 analysed frames per second, and both
  hands lost for 250 ms in every sign. These show robustness. They do not enter the recommendation rule.
* `engine-v4/bench/final.sh` runs the whole test. It refuses to start unless the models' hashes and the code are committed.
* Motion in rule 3 is measured on Slovo `ne_test`, which earlier sprints opened. It counts in the total and is labelled as already seen.
* The first pilots were trained with a fault in the input step (`engine-v4/bench/slots.md`). It was found and fixed on development and
  training clips.

## Amendment 2 (2026-12-23, before any holdout-4 clip was scored)

**How thresholds were fitted.** The clip-level fit described above met its limits on separate clips but not in the live worker. On
PopSign development streams both candidates then showed more false words than S2 (1.35 and 1.15 per minute against 0.96). A second
clip-level fit that also capped false words on cut-off signs (`partials.py`, `policy4.py`) was too strict. The thresholds are
therefore chosen in the real worker on development streams (`live_policy.sh`):

* most correct minus wrong suggestions,
* no more wrong words than S2 **and** no more accepted unknown signs than S2, on each development set separately.

Track R uses PopSign `val` and ASL Citizen `val`. Track L uses PopSign `val` only, so that no ASL Citizen clip sets its thresholds.
About 30 (R) and 55 (L) settings were tried, so the development numbers are optimistic. Temperature stays as fitted on clips.

| Model | Temperature | max unknown | min top-1 | min prototype similarity |
| --- | --- | --- | --- | --- |
| R `v4.0-r1` | 0.70 | 0.05 | 0.93 | 0.725 |
| L `v4.0-l1` | 0.75 | 0.03 | 0.90 | 0.775 |

The recommendation rule, the targets and the cohorts are unchanged.

## Amendment 3 (2026-12-23, before any holdout-4 clip was scored)

* 11 of the 60 development videos of 2M-Flores were processed; the rest were dropped to save time. No decision uses them.
* On those 11 videos (3.1 minutes) every system, V4 included, suggested nothing: signers do not pause, so no sign ever closes.
  Sprint 2's continuous decoder, tested so far only on *constructed* streams, is therefore added on H4-flores as a report-only
  system (`S2cont`).
