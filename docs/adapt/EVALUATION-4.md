# SignRelay Adapt 4: evaluation

**The main goal was not reached.** On 14 people no version had seen, Adapt 4.2 did not tell taught and unknown signs apart better than Adapt 3.1. With 100 taught signs and one example each, it got 62 % of taught signs right (3.1: 65 %) and gave a wrong word for the same 14.5 % of unknown signs.

What did improve:

- **Far fewer pointless questions:** 3 % of unknown signs instead of 21 % with 100 taught signs.
- **Less harm to general words:** 28 % right instead of 25 %. V3.1 alone gets 30 %.

3.1 could also ask less often, so fewer questions are not evidence of better recognition. The price is that 4.2 offers the right word in a choice less often: 2 % of taught signs instead of 12 %.

A second test with up to 500 signs agrees: 4.2 gives fewer wrong words with 250 signs or more, but mostly because it says less.

**Recommendation:** don't adopt 4.2 for its recognition. What is worth keeping is the support for several general models, the move of saved signs to a new model, the teaching advice and the trial draft. The limit now is the general model's embedding, so the next real gain has to come from V4. [V4-HANDOFF.md](V4-HANDOFF.md) says what it needs.

All of this is replayed-recording evidence, not live-camera accuracy. The rules, and every change to them, are in [PROTOCOL-4.0.md](../../evaluation/adapt/PROTOCOL-4.0.md).

## Targets

Adapt 4.2 on test C, one example per sign. Brackets are 95 % intervals.

| Target | 10 signs | 25 signs | 50 signs | 100 signs |
| --- | --- | --- | --- | --- |
| Taught: right word, at least 80 % | **82.9 %** (77 to 88) | 75.1 % (70 to 81) | 68.5 % (63 to 74) | 62.2 % (56 to 68) |
| Taught: wrong word, below 2 % | 2.0 % (1 to 4) | **1.9 %** (1 to 3) | 2.3 % (1 to 3) | 3.1 % (2 to 4) |
| Unknown: wrong word, below 7 % at 100 signs | | | | 14.5 % (13 to 16) |
| Unknown: pointless question, below 10 % | **1.4 %** (1 to 2) | **2.0 %** (1 to 3) | **2.5 %** (2 to 3) | **3.2 %** (2 to 4) |
| Worst signer, better than 3.1 | **68 %**, was 63 | **58 %**, was 53 | **52 %**, was 51 | 47 %, was 49 |

Bold means met, though the intervals of the first two rows reach past the target. The target of below 10 % at 250 signs was missed too, at 12.7 %, but only one person in test C had enough signs (17.8 % for the eight people in test B). V3.1 alone already gives a wrong word for 6.7 % of these unknown signs, so 7 % was barely within reach.

## Test C: 14 new people, 4.2

ASL Citizen signers on home webcams, 8,400 recordings, of which 36 showed no usable hands. 87 % of the tested taught signs are new to V3.1. Frozen in commit `ca4dd04`, scored once, nothing changed since.

