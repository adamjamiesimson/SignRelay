# Models tried, and what made a difference

All numbers here are **development results**: PopSign `val` (8 signers, 2,339 known clips) and ASL Citizen `val` (5 webcam signers,
1,137 known clips). They chose the design, so they are optimistic. The final test is in [REPORT.md](REPORT.md).

"Correct at 10 %" is the share of known signs answered correctly at the confidence where 10 % of unknown signs would get through.

## The shared input (`clip4-2`)

48 frames at 15 per second, 55 points: 21 per hand and 13 of the upper body. Compared with V3.1:

* **Both hands are always read.** V3.1 in the Sprint 2 engine keeps the signing hand only. A still supporting hand stays in.
* **Hands keep their identity.** Each track goes to one side for the whole clip, by MediaPipe's label votes and the nearest body wrist.
  A second hand that MediaPipe gave the same label is kept, not dropped. See [`slots.md`](../../engine-v4/bench/slots.md).
* **Each hand gets its own description**: shape in its own frame, 15 joint bends, finger spread, palm direction and normal, pinch
  distances, speed, distance to nine body points. Both hands go through the same encoder, mirrored.
* **The pair gets one**: relative position, 25 fingertip-to-fingertip distances, angle between palms, relative and joint motion.
* **Visibility is an input**, so "not seen" and "not there" are not read as a position.

## Architectures (pilot: 15,298 clips, 16 epochs, same data and augmentation)

| Model | Parameters | PopSign top-1 | Webcam top-1 | Correct at 10 %, PopSign / webcam |
| --- | --- | --- | --- | --- |
| V3.1 network, fine-tuned | 1.8 M | **75.1** | 87.2 | 32.0 / 56.0 |
| Temporal convolutions (`tcn`) | 1.3 M | 64.9 | 88.1 | 22.7 / **65.2** |
| Convolution + attention (`conf`) | 1.9 M | 63.0 | **88.8** | 24.1 / 61.9 |
| Multi-stream transformer (`ms`) | 1.7 M | 54.1 | 83.3 | 15.7 / 54.9 |
| Spatial-temporal graph (`gcn`) | 2.1 M | 34.7 | 65.0 | 11.7 / 30.0 |
| `conf`, licence-clean data only | 1.8 M | 52.0 | 41.3 | 19.1 / 19.4 |

The pilots used the input step before its hand-slot fault was fixed. All rows share the fault, so the ranking holds better than the
values. The graph model was also the slowest to train and had not converged; with a GPU it could rank higher.

**The data matters far more than the network.** Webcam signers in training move webcam top-1 by 47 points (`conf`: 41 to 89). The four
new networks that trained well differ by about 5.

## Full training (29,769 clips, corrected input)

| Model | Data | Parameters | PopSign top-1 | Webcam top-1 | Correct at 10 %, PopSign / webcam |
| --- | --- | --- | --- | --- | --- |
| V3.1 as Sprint 2 runs it (reference) | – | 3.4 M | **81.4** | 61.2 | 35.6 / 41.2 |
| `m-v31`: V3.1 fine-tuned | R | 2.1 M | 79.8 | 86.3 | **44.3** / 64.0 |
| `m-tcn` | R | 2.6 M | 77.1 | 90.9 | 39.2 / **76.3** |
| `m-conf` | R | 3.7 M | 76.2 | 90.8 | 38.5 / 74.1 |
| **`d-tcn`: student of the three above** | R | 2.6 M | 78.0 | **92.3** | 41.6 / 76.2 |
| `l-tcn` | L | 2.1 M | 77.3 | 60.1 | 40.6 / 41.5 |
| `l-v31`: V3.1 fine-tuned | L | 1.7 M | 80.3 | 60.2 | 43.5 / 40.9 |

The student beats each of its teachers on the selection score with one network. Its small loss on PopSign is why the frozen
research model adds the fine-tuned V3.1 as a second member.

**Frozen for the final test**, one per licence track:

