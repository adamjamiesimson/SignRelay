# Training experiments for the distributable track

All numbers here are **development results** and optimistic. One network per row: temporal convolutions, 2.1 M parameters, 12 epochs, seed 0, no V3.1 teacher,
unless stated. Scored on the live worker's own cuts. Differences in points, 95 % intervals over people. Raw: `results/ablations*.json`.
One seed per arm: treat differences under about 1.5 points as noise, as V4 measured.

"At 5 %" means right suggestions when false activations are worth 5 % of the known signs, so accepting more words cannot raise it.

## What helped

| Change | Measure | Phone (8 people) | Webcam A (5) | Webcam B (12) |
| --- | --- | --- | --- | --- |
| **Depth in the unit of x and y** | best guess | −0.1 (−1.1 to 0.8) | +0.5 (−1.3 to 2.2) | **+1.8 (0.7 to 3.0)** |
| **Second hand that fits the word** | best guess | −0.5 (−1.5 to 0.4) | **+3.5 (2.0 to 5.3)** | **+1.4 (0.4 to 2.7)** |
| | at 5 % | −2.0 (−3.5 to −0.1) | **+3.0 (0.9 to 5.5)** | +0.5 (−0.7 to 1.4) |
| **Spanish signing as a side task** | best guess | +0.5 (−0.8 to 2.4) | −0.7 (−3.3 to 0.6) | **+3.3 (1.9 to 4.4)** |
| | two-handed words | 0.0 (−1.4 to 1.6) | +2.3 (−0.8 to 4.0) | **+4.8 (2.4 to 6.8)** |
| | at 5 % | **+1.9 (0.4 to 2.9)** | +1.9 (−0.9 to 3.9) | **+3.1 (1.3 to 5.0)** |
| *These three together* | best guess | −0.1 (−1.4 to 1.6) | **+3.3 (0.0 to 5.1)** | **+6.5 (4.2 to 8.8)** |
| | two-handed words | −0.9 (−3.0 to 1.6) | **+5.5 (1.1 to 8.0)** | **+8.9 (6.5 to 12.3)** |
| | at 5 % | −0.7 (−1.7 to 0.5) | **+9.1 (6.6 to 11.6)** | **+3.9 (1.5 to 6.5)** |
| **Training twice as long** (24 epochs) | best guess | **+5.6 (4.2 to 7.1)** | **+5.1 (2.9 to 9.2)** | **+4.7 (2.3 to 7.3)** |
| | at 5 % | **+7.5 (6.3 to 8.5)** | +0.5 (−1.2 to 1.9) | **+4.6 (3.0 to 6.0)** |
| Twice the phone clips, same number of steps | best guess | +1.2 (−0.6 to 3.0) | +1.2 (−1.7 to 4.3) | +0.8 (−0.8 to 2.0) |
| | at 5 % | **+3.5 (2.4 to 5.1)** | **+5.1 (3.7 to 6.6)** | +1.4 (0.1 to 3.5) |

**The second hand.** PopSign signers hold the phone, so V4 L saw almost no second hands and ignored them. Each of the 523 words was marked from general
knowledge of ASL as one-handed (147), both hands move (156), made on a still base hand (84) or unsure (136), in `hands523.py`. Words of the second group get a mirrored
partner hand, words of the third a base hand whose shape and place come from real two-handed Spanish signing or motion capture. The marks have not been checked by a Deaf signer.

**Spanish signing** trains a separate output with 300 Spanish sign numbers, which is deleted before export. No Spanish sign is called ASL or "unknown ASL".

## What did not help