| | Taught signs | V3.1 alone | Adapt 3.1 | Adapt 4.0 | **Adapt 4.2** | 4.2 minus 3.1 |
| --- | --- | --- | --- | --- | --- | --- |
| Taught: right word | 10 | 3.9 % | 77.0 % | 81.5 % | 82.9 % | +5.8 (+3 to +9) |
| | 25 | 4.4 % | 70.6 % | 73.5 % | 75.1 % | +4.6 (+3 to +6) |
| | 50 | 3.6 % | 67.8 % | 67.6 % | 68.5 % | +0.8 (-1 to +2) |
| | 100 | 3.6 % | 64.7 % | 60.5 % | 62.2 % | -2.5 (-4 to -1) |
| Unknown: wrong word | 10 | 6.7 % | 8.6 % | 11.7 % | 12.4 % | +3.8 (+3 to +4) |
| | 25 | 6.5 % | 9.9 % | 12.0 % | 13.2 % | +3.2 (+3 to +4) |
| | 50 | 6.5 % | 11.6 % | 12.4 % | 13.6 % | +2.0 (+1 to +3) |
| | 100 | 6.7 % | 14.5 % | 13.4 % | 14.5 % | +0.1 (-1 to +1) |
| Unknown: pointless question | 10 | 0 % | 6.7 % | 4.9 % | 1.4 % | -5.3 (-6 to -4) |
| | 25 | 0 % | 10.4 % | 6.0 % | 2.0 % | -8.5 (-9 to -8) |
| | 50 | 0 % | 14.4 % | 6.6 % | 2.5 % | -11.9 (-13 to -11) |
| | 100 | 0 % | 21.2 % | 8.3 % | 3.2 % | -17.9 (-20 to -16) |
| General words not taught: right | 10 | 30.1 % | 27.7 % | 28.7 % | 28.2 % | +0.5 (-1 to +2) |
| | 100 | 30.4 % | 24.7 % | 28.2 % | 27.6 % | +2.9 (+2 to +4) |
| General words not taught: wrong | 10 | 3.2 % | 4.4 % | 6.2 % | 6.8 % | +2.4 (+2 to +3) |
| | 100 | 3.1 % | 8.8 % | 7.2 % | 8.7 % | -0.1 (-1 to +1) |

The gain at 10 and 25 signs is bought with more wrong words. A fairer comparison sets 4.2 to get exactly as many taught signs right as 3.1:

| Same share of taught signs right | Unknown: wrong word, 3.1 | 4.2 | Difference |
| --- | --- | --- | --- |
| 10 signs | 8.6 % | 9.2 % | +0.6 (+0.1 to +1.3) |
| 25 signs | 9.9 % | 10.5 % | +0.6 (+0.2 to +1.0) |
| 50 signs | 11.6 % | 12.8 % | +1.2 (+0.4 to +2.3) |
| 100 signs | 14.5 % | 16.7 % | +2.2 (+1.4 to +3.1) |

**4.2 is slightly worse here at every size.** This comparison does not hold general words equal, and there 4.2 does better with 50 signs or more.

**People differ a lot.** With 100 signs, the share right ranges from 47 to 85 %. Results for each signer are in `evaluation/adapt/results/aslc2-4.2.json`.

**Similar signs are not solved.** With 100 signs, 62 % of taught signs that resemble another taught sign come out right, and 12 % wrong. With 3.1 it is 64 and 11 %. Frequent mix-ups for unknown signs are SIDE shown as BESIDE, WINTER as COLD, LISTEN as HEAR and LAND as GARDEN.

## Test A: 8 new people, 4.0

Same kind of recordings, frozen in commit `55018db`, scored once. This test led to the revision, so it says nothing independent about 4.2.

| | Taught signs | V3.1 alone | Adapt 3.1 | Adapt 4.0 |
| --- | --- | --- | --- | --- |
| Taught: right word | 10 | 7.1 % | 75.0 % | 82.9 % |
| | 25 | 5.7 % | 76.4 % | 77.6 % |
| | 50 | 5.3 % | 73.6 % | 74.2 % |
| | 100 | 5.0 % | 68.5 % | 64.2 % |
| Unknown: wrong word | 10 | 6.4 % | 8.4 % | 11.4 % |
| | 25 | 6.3 % | 10.0 % | 12.3 % |
| | 50 | 6.5 % | 12.3 % | 13.2 % |
| | 100 | 6.3 % | 14.8 % | 13.4 % |
| Unknown: pointless question | 100 | 0 % | 21.1 % | 9.0 % |

At the same share of taught signs right, 4.0 gives 2.5 points more wrong words than 3.1 with 100 signs (+1.5 to +3.6).

## Test B: up to 500 signs, 4.2

8 PopSign signers Adapt had never used, 15,039 recordings (53 without usable hands), three examples per sign. Same frozen version, scored once. Four of them have 500 signs.

**The absolute numbers are too good.** V3.1's network was trained on one recording of each sign from these people. That recording is left out, but V3.1 alone still gets 57 to 67 % of their taught signs right, against 41 to 50 % on development signers and about 4 % on test C, where most taught signs are new to it. Only the comparison between versions is meaningful.