| Candidate | Members | INT8 size | PopSign top-1 | Webcam top-1 |
| --- | --- | --- | --- | --- |
| **R** `v4.0-r1` | `d-tcn` + `m-v31` | 4.3 MB | 81.1 | 91.4 |
| **L** `v4.0-l1` | one V3.1 member + `l-v31` + `l-tcn` | 6.2 MB | 82.7 | 63.2 |

## Ablations

`tcn`, 23,072 clips, 10 epochs, one change at a time, input step before the fix. The selection score is the mean of the four measures.
**Two seeds of the same setting differ by up to 4 points on single measures and 0.6 on the score.** Differences below about 1.5
points mean nothing.

| Change | Score | Against the base |
| --- | --- | --- |
| Base (seeds 0 and 1) | 55.0, 54.7 | – |
| **Remove joint bends, palm direction, pinch** | 52.0 | **−2.8** |
| **Learn from V3.1's answers on PopSign clips** | 57.3 | **+2.5** |
| Remove hand-to-body distances | 56.7 | +1.8 |
| Remove hand-pair features (seeds 0 and 1) | 56.2, 55.6 | +1.1 |
| Contrastive loss | 55.9 | +1.1 |
| No auxiliary 2,000-sign output | 55.9 | +1.1 |
| No synthetic second hands | 54.8 | 0 |
| No unknown signs in training | 54.7 | −0.2 |
| Clips that straddle two signs | 54.3 | −0.6 |
| Cosine output layer | 53.7 | −1.2 |
| V3.1 network instead, with V3.1's answers | 63.7 | +8.8 (starts from trained weights) |

Two expected gains did not appear. The explicit hand-pair features add nothing measurable, probably because the network already sees both hands in one
body frame. Removing the auxiliary signs did no harm at this size. Both stayed in the frozen models because they were
within noise and were in the design first, not because they were shown to help.

**Repeated on the corrected input** (29,769 clips, 10 epochs, one seed):

| Change | PopSign top-1 | Webcam top-1 | … two-handed / one-handed | Score |
| --- | --- | --- | --- | --- |
| Base | 68.8 | 85.0 | 83.3 / 86.7 | 60.3 |
| **Hide the supporting hand** (keep the one that moves more) | 66.4 | 76.0 | 71.9 / 80.2 | **52.7** |
| Remove hand-pair features | 67.7 | 84.3 | – | 59.2 |

**Seeing both hands is worth 9 points on webcam signers and 11 on two-handed signs.** One-handed signs gain too, probably because nothing
has to guess which hand is signing. The explicit hand-pair features again change nothing beyond noise.

**Not finished: masked pre-training.** `pretrain.py` rebuilds hidden hand landmarks before training starts. One pass took over eight minutes
on this machine and useful pre-training needs many, so it was stopped. The code is there for a machine with a GPU.

## Why Sprint 2's fine-tune on 7,120 clips failed

It scored 80.4 % on PopSign validation and 62.2 % on webcam signers, the same as V3.1. Four causes, by strength of evidence:

1. **No new domain.** All 7,120 clips were PopSign: phone, one hand. Track L repeats that with twice the clips, and webcam top-1
   again does not move (60.2 %). Adding webcam signers to the same network moves it to 86.3 %.
2. **The signs it failed on were not in the data.** On two-handed webcam signs V3.1 gets 51 %, on one-handed 72 %. PopSign shows every
   sign with one hand, so more of it cannot teach the second.
3. **The input dropped the information.** The Sprint 2 engine passes only the signing hand to V3.1. That helps V3.1, which was never
   trained on two hands, and it caps what fine-tuning could learn.
4. **Little room left on PopSign.** V3.1 is near its ceiling there with this vocabulary: most remaining errors are near-synonyms
   (AWAKE and WAKE, WERE and WAS, LIPS and MOUTH).

**Forgetting** was a real risk in the other direction. Networks trained from scratch on mixed data lost 10 to 15 points on PopSign in
the pilots. Three things brought most of it back: V3.1 as teacher on PopSign clips, more PopSign clips, and the hand-slot fix.
