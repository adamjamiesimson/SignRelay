# Handoff to Adapt: V4 L embeddings

For the personalisation team. Published 24 December 2026, before Sprint 10's own training, so nobody has to wait for V4.1.
It answers [V4-HANDOFF.md](https://github.com/adamjamiesimson/SignRelay/blob/sprint/adapt-v4/docs/adapt/V4-HANDOFF.md) (PR 79).
No Adapt file was changed.

**In short**

- Use **`v4.0-l1`**. It is frozen, may ship with attribution, and is in `engine-v4/models/v4.0-l1/`. Never fit on `v4.0-r1`.
- Fit on your 18 development signers. Test on **test A and test C**. **Do not use test B.**
- One command writes V4 embeddings in your own cache format (step 1 below).
- First look, with your own `common.py`: V4 L finds the right taught sign more often at the same rate of false matches.

## First look: plain cosine to the class average

8 PopSign development signers, 3,466 recordings, 20 draws per person. Values are the share of taught signs found when 2 %, 5 % and 10 % of
untaught signs also match. Clips were read as **saved Adapt examples**.

| Taught signs, examples | V3.1: 2 / 5 / 10 % | V4 L: 2 / 5 / 10 % |
| --- | --- | --- |
| 10 signs, 1 example | 74 / 82 / 90 | **81 / 88 / 93** |
| 10 signs, 3 examples | 87 / 92 / 96 | **93 / 96 / 97** |
| 25 signs, 1 example | 59 / 70 / 79 | **69 / 79 / 85** |
| 25 signs, 3 examples | 69 / 83 / 91 | **81 / 92 / 94** |

The right sign comes first about equally often (93 to 99 % for both). **Read this as encouragement, not proof:** V4's epochs and thresholds were
chosen on these eight people, no interval was computed, and your matching space, calibration and decision are not included.

## Identity and format

| | |
| --- | --- |
| Embedding id | `asl-v4.0-l1:c035dbab16b5` (float model's SHA-256). The INT8 file uses the same id |
| Vector | 640 values: three networks, each normalised and divided by √3, joined. Length is already 1 up to INT8 rounding |
| Similarity | Cosine. `similarity()` in `engine-v4/web/runtime.mjs` throws if two ids differ |
| Compatible with | Nothing else. Not V3.1 (384 values), not R (different id), not V4.1 |
| Class prototypes | 523 × 640 in `meta.json` (`prototypes_b64`, float32, class order of `classes`) |
| Model file | `model.onnx`, INT8, 6.2 MB, SHA-256 `7027be80cedb1d6111b61a9fc85464d8a8216a44c1339c56019278c9d0fe437f` |
| Outputs | `logits` [1, 524] (523 words, then unknown), `embedding` [1, 640] |
| Temperature and limits | `policy.json`: 0.75; unknown < 0.03; top word ≥ 0.90; prototype ≥ 0.775; at least 3 frames with a hand |
| Speed | 16 ms median in Chromium (WASM, one thread, server CPU), 68 ms at 4× throttling. V3.1 INT8: 10 and 41 ms |

## Input (`clip4-2`)

1. 55 points per frame at 15 frames per second: 21 + 21 hand points, 13 pose points. The same points as a saved Adapt clip.
2. x and y are scaled by the longer image side. **z is passed as MediaPipe delivers it**, not corrected.
3. Pose points with visibility below 0.5 are missing (NaN).
4. `assignHands` gives each physical hand the slot of its body side. **This must run on saved clips too**, because they hold hands in the tracker's slots.
5. Cut to two frames around the visible hands. Longer clips are thinned to 48 frames. Missing points are 0 with `valid` = 0.

All of this is in `engine-v4/web/clip4.mjs`. `createV4(...).recognize(frames)` does steps 4 and 5, runs the model and returns
`{ accepted, decision, embedding, embeddingId }`, which matches your adapter sketch.

**Your question about thinned clips.** Compared with the live path, saved clips give a median cosine of 0.9999 (5th percentile 0.973,
1st percentile 0.76) and the same best guess in 97.6 % of 3,466 recordings. Only 1.4 % of them are longer than 48 frames, so long signs are
barely tested. The low tail is probably clips where V3's gathering dropped the second hand.

**Tracker frames for new recordings.** `gatherFrame4` keeps a second hand that got the first one's label. V3.1's answers with such frames
were not tested in Adapt.

## Steps

```bash
python engine-v4/bench/adapt_cache.py engine-v4/models/v4.0-l1 PLAN.json LM_DIR /path/to/v4l
```

```bash
export ADAPT_MODEL=/path/to/v4l ADAPT_CACHE=/path/to/v4l
```

Then your own steps: `space_file.py`, `trials.py`, `fit.py`, `limits42.py`, `fit42.py`. The folder holds `rows.json`, `emb.npy`, `logit.npy`,
`len.npy`, `pts.npy`, `meta.json` and `policy-strict.json`. It has no `tok.npy` (per-frame features); the three networks have no common one.

- **Calibration does not carry over.** Space, decision, advice limits and `general` limits must all be fitted again for this id.
- **Unknown score.** V4 L was trained to reject the same 10 PopSign signs as V3.1, plus fingerspelling. Keep those signs marked
  `"oov_group": "train_as_unknown"`. On signs that appear nowhere in training, V4 L still accepts a wrong word for 7 to 10 %
  (webcam test: 800 clips of 400 signs), as V3.1 does. Your criticism of the unknown score applies to it as well.
- **Moving saved signs:** recompute from the saved clip, as you already do. `reembed()` returns examples without a clip as `lost`.

## Which recordings may be used

Counted on V4's real training lists ([OVERLAP-AUDIT.md](OVERLAP-AUDIT.md), machine-readable in `engine-v4/ledger/`).

| Your cohort | V4 L trained on it? | Use |
| --- | --- | --- |
| dev4, 18 PopSign people | No. 8 of them chose V4's epochs and thresholds | Fitting |
| Test A, 8 webcam people | No recording, no person | **Test.** Already scored with V3.1, so call it a comparison and not a first look |
| Test C, 14 webcam people | No recording, no person. 3 people were V4 development, 7 were in V4's final test | **Test**, same remark. The other 4 are the cleanest |
| Test B, 8 PopSign people | **Yes: 1,699 recordings, all 8 people** | **Not for V4** |

Freeze the fit before scoring A and C, and compare V3.1 and V4 L on the same draws.

## Would V4.1 change this?

V4.1 will have a new id, and probably a new input version, because Sprint 10 tests a depth correction. Everything above except the numbers
stays the same. **A fit made for V4 L will not be valid for V4.1.** If V4.1 is worth using in Adapt, this file will say so at the end of the sprint.