| Change | Phone, best guess | Webcam A | Webcam B | Verdict |
| --- | --- | --- | --- | --- |
| No depth | −2.0 (−3.0 to −0.7) | 0.0 | +0.8 | Depth stays |
| Second hand more often (90 %) | −1.9 (−2.8 to −0.5) | −2.1 (−3.3 to −1.2) | +0.6 | Not used |
| Motion capture words and outside signs as UNKNOWN | −0.4 | 0.0 | −0.5 | Mixed: at 5 % it is +1.4 on phones, −7.0 on webcam A, −0.7 on webcam B. One signer only |
| Virtual camera | +0.5 | −1.9 | −0.3 | Not used |
| No label smoothing (meant to help rejection) | −1.3 | −0.9 | −1.0 | Not used |

## Learning movement without labels

`pre41.py` pretrains the encoder on 26,885 clips from all four permitted sources without reading a label. Then it is trained like the row "three together".

| Encoder start | Extra computing | Phone, best guess | Webcam A | Webcam B |
| --- | --- | --- | --- | --- |
| All tasks: rebuild a hidden hand, forecast, order in time, two views of one clip, how the hands work together | 45 min | **+2.5 (1.3 to 3.4)** | **+2.6 (1.3 to 4.6)** | +1.8 (−0.4 to 4.0) |
| Rebuild and forecast only | 20 min | −0.3 (−1.4 to 0.5) | +0.5 (−5.5 to 4.2) | **−2.3 (−3.9 to −0.5)** |
| **Control: no pretraining, 24 epochs instead of 12** | **about 20 min** | **+5.6** | **+5.1** | **+4.7** |

**Pretraining looks useful until it is compared with the same computing time spent on ordinary training.** The control beats it by 3.2 (2.4 to 4.3), 2.6 (1.5 to 5.2) and
2.9 (2.1 to 3.9) points. With 27,000 clips, most of them labelled, it is not the lever. It could be with far more unlabelled signing.
"Two views" includes a changed camera, a changed speed and lost tracking, so camera invariance was part of it. Signer invariance was not trained: the Spanish data has session
numbers, not checked identities.

## The final networks

Development results on the live worker's cuts: best guess right, and right at 5 % false activations. f = first round, g = with 12,907 more phone clips (amendment 1).

| Network | Epochs | Phone | Webcam A | Webcam B |
| --- | --- | --- | --- | --- |
| V4 L, three networks | | 80.5; 57.5 | 61.4; 33.5 | 61.4; 34.4 |
| `f-tcn` | 44 | 76.6; 50.3 | 64.9; 33.0 | 64.6; 34.2 |
| **`g-tcn`** | 30 | **80.5; 53.2** | **68.1; 36.7** | **66.7; 36.9** |
| `f-v31`, V3.1 fine-tuned | 20 | 76.9; 50.4 | 61.2; 32.3 | 60.9; 31.5 |
| `g-v31` | 14 | 77.6; 52.0 | 63.3; 33.0 | 61.8; 33.7 |
| V3.1 member, unchanged | | 78.3; 51.9 | 55.8; 27.4 | 57.0; 28.7 |

**More phone clips also help webcams.** One network of 2.1 M parameters now matches V4 L's three on phones at best guess and beats it by 5 to 7 points on webcams.

Combinations at their own thresholds, fitted on permitted clips ([raw](results/candidates-dev.json)):

| | Right shown: phone / webcam A / B | False activations, all three sets | INT8 |
| --- | --- | --- | --- |
| V4 L | 52.4 / 35.6 / 33.7 | 208 | 6.2 MB |
| **A: `g-tcn`, `f-tcn`, `g-v31`, V3.1. Frozen as `v4.1-l1`** | 52.0 / 40.0 / 36.7 | **195** | 8.5 MB |
| B: without `f-tcn` | **53.4** / 39.1 / 36.9 | 208 | 6.3 MB |
| C: without `g-v31` | 52.0 / **40.9 / 39.5** | 221 | 6.5 MB |

A was chosen for the most right best guesses on webcams and the fewest false activations. A fifth network was stopped after two epochs, because combinations already differed by less than noise.
On the final test A did **not** keep its advantage in false activations ([report](REPORT.md)).