| | Taught signs | V3.1 alone | Adapt 3.1 | Adapt 4.0 | **Adapt 4.2** | 4.2 minus 3.1 |
| --- | --- | --- | --- | --- | --- | --- |
| Taught: right word | 10 | 57.3 % | 94.7 % | 96.8 % | 96.9 % | +2.3 (+0 to +5) |
| | 25 | 56.4 % | 91.7 % | 93.1 % | 93.9 % | +2.2 (+1 to +4) |
| | 50 | 58.2 % | 90.3 % | 91.0 % | 92.4 % | +2.1 (+0 to +4) |
| | 100 | 60.0 % | 87.5 % | 85.3 % | 87.8 % | +0.3 (-1 to +2) |
| | 250 | 59.3 % | 79.8 % | 72.4 % | 75.8 % | -4.0 (-6 to -2) |
| | 500 | 66.9 % | 81.2 % | 71.8 % | 71.8 % | -9.4 (-12 to -7) |
| Signs V3.1 never met: wrong word | 10 | 11.7 % | 12.2 % | 14.1 % | 13.9 % | +1.7 (+0 to +3) |
| | 25 | 11.7 % | 13.8 % | 16.7 % | 17.9 % | +4.1 (+2 to +6) |
| | 50 | 11.8 % | 18.3 % | 18.9 % | 20.8 % | +2.6 (+1 to +4) |
| | 100 | 11.8 % | 21.3 % | 19.2 % | 22.0 % | +0.7 (-2 to +4) |
| | 250 | 11.6 % | 28.8 % | 17.5 % | 20.3 % | -8.5 (-13 to -4) |
| | 500 | 17.7 % | 36.5 % | 18.0 % | 20.0 % | -16.5 (-27 to -9) |
| Signs V3.1 never met: pointless question | 100 | 0 % | 17.6 % | 8.1 % | 5.2 % | -12.5 (-18 to -7) |
| | 250 | 0 % | 17.8 % | 8.4 % | 3.3 % | -14.5 (-20 to -9) |
| | 500 | 0 % | 25.2 % | 2.1 % | 2.3 % | -23.0 (-32 to -11) |
| General words not taught: right | 100 | 62.1 % | 57.0 % | 59.5 % | 59.5 % | +2.4 (+1 to +4) |
| | 250 | 61.6 % | 53.8 % | 59.3 % | 59.1 % | +5.3 (+2 to +9) |

**With many signs, 4.2 holds back instead of guessing.** Its wrong words level off near 20 %, where those of 3.1 keep rising to 36 %. It pays with right words. Counting all unknown signs, including those V3.1 was trained to reject, the wrong words with 100, 250 and 500 signs are 17.4, 17.8 and 19.8 % with 4.2, and 15.5, 21.6 and 29.8 % with 3.1.

At the same share of taught signs right as 3.1:

| Taught signs | All unknown signs: 3.1 → 4.2 | Difference | Only signs V3.1 never met: 3.1 → 4.2 | Difference |
| --- | --- | --- | --- | --- |
| 25 | 10.2 → 11.7 % | +1.5 (+0.6 to +2.4) | 13.8 → 15.1 % | +1.3 (+0.5 to +2.4) |
| 100 | 15.5 → 17.1 % | +1.6 (-0.2 to +3.2) | 21.3 → 21.7 % | +0.4 (-1.8 to +2.7) |
| 250 | 21.6 → 22.9 % | +1.4 (-1.6 to +4.0) | 28.8 → 26.5 % | -2.3 (-5.3 to +0.4) |
| 500 | 29.8 → 33.1 % | +3.3 (+0.2 to +7.2) | 36.5 → 33.9 % | -2.6 (-4.8 to +1.3) |

The right half was added after scoring, because the 10 signs V3.1 was trained to reject favour 3.1. It hints at a small advantage for 4.2 from 250 signs on, but the intervals include none.

**Similar signs get worse with size.** With 500 signs, 4.2 gets 38 % of them right and offers another 7 %. 3.1 gets 56 % right and offers 30 %. Here the questions of 3.1 were useful. Frequent mix-ups are ASLEEP shown as SLEEP, HUNGRY as WISH and OTHER as ANOTHER.

