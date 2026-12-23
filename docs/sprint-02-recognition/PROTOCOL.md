# Sprint 02 recognition intelligence: evaluation protocol

Written and committed 2026-12-22 **before** any candidate was trained or scored. Base: `345a94d` (`main`).

## Cohorts

| Cohort | Role | Status |
| --- | --- | --- |
| PopSign v2.1 `val`, round 0 (8 signers) | development, model selection, threshold fitting | already used for V3.x selection |
| PopSign `val`+`train` clips of the ten *calibration-only* signs | unknown-sign calibration | never trained as any label |
| Slovo `no_event`, `ne_cal` users | ordinary-motion calibration (thresholds only, never weights) | new |
| November reels `shared/broad/A/B` | regression only | exposed |
| **Holdout-3** ([registration](../../engine-v3/vocabulary/holdout-3.json)): PopSign test round 2; ASL Citizen train-split signers; Slovo `ne_test` users | final evaluation, opened once | sealed |

PopSign splits are signer-disjoint. PopSign sealed rounds 0 and 1 and the ASL Citizen test/val cohorts are not
reopened. ASL Citizen is evaluation-only under its licence and influences no decision.

## Systems compared

* **B0**, production: V3.1 model, Strict policy, rest-aware segmenter, one pending slot.
* **B0+FIFO**: the same with the December bounded queue.
* Engine 1 (starter rules) and V3.0, where their inputs can be reproduced.
* Candidates, changing one factor at a time on development data, then one frozen combination.

## Metrics

* *Isolated clips*: top-1/3/5, macro F1, per-class precision/recall, ECE, risk–coverage curve, and at the operating
  point: correct accepts, wrong accepts, abstentions. Clips with no detected hand count as errors.
* *Streams*: the real TypeScript segmenter, preprocessing, ONNX model and policy run over landmark streams in
  Node. Three stream types: **isolated** (hands leave view between signs), **continuous** (consecutive signs of one
  signer with the hand-free time removed; a *constructed* concatenation, not natural signing) and **ordinary motion**
  (Slovo `no_event`). An accept belongs to a sign when it is emitted between that sign's start and 1.0 s after its end
  or after the next sign's start plus 0.5 s, whichever is later.
* *False activations*: accepts on out-of-vocabulary signs (rate) and on ordinary motion (per minute).
* *Runtime*: classifier latency p50/p95, sign-end to emission delay, model size, memory; hardware is stated.

## Adoption rule

The frozen candidate is recommended only if, on holdout-3 against B0:

1. correct accepts on PopSign test round 2 rise, with a signer-clustered 95 % bootstrap interval of the paired
   difference above zero;
2. wrong accepts + unknown-sign false accepts + ordinary-motion activations do not rise; any component that rises
   is reported as a regression;
3. ASL Citizen correct accepts do not fall;
4. classifier p95 stays below 160 ms and the app's tests, builds and November regression reels pass.

Targets: ≥ 20 % relative reduction in recognition errors; ≥ 30 % relative reduction in false activations. They are
reported as met or not met whatever the result. Coverage is always reported next to precision.

## Amendment 1 (2026-12-22, before any training and before holdout-3 was extracted or opened)

Inspecting PopSign video while auditing hand handling showed that **PopSign signers sign one-handed** (the other hand
holds the phone): about 1 % of hand-visible validation frames contain two hands, including signs that are
normally two-handed. No earlier report states this. It predicts failures when webcam users sign with both hands.

To test that hypothesis, a sample of the ASL Citizen **validation-split** signers, already exposed by V3.1's
holdout-2, is used as a *diagnostic* cohort (`aslc_dev`). It is never used for training or threshold fitting. It may decide
whether the pre-specified handling of a second hand is kept. The holdout-3 ASL Citizen signers stay sealed.

Pre-specified handling: (1) follow each physical hand by position instead of trusting per-frame handedness labels;
(2) at inference give the one-handed model the hand that moves most, masking the other; (3) in training, add a
synthetic second hand (mirrored copy, or a still base hand) with the label unchanged, since the dominant hand is.

## Amendment 2 (2026-12-22, before holdout-3 was opened)

Development results led to two additions. They change nothing above.

1. *Late words.* A continuous decoder that waits for a second sign before showing the first one is necessarily later than
   "sign end + 1.0 s". The continuous and isolated benchmarks therefore report a second credit window of 2.5 s (the
   worker's own expiry limit) next to the registered 1.0 s, for every system including production.
2. *Stalls.* A stream variant that loses 300 ms of frames every 1.7 s, or 450 ms every 2.3 s, measures robustness to
   device pauses. The periods were chosen before any result on them was seen.

## Amendment 3 (2026-12-22, before holdout-3 was opened; written with development results known)

1. *No newly trained model is a candidate.* The best fine-tuned pair (`ft7`) ties V3.1 on the validation signers. It is scored
   once on holdout-3 isolated clips as an exploratory result and cannot be adopted from it.
2. *Two configurations are frozen and judged separately.* Both use V3.1's weights in INT8, signing-hand selection and the
   750 ms tracking-gap limit. **F-iso** has the continuous decoder off. **F-cont** has it on.
3. *F-cont* is judged by the adoption rule above, unchanged. "Correct accepts" and clause 2 are read on the isolated and the
   continuous streams separately. On development data F-cont already raises the absolute number of wrong words in continuous
   signing (production outputs almost nothing there), so clause 2 is expected to fail. If any clause fails, the decoder ships
   switched off (`ASL_CONTINUOUS_DEFAULT = false`) and pages may opt in.
4. *F-iso* makes no claim of higher accuracy on undisturbed isolated signs, because its weights are the same. Its claims are
   robustness to device stalls, speed and download size. It is recommended if correct accepts on isolated streams are not lower
   (95 % interval of the paired difference above −1 point), correct accepts on stalled streams (300 ms every 1.7 s) rise with
   an interval above zero, and clauses 2–4 hold. A rise in false accepts that its interval cannot separate from zero is
   reported, not hidden.
5. Streams credit words up to 2.5 s after a sign (Amendment 2); the 1.0 s figures are reported next to them.
