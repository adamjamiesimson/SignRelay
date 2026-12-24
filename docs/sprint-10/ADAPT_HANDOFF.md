# Handoff to Adapt: V4 L embeddings

For the personalisation team. Published 24 December 2026, before Sprint 10's own training. **The last section, on V4.1, was added at the end of the sprint.**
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

## V4.1: worth trying in Adapt? Yes

Added after V4.1's final test. `v4.1-l1` is **not** recommended for general recognition ([report](REPORT.md)), but its embedding is the best one so far for taught signs.
Development test on the same 8 people as above, in SignRelay's own simple matching (`engine-v4/bench/fewshot.py`):

| Taught signs found at 5 % false matches | 1 example | 3 examples | 5 examples |
| --- | --- | --- | --- |
| V3.1 | 65.1 % | 79.2 % | 82.3 % |
| V4 L | 73.4 % | 88.9 % | 90.5 % |
| **V4.1 L** | **77.2 %** | **90.0 %** | **91.4 %** |
| V4.1 against V4 L | +3.8 (0.5 to 6.9) | +1.1 (−0.9 to 2.4) | +0.9 (−0.7 to 2.4) |

If you have already fitted on V4 L, the step to V4.1 matters mainly for signs taught with one example. If you have not started, start with V4.1.

| What changes | V4 L | V4.1 L |
| --- | --- | --- |
| Embedding id | `asl-v4.0-l1:c035dbab16b5` | `asl-v4.1-l1:84a3741678b7` |
| Vector | 640 values | **896 values** (four networks) |
| Input | `clip4-2` | **`clip4-3`: the same frames, plus `aspect`** = image width / longer side: 1 for landscape, 0.75 for a 3:4 and 0.5625 for a 9:16 portrait phone |
| Files | `engine-v4/models/v4.0-l1/` | `engine-v4/models/v4.1-l1/`, 8.5 MB, 21 ms |

- **Saved clips stay valid as they are, but save the camera's `aspect` next to each one.** `recognize(frames, { aspect })` throws without it, and `reembed()` returns such
  examples as `lost`. It never guesses. If your saved clips lack it, ask the person to teach the sign again, or stay on V4 L.
- **Nothing fitted for V4 L is valid for V4.1.** Fit space, decision and limits again. Step 1 above works with `engine-v4/models/v4.1-l1`
  too, and writes each recording's `aspect` into `rows.json`.
- **Tests A and C** stay free of training recordings and people for V4.1 L. But some of their people helped compare V4.1's designs: 1 of 8 in test A (149 recordings) and 2 of 14 in test C
  (266), besides 3 V4 development people. Report them with and without those people. Test B remains unusable: all 8 people are in training.
- V4.1 accepts **more** unknown webcam signs than V4 L (7.7 against 6.0 %). Do not use its unknown score as a safety net.
