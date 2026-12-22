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