The worst signer is better off with 4.2 up to 100 signs (71 against 69 %), and worse off with 250 (57 against 59 %) and 500 (68 against 79 %).

## Development signers

18 PopSign signers, three examples per sign. 4.2 was fitted and chosen on these people, so this flatters it.

| Taught signs | Taught right, 3.1 → 4.2 | Signs V3.1 never met: wrong word, 3.1 → 4.2 | Pointless question, 3.1 → 4.2 |
| --- | --- | --- | --- |
| 10 | 90.9 → 95.3 % | 14.8 → 16.2 % | 4.0 → 4.2 % |
| 25 | 86.5 → 90.9 % | 15.4 → 17.9 % | 6.2 → 4.1 % |
| 50 | 82.9 → 85.1 % | 16.3 → 17.0 % | 9.0 → 4.6 % |
| 100 | 86.5 → 85.9 % | 22.8 → 22.1 % | 14.4 → 6.1 % |
| 250 | 77.6 → 72.1 % | 27.0 → 19.5 % | 22.5 → 3.1 % |

## What went wrong on the way

- **4.0 relied on a warning that new signs never get.** V3.1 was trained to reject 10 particular signs. It says "unknown" with more than 0.5 to 75 % of their recordings, and to none of the recordings of 20 signs it never met. Those 10 were a third of the unknown signs we fitted and measured on.
- **Earlier results were too good because of it.** This affects the development figures for unknown signs since sprint 3, for V3.1 alone as well.
- **4.1 fixed the wrong thing.** We first blamed signs V3.1 has no word for. A version corrected for that was no better on test A and was dropped.
- **4.2 fixed the real fault, and that was not enough.** On development signers it looked better than 3.1 with three examples and about level with one. Test C, with one example, came out slightly worse.

## Why more signs cause more false matches

From development signers, with three examples per sign:

1. **More chances to match.** Each taught sign is one more thing an unknown sign can resemble. 3.1 used the same limits for 10 signs and for 250.
2. **Crowding.** With 250 signs, the closest other sign is often nearly as close as the right one.
3. **Pairs that look the same.** 16 word pairs, such as COUCH and PORCH, BIG and TALL, or WAS and WERE, can't be told apart in V3.1's embedding by any amount of examples. At 250 signs, 14 % of the unknown tests have such a partner among the taught signs, so a "false" match there may be the same movement under another name. Without these pairs, 62 % instead of 10 % of taught signs can be recognised when only 2 % of untaught signs may match. The pairs stay in every headline number.
4. **A floor below which Adapt can't go.** V3.1 alone gives a wrong word for 11 to 14 % of signs it never met (6 to 7 % on tests A and C). Adapt can hold those back only by also losing right words.

## What we tried

These are **development results**, which test C did not confirm for the decision as a whole. Every method was scored on people it was not fitted on. "Same cost" means the same share of unknown signs got a wrong word.

| Method | Result | Shipped |
| --- | --- | --- |
| Decision that knows how many signs are taught, and how crowded the space around a sign is | With three examples, 2 to 5 points more taught signs right than 3.1 at 100 and 250 signs, at the same cost. With one example, about level. Far fewer pointless questions. Not better on test C | **Yes** |
| Using V3.1's confidence and "unknown" score (3.1 to 4.1) | Misleading for real new signs, see [What went wrong](#what-went-wrong-on-the-way) | Removed |
| General word of the same name as one more example | With one example at 100 signs: right first 90.4 → 92.3 %, and 66.5 → 72.7 % when 5 % of untaught signs may match. Left out when the person signs it differently | **Yes** |
| Rule for two names with one movement | Offers both instead of guessing | **Yes** |
| Extreme value theory, neighbourhood consistency | Nothing beyond size and density | No |
| Class-conditional rejection from each sign's own examples | Nothing beyond size and density | No |
| Hierarchical: first a group of similar signs, then the sign | Nothing up to 100 signs. About 2 points at 250 in isolation, within 1 point in the full decision | No |
| Personal uncertainty: how this person's takes vary | 1 to 2 points, only at 250 signs | No |
| Several prototypes per sign, or the nearest example | No better than one average that plays down outliers | No |
| Metric learning: a learned space, linear or a small network | Slightly worse than the fixed space | No |
| Hard negatives: a classifier trained on the person's own signs | No gain | No |
| Centring on the person, stronger whitening, averaging altered copies of a take, adding V3.0 | No gain | No |
| Two stages: retrieve, then verify finger bends, palm direction, movement, hand position and timing frame by frame | No gain. The embedding already contains what these measure | No |
| Boosted trees on 22 kinds of evidence | 3 to 4 points at the same cost, but they need data Adapt does not store, and are harder to check | No |
| Approximate nearest-neighbour search | Not needed: a match takes 4 ms with 500 signs | No |

