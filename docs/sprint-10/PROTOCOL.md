# Sprint 10 (V4.1): evaluation protocol

Committed 24 December 2026, before any V4.1 model was trained and before any new test clip was scored.
Base: `b91bd8a` ([PR 80](https://github.com/adamjamiesimson/SignRelay/pull/80)). Its results and files stay as they are.

## What changes against the V4 protocol

1. **Holdout-4 is spent.** It was opened on 23 December 2026. Results on it are shown for comparison with V4, labelled *repeat*, and decide nothing.
2. **The training lists are the real ones** ([OVERLAP-AUDIT.md](OVERLAP-AUDIT.md), ledger version 2), not the plans.
3. **Track L gets a webcam test of its own.** The 35 people in ASL Citizen's training split trained track R only. No track L network has used
   them for training, epochs, thresholds or design. For track L they are unseen people. **For track R they are training data**, so R is never scored on them.
4. **Track L is the subject of this sprint.** R stays at `v4.0-r1`. Track R runs, if any, are labelled research.

## What may enter track L

PopSign v2.1, FSBoard, SWL-LSE (all CC BY 4.0) and Studio Galt motion capture (CC0). Nothing else: no ASL Citizen or WLASL clip, label, teacher,
starting weight, embedding, epoch choice or threshold. Slovo and 2M-Flores (share-alike) stay out until the owner decides.
Knowledge about signs, such as which are usually made with two hands, comes from general knowledge of ASL and from the motion capture, not from restricted recordings.

**One limit, as in V4:** design choices are compared on development results that include ASL Citizen people. This is measured and disclosed, not hidden.
Where a result on permitted data points the same way, that is reported too. Epochs and thresholds of a track L candidate use permitted data only.

Spanish signs are never labelled as ASL. They train a separate output that is thrown away before export. They are not used as "unknown ASL signs".

## Cohorts

Counts and hashes: `engine-v4/ledger/cohorts-v41.json`, built by `plan_v41.py`. Files are picked by hash. No model output was read.

| Cohort | Clips | People | Role |
| --- | --- | --- | --- |
| PopSign `val` | 2,458 + 132 unknown | 8 | Development; the only set that picks epochs and thresholds of L |
| `aslc_dev4` (ASL Citizen `val`) | 1,137 + 448 unknown | 5 | Development, design only |
| **`aslc_dev5`** | 1,773 + 600 unknown | 12 | Development, design only. New for L |
| **`aslc_h5`** | 1,370 + 1,000 unknown | 22 | **Final test for L: people no L model or decision has met**, recordings no evaluation has scored |
| **`pop_h5`** | 1,566 + 113 unknown | 10 | Final test: new recordings, **but the same ten people as in every earlier test** |
| WLASL, holdout-4 | 2,540 + 392 | 70 | Repeat |
| Slovo `ne_test`, FSBoard `fs_h4` | 7 min, 240 | | Repeat: movement that is not a sign |

**How independent is `aslc_h5`?** V3.1 and Sprint 2 were scored once on other recordings of these people, and Adapt on 8 of the 35. No track L
network, threshold or design choice used them. V4's *track R* learned from them and its design carried over to L. Unknown signs are chosen by name:
no variant of a vocabulary word.

A nested signer-level cross-validation is not needed for L, because `aslc_h5` is a true signer holdout for it.

## Measures and systems

Compared: production V3.1 (`main`), S2, V4 L `v4.0-l1`, the V4.1 L candidate. R `v4.0-r1` only where allowed.

- In the live worker: right and wrong suggestions, silence, unknown signs accepted, false activations per minute.
- On clips: top 1, top 5, macro F1, calibration, per sign, per person, one- and two-handed.
- **Accuracy at equal terms:** right suggestions at the same share of accepted unknown signs, and at the same coverage.
- Size, browser speed, end-to-end delay.
- 95 % intervals resample people. PopSign and fingerspelling people overlap and are resampled together.

## Choosing and freezing

One candidate is frozen in `FREEZE.json` (model, metadata, policy and code) before `aslc_h5` or `pop_h5` is opened. They are opened once.
Thresholds are fitted in the live worker on PopSign `val`: most right minus wrong suggestions, with no more wrong words and no more accepted
unknown signs than V4 L.

## Recommendation rule

V4.1 L is recommended over V4 L and S2 only if, on the final test:

1. right suggestions rise on `aslc_h5` against **S2**, with the lower interval bound above zero;
2. right suggestions on `pop_h5` do not fall by more than 1 point (lower bound above −1);
3. total false activations do not rise against S2, and accepted ordinary movement does not rise;
4. the model is below 10 MB and its median browser inference below 30 ms.

**Targets,** reported as met or missed: webcam ≥ 45 %, WLASL ≥ 35 %, PopSign ≥ 55 % right suggestions; ≥ 25 % fewer two-handed errors and
≥ 25 % fewer false activations, both against V4 L.

## Amendments

**1. 24 December 2026, 13:56 UTC, before the runs it describes. No final test clip has been scored.** After the first ablations
([EXPERIMENTS.md](EXPERIMENTS.md)):

- 13,008 more PopSign training clips are added (`engine-v4/ledger/plan_more.py`, list hash in `train-more-v41.json`). People of PopSign's training split only, and no
  recording that any evaluation, Adapt's included, has used. Reason: doubling the phone clips gave the largest gain in right suggestions at equal false activations.
- The candidate is an ensemble of up to four track L networks, one of which may be the unchanged V3.1 member of V4 L. Members are chosen on development results.
- The input contract `clip4-3` passes the camera's shape to the model, which gives every member the depth unit it was trained on.

Cohorts, measures, threshold rule, recommendation rule and targets are unchanged.
Threshold fitting uses the live worker's own cuts of the PopSign `val` streams and scores them outside the worker (`fit41.py`). The cuts do not depend on the model, and a
check gave the same count of right suggestions within 1 of 2,339. The final test runs the real worker.