**Similar signs** were the hardest part. Fine detail did not help, because the information has to be in the embedding and mostly isn't. What helps is asking, and one more recording where that works:

| How alike the two signs are | Right before | After one more example of the missed sign |
| --- | --- | --- |
| Similarity 0.45 to 0.6 | 97.5 % | Nothing to gain |
| 0.6 to 0.75 | 88.3 % | **93.8 %** |
| Above 0.75 | 62.2 % | 65.3 % |
| The 16 pairs | Chance | Chance, whatever is added |

So Adapt asks for **one** extra example after a pair was mixed up twice, says so when a pair is the same movement, and then stops asking.

## Learning

Five development signers with 100 signs each, simulated from their recordings:

- **How many examples?** One already gives most of the benefit. The second and third mainly steady it.
- **Which signs will fail?** Scoring each example as if it had not been saved predicts it well (AUC 0.81). Of signs with a lead below 0.1, about two in three are not clearly ahead later. Above 0.3 it is one in ten. These are the signs marked "Easily mixed up".
- **Where is the next recording best spent?** 20 extra recordings gave +0.3 points on random signs, +0.4 on the weakest, and +1.0 on the signs whose takes disagree most. One more for *every* sign gave +1.2. So Adapt asks where takes disagree, and doesn't ask for more everywhere.
- **Does a new example harm other signs?** In 1.1 % of cases. Adapt predicts it before saving (AUC 0.88), and about 60 % of its warnings are real, so it warns and does not block.

Everything is recomputed from the approved recordings. Deleting one removes its effect completely.

## Speed and storage

**Synthetic data, one server core. No phone was tested.**

| Signs × examples | Load | One match | Storage |
| --- | --- | --- | --- |
| 10 × 3 | 9 ms | 0.4 ms | 0.4 MB |
| 100 × 3 | 58 ms | 0.9 ms | 3.5 MB |
| 250 × 3 | 0.2 s | 2.1 ms | 8.8 MB |
| 500 × 3 | 0.5 s | 4.0 ms | 17.6 MB |
| 500 × 20 (the maximum) | 3.1 s | 3.6 ms | 117 MB |

A match is added to the network's own time. Working out the advice takes 0.1 s with 100 signs and 20 s at the maximum. It runs in slices of 12 ms and gives way to recognition.

## Moving to a new general model

Tested by moving 40 signs with three examples each from V3.0 to V3.1. 119 of 120 recordings ended up with exactly the embedding they would have had if taught fresh. The other one was too short for V3.1 to read. Recognition kept working on the old model during the move and could go back afterwards. Details are in [V4-HANDOFF.md](V4-HANDOFF.md).

## What this does not show

- **No live test.** All recordings were made for datasets. No participant was recruited, and no phone was tested.
- **Isolated signs only.** Nothing here covers continuous signing.
- **ASL only.** Other languages use landmark matching, which has not changed.
- **One example per sign in the independent tests.** ASL Citizen has at most two takes. Test B has three, but V3.1 had met its signers.
- **Large vocabularies are thin.** 250 signs were tested with three people in tests A and C and eight in test B, and 500 signs with four in test B.

Commands to repeat all of this are in [V4-HANDOFF.md](V4-HANDOFF.md) and `evaluation/adapt/v4/run_cohort.sh`.
