# SignRelay Adapt 3.1: evaluation

> **Correction, from Adapt 4:** the figures for unknown signs below are too good, for V3.1 alone as well. They include signs V3.1 was trained to reject, and it recognises those far better than signs it never met. [EVALUATION-4.md](EVALUATION-4.md#what-went-wrong-on-the-way) explains it.

With three examples per sign, four people whose recordings we had never used saw the right word suggested **76 % of the time, against 28 % with SignRelay's general model alone**. Wrong suggestions for taught signs were 1.5 %. For unknown signs, wrong suggestions fell from 12.8 % in sprint 3 to 5.4 %, about the same as the general model's own rate (5.9 %).

| Target | Fresh signers | |
| --- | --- | --- |
| Taught signs: right word above 70 % | 76.3 % (67 to 84) | Met, but the interval reaches below 70 |
| Taught signs: wrong word below 2 % | 1.5 % (0 to 4) | Met, but the interval reaches above 2 |
| Unknown signs: pointless question below 10 % | 5.8 % (2 to 11) | Met, but the interval reaches above 10 |
| Unknown signs: wrong word below 5 % | 5.4 % (1 to 11) | **Missed.** V3.1 alone is at 5.9 % |

Brackets are 95 % intervals. Four people are too few to call any target safely met.

**The unknown-sign figure depends on what is taught.** With 25 signs drawn at random it was 10.4 %, and with 250 it was 21.2 % (see [Vocabulary size](#vocabulary-size)).

There is also a cost to the general vocabulary. For words V3.1 knows and the user has not taught, right suggestions fell from 53.4 to 50.3 %, and wrong ones rose from 1.5 to 3.1 %.

This is replayed-recording evidence. It is not live-camera accuracy. The rules were committed first, in [PROTOCOL-3.1.md](../../evaluation/adapt/PROTOCOL-3.1.md).

## Fresh signers: the independent result

Four PopSign test signers, 1,156 recordings. Methods and numbers were frozen in commit `81b7116`, then these signers were scored once. Three examples per sign, 20 taught signs.

| | V3.1 alone | Original panel with V3.1 | Sprint 3 Adapt | **Sprint 3.1 Adapt** |
| --- | --- | --- | --- | --- |
| Taught: right word suggested | 28.1 % (19 to 38) | 40.0 % (31 to 50) | 70.6 % (61 to 79) | 76.3 % (67 to 84) |
| Taught: right word offered in a choice | 0.0 % (0 to 0) | 0.0 % (0 to 0) | 20.4 % (13 to 28) | 14.0 % (9 to 20) |
| Taught: wrong word suggested | 2.9 % (0 to 9) | 11.2 % (7 to 16) | 6.3 % (3 to 10) | 1.5 % (0 to 4) |
| Unknown signs: wrong word suggested | 5.9 % (2 to 12) | 22.1 % (15 to 31) | 12.8 % (7 to 20) | 5.4 % (1 to 11) |
| Unknown signs: pointless question | 0.0 % (0 to 0) | 0.0 % (0 to 0) | 24.8 % (16 to 35) | 5.8 % (2 to 11) |

**Words V3.1 knows that the user has not taught** (230 words per signer, 920 recordings). They were scored later with the same frozen version. The numbers above came out identical in that run.

| | V3.1 alone | Original panel with V3.1 | Sprint 3 Adapt | **Sprint 3.1 Adapt** |
| --- | --- | --- | --- | --- |
| Right word suggested | 53.4 % (43 to 66) | 45.2 % (38 to 54) | 53.0 % (43 to 66) | 50.3 % (40 to 64) |
| Right word offered in a choice | 0.0 % (0 to 0) | 0.0 % (0 to 0) | 1.4 % (0 to 2) | 5.9 % (4 to 8) |
| Wrong word suggested | 1.5 % (1 to 3) | 15.1 % (10 to 20) | 2.5 % (2 to 4) | 3.1 % (2 to 5) |
| Pointless question | 0.0 % (0 to 0) | 0.0 % (0 to 0) | 2.3 % (1 to 4) | 2.2 % (1 to 3) |

**This is the price of teaching signs.** Adapt keeps 94 % of the general words V3.1 gets right, just under the 95 % we set as our own limit on development signers. Over 1840 tests it lost 57 right words, and only 14 of those are still offered. It also added 35 wrong suggestions and removed 6. Sprint 3 cost less here: 53 % right and 2.5 % wrong. All of this happens only once a user has taught signs. Without any, the answer is exactly V3.1's.


| Signer | V3.1 alone | Original panel with V3.1 | Sprint 3 Adapt | **Sprint 3.1 Adapt** | 3.1: taught, wrong | 3.1: unknown, wrong word |
| --- | --- | --- | --- | --- | --- | --- |
| 1 | 35 % | 40 % | 76 % | 80 % | 4.2 % | 7.4 % |
| 2 | 23 % | 33 % | 70 % | 84 % | 0.0 % | 1.0 % |
| 3 | 27 % | 39 % | 62 % | 70 % | 1.7 % | 3.4 % |
| 4 | 27 % | 48 % | 73 % | 71 % | 0.0 % | 9.7 % |

| Kind of taught sign | V3.1 alone | Original panel with V3.1 | Sprint 3 Adapt | **Sprint 3.1 Adapt** |
| --- | --- | --- | --- | --- |
| Words V3.1 knows (282 tests) | 41 % (1 %) | 47 % (9 %) | 73 % (8 %) | 74 % (2 %) |
| Signs V3.1 does not know (126 tests) | 0 % (7 %) | 24 % (16 %) | 66 % (2 %) | 83 % (0 %) |
| Of those, never met by V3.1 in any form (18 tests) | 0 % (0 %) | 29 % (0 %) | 79 % (0 %) | 92 % (0 %) |
| Pairs V3.1 confuses (114 tests) | 15 % (3 %) | 22 % (14 %) | 55 % (20 %) | 46 % (5 %) |
| Tested on a different day (380 tests) | 28 % (3 %) | 41 % (11 %) | 70 % (6 %) | 76 % (1 %) |

In brackets: wrong. Compared with sprint 3, over the same 408 tests of taught signs, 3.1 gained 54 right answers and lost 29 (19 of those are still offered). It removed 20 wrong answers and added 0. Over 816 tests of unknown signs it removed 62 wrong suggestions and added 1.

### More examples stop helping after about three

| Examples per sign | Sprint 3: right (wrong) | 3.1: right (wrong) | 3.1, similar signs: right (wrong), offered |
| --- | --- | --- | --- |
| 1 | 61.5 % (8.5 %) | 73.1 % (5.2 %) | 44.4 % (16.0 %), 28.5 % |
| 3 | 70.6 % (6.3 %) | 76.3 % (1.5 %) | 46.2 % (5.2 %), 37.8 % |
| 5 | 72.5 % (6.7 %) | 72.1 % (0.8 %) | 29.2 % (2.8 %), 40.3 % |

This is the clearest weakness of 3.1, and the older cohorts show it too. With more examples the decision becomes more cautious, above all between similar signs. It asks more often instead of suggesting. Wrong answers keep falling. **With five examples 3.1 suggests the right word no more often than sprint 3, and for similar signs less often** (29 against 53 %, with 3 against 21 % wrong). We did not change it, because that would have meant tuning on these signers. It is the first thing to improve next.

### Accuracy against coverage

One threshold moved over the confidence of the best answer, on the fresh signers. This shows how well each version ranks its answers. It is not the shipped decision, which uses separate limits for personal and general words.

| Threshold | Sprint 3: taught right | wrong | unknown answered | 3.1: taught right | wrong | unknown answered |
| --- | --- | --- | --- | --- | --- | --- |
| 0.3 | 87.4 % | 10.6 % | 37.7 % | 88.9 % | 7.5 % | 10.9 % |
| 0.5 | 87.0 % | 9.9 % | 31.4 % | 87.4 % | 6.3 % | 7.2 % |
| 0.6 | 86.7 % | 9.9 % | 28.6 % | 84.7 % | 4.7 % | 6.6 % |
| 0.7 | 85.0 % | 9.9 % | 25.2 % | 81.0 % | 2.5 % | 4.9 % |
| 0.8 | 81.2 % | 8.9 % | 19.8 % | 77.5 % | 1.5 % | 1.0 % |
| 0.85 | 75.9 % | 8.0 % | 13.9 % | 75.0 % | 1.0 % | 0.5 % |
| 0.9 | 64.3 % | 5.0 % | 7.6 % | 72.5 % | 0.3 % | 0.1 % |
| 0.95 | 44.9 % | 0.4 % | 1.2 % | 67.6 % | 0.0 % | 0.0 % |
| 0.98 | 28.4 % | 0.0 % | 0.1 % | 50.8 % | 0.0 % | 0.0 % |

At a similar share of right answers, 3.1 makes far fewer mistakes. Sprint 3 at 0.85 gets 75.9 % right and answers 13.9 % of unknown signs. Version 3.1 at 0.85 gets 75 % right and answers 0.5 %.

## Sprint 3's six held-out signers

This is a comparison, not independent evidence: we had seen how sprint 3 failed on them. The three older systems reproduce their published numbers exactly.

| | V3.1 alone | Original panel with V3.1 | Sprint 3 Adapt | **Sprint 3.1 Adapt** |
| --- | --- | --- | --- | --- |
| Taught: right word suggested | 25.9 % (15 to 37) | 33.8 % (24 to 45) | 67.3 % (55 to 78) | 75.6 % (63 to 86) |
| Taught: right word offered in a choice | 0.0 % (0 to 0) | 0.0 % (0 to 0) | 23.6 % (17 to 31) | 11.1 % (7 to 17) |
| Taught: wrong word suggested | 6.4 % (3 to 11) | 7.7 % (4 to 12) | 2.5 % (1 to 6) | 0.7 % (0 to 2) |
| Unknown signs: wrong word suggested | 4.2 % (0 to 12) | 10.5 % (3 to 21) | 13.0 % (3 to 28) | 5.8 % (0 to 14) |
| Unknown signs: pointless question | 0.0 % (0 to 0) | 0.0 % (0 to 0) | 30.1 % (9 to 58) | 2.0 % (0 to 7) |
| Other words V3.1 knows: right | 45.8 % (36 to 55) | 41.3 % (32 to 50) | 44.9 % (36 to 54) | 43.9 % (35 to 52) |
| Other words V3.1 knows: wrong | 2.5 % (0 to 6) | 9.7 % (5 to 15) | 2.5 % (0 to 6) | 3.8 % (1 to 8) |

| Signer | V3.1 alone | Original panel with V3.1 | Sprint 3 Adapt | **Sprint 3.1 Adapt** | 3.1: taught, wrong | 3.1: unknown, wrong word |
| --- | --- | --- | --- | --- | --- | --- |
| 1 | 43 % | 53 % | 75 % | 84 % | 0.6 % | 0.0 % |
| 2 | 22 % | 42 % | 71 % | 78 % | 0.0 % | 0.0 % |
| 3 | 18 % | 23 % | 76 % | 85 % | 1.7 % | 9.2 % |
| 4 | 38 % | 38 % | 80 % | 88 % | 0.0 % | 20.0 % |
| 5 | 22 % | 27 % | 61 % | 71 % | 0.6 % | 5.6 % |
| 6 | 12 % | 19 % | 41 % | 48 % | 1.2 % | 0.0 % |


## Vocabulary size

The four fresh signers, three examples per sign, the same frozen version. The taught signs are drawn at random from all their signs, unlike the main test, which includes pairs chosen because V3.1 confuses them. The unknown signs are the same as in the main test. V3.1 alone gives 5.9 % of them a wrong word at every size.

| Taught signs | Taught: right | Taught: offered | Taught: wrong | Unknown: wrong word | Unknown: pointless question | Sprint 3: taught right | Sprint 3: unknown, wrong word |
| --- | --- | --- | --- | --- | --- | --- | --- |
| 5 | 96.5 % (90 to 100) | 0.0 % | 0.0 % | 7.0 % (3 to 13) | 5.5 % | 93.5 % | 8.4 % |
| 10 | 86.5 % (79 to 93) | 7.3 % | 0.0 % | 7.6 % (4 to 13) | 7.2 % | 84.4 % | 10.4 % |
| 25 | 90.5 % (85 to 95) | 4.4 % | 0.2 % | 10.4 % (6 to 17) | 8.4 % | 87.1 % | 14.0 % |
| 50 | 89.6 % (84 to 95) | 4.4 % | 0.2 % | 15.5 % (9 to 22) | 8.1 % | 85.9 % | 22.3 % |
| 100 | 83.4 % (77 to 90) | 6.5 % | 1.2 % | 17.5 % (10 to 26) | 12.1 % | 85.9 % | 33.0 % |
| 250 | 73.7 % (67 to 80) | 13.8 % | 3.0 % | 21.2 % (13 to 31) | 18.9 % | 80.7 % | 48.4 % |

One development signer has recordings of 431 signs. This person was part of the fit, so the table shows the trend and is not independent evidence. V3.1 alone gives 12.1 % of this signer's unknown signs a wrong word.

| Taught signs | Taught: right | Taught: wrong | Unknown: wrong word | Unknown: pointless question | Sprint 3: taught right | Sprint 3: unknown, wrong word |
| --- | --- | --- | --- | --- | --- | --- |
| 25 | 93.0 % | 0.0 % | 16.7 % | 5.6 % | 88.0 % | 16.5 % |
| 50 | 86.0 % | 0.0 % | 14.6 % | 10.0 % | 83.0 % | 18.2 % |
| 100 | 81.0 % | 2.0 % | 22.1 % | 11.9 % | 78.0 % | 27.4 % |
| 250 | 76.8 % | 4.0 % | 29.1 % | 20.9 % | 79.6 % | 51.5 % |
| 431 | 69.4 % | 6.3 % | 32.5 % | 20.9 % | 75.2 % | 62.1 % |

No dataset we could use has one person signing 500 different signs. At 500 we only measured speed, memory and storage, with synthetic data.

- **Unknown signs are the limit.** Every taught sign is one more thing an unknown sign can resemble. Wrong words rise steadily from 7 % with 5 signs to 21 % with 250. Version 3.1 halves sprint 3's error at 100 signs or more, but does not solve it.
- **The main result is on the favourable side.** With 20 selected signs, unknown signs got a wrong word 5.4 % of the time. With 25 random signs it was 10.4 %. The rate depends on which signs are taught, so **5.4 % should not be read as what every user will see**.
- **Taught signs hold up well** to about 100 signs, then more of them become a question. Above 50 signs, sprint 3 suggests more right words, at the price of two to three times as many wrong ones.
- **A practical limit today is about 25 signs.** That is also close to the 5 to 30 signs the decision was fitted on. Speed, memory and storage are no obstacle up to 500 (see [Slow devices](#slow-devices)).


## Why sprint 3 was wrong on unknown signs

**Three causes**, in order of size:

1. **The matching space was wrong for this job.** V3.1's embedding was trained to tell words apart, so it also carries how a person moves on a given day. Those directions blur the line between "your sign, done a little differently" and "something else". Turning down the 32 strongest raised the share of taught signs matched at a 2 % false-match rate from 66 to 89 % with three examples.
2. **Neither side could say "neither".** Sprint 3 estimated two separate confidences and compared them. An unknown sign could look fairly like a personal sign with nothing to argue against it. One model now weighs all three possibilities together.
3. **V3.1 has its own errors.** It accepts near-twins of words it knows, such as Asleep as Sleep and Hungry as Wish. Adapt can only pass these on or hold them back.

**Why development looked safer than the held-out signers.** Sprint 3 measured false *personal* suggestions of 4.4 % on development signers (95 % interval 0 to 12) and 7.6 % on held-out ones (0.4 to 18). The intervals overlap almost completely. There were few unknown signs, and one or two people decided the average. Nothing had broken: the development set was too small to show the risk. Development now has 449 unknown recordings.

**Does the calibration carry over?**

- **To new people:** mostly. With everything fitted on the other seven signers, taught signs were wrong 0.5 % of the time, and unknown signs were no worse than with V3.1 alone (14.9 against 15.9 %). Single people still differ a lot, from 0 to 27 %.
- **To other vocabulary sizes:** only near the fitted range. Fitted on 5 and 10 signs and then used with 34, wrong answers for taught signs rose from 0.4 to 3.0 % and pointless questions from 9 to 21 %. The shipped fit covers 5 to 30 signs. Telling the model the number of signs overcorrected and cost 10 points of right answers, so we left it out.

**The policy choice.** On development signers, each scored by a fit from the others:

| General words V3.1 gets right that must survive | Taught: right | Other known words: right | Unknown: wrong word |
| --- | --- | --- | --- |
| V3.1 alone | 35.0 % | 46.5 % | 15.9 % |
| **95 % (shipped)** | 79.5 % | 43.8 % | 14.8 % |
| 80 % | 79.4 % | 38.6 % | 11.0 % |
| 60 % | 81.4 % | 36.2 % | 9.1 % |

These rows used 64 directions. The shipped version uses 32 and gave 82.7 %, 44.4 % and 14.9 %. We chose to protect the general vocabulary. On the fresh signers it kept slightly less, 94 %.

## Why signers differ

We compared 921 tests from the eight development signers, matched and missed, on 16 properties. Each was checked within signers too, so that a difference between two people isn't mistaken for a cause. 0.5 means no relation and 1.0 means it separates misses perfectly.

| Property | Within signer (range) | Reading |
| --- | --- | --- |
| V3.1's embedding lands far from every known word | **0.79** (0.66 to 0.86) | The network did not read the movement well |
| V3.1's own unknown score is high | **0.77** (0.70 to 0.82) | The same |
| The examples disagree with each other | **0.69** (0.58 to 0.80) | The person signs it in different ways |
| The sign is much longer or shorter than the examples | 0.58 (0.51 to 0.64) | Weak |
| The sign is unknown to V3.1 | 0.58 (0.46 to 0.65) | Weak |
| Another taught sign is close | 0.55 (0.41 to 0.71) | Weak |
| Length, visible frames, left/right label flips, two hands, movement, jitter, size in the picture, other hand, new day | 0.44 to 0.52 | No relation |

The spread between people is mostly how well V3.1's frozen network represents their signing. More teaching can only partly fix that. Speed, camera distance and hand visibility don't explain it in these recordings, but they vary little here: everyone filmed on a phone at a similar distance.

## What was tried

All on development signers, always leaving out the signer being scored. "Right at 2 %" is the share of taught signs matched when the threshold lets 2 % of unknown signs through.

### Kept

20 taught signs, one or three examples:

| Version | Taught: right | Taught: wrong | Unknown: wrong word | Unknown: pointless question |
| --- | --- | --- | --- | --- |
| Sprint 3 | 74.0 % | 1.6 % | 24.8 % | 21.7 % |
| One joint decision, old matching space | 68.8 % | 0.8 % | 16.0 % | 9.8 % |
| **One joint decision, personal space** | 73.4 % | 0.4 % | 13.9 % | 7.7 % |
| The same without the leads over other signs and words | 76.5 % | 1.5 % | 14.5 % | 8.8 % |
| The same without agreement between the two sides | 70.9 % | 0.3 % | 13.2 % | 9.1 % |
| The same without V3.1's answer | 72.5 % | 0.2 % | 11.8 % | 8.4 % |

These also used 64 directions. V3.1's own answer adds little to rejecting unknown signs. It stays because general words and personal signs have to be weighed against each other.

The average that gives odd examples less weight was kept for its protection against wrong labels, not for accuracy on clean examples.

### Not kept

| Idea | Result |
| --- | --- |
| Medoid (the most typical example stands for the sign) | Worst of all prototypes |
| Nearest example, two nearest, two prototypes per sign | About the same as the plain average |
| Adaptive radius per sign, radius from other signs, local density | Small or no gain on a left-out signer |
| Filing hands under left or right by body position | No gain. MediaPipe's labels already agree with the wrist in 97.5 % of one-handed frames |
| Keeping a lone hand on one side for the whole sign | No gain |
| Checking that a trimmed copy of the sign gives the same embedding | No gain |
| Adding landmark distance (dynamic time warping) to the embedding | No gain |
| Conformal thresholds, which promise a fixed error rate | The promise does not carry over to a new person. 5 % promised gave 0 to 14 % depending on the signer |
| A bank of negative examples: averages of unknown signs by other people | No gain (AUC 0.980 with and without). The 523 general words already do this job |
| Asking for a replacement of the least typical take | No gain: 77.1 % right, against 77.9 % when kept. Dropping it without a replacement gave 73.3 %, and adding a take 81.2 % |

## Teaching

Measured on four development signers with ten takes per sign, in the final matching space. This is matching alone. The final decision is more cautious, and gains little after three takes (see above). "Right word" here means matched above a threshold set on the other signers.

| Takes per sign | 1 | 2 | 3 | 4 | 5 | 7 | 10 |
| --- | --- | --- | --- | --- | --- | --- | --- |
| Right word | 62.5 % | 72.9 % | 77.9 % | 81.2 % | 82.9 % | 85.0 % | 87.9 % |

- **Stopping when the takes agree** gave 81.2 % with 3.0 takes per sign on average. Always recording three gave 77.9 %, and it took four to reach 81.2 %.
- **Wrong labels.** With one wrong take among three, the right word fell from 77.9 to 62.5 %. Giving odd takes less weight brought it back to 72.5 %.
- **Spotting wrong labels.** "Clearly closer to another sign you taught" found 98 to 99 % of planted wrong labels and questioned 1 to 2 % of genuine takes. It can only find mix-ups between signs the user has taught.
- **Similar signs need balance.** Among the quarter of signs with the closest rival, two extra takes of one sign raised it from 87.6 to 91.3 % but lowered its rival from 87.2 to 84.7 %. Two extra takes of each helped both by about two points. The app therefore suggests adding a take to both.
- **Unusual takes are kept.** They are how the person really signs, and dropping them hurt. The app only questions a take that looks like something else.

- **Teaching a sign twice under two names.** With 19 other signs taught, the first take is recognised as an existing sign 72 % of the time, and 3 % of genuinely new signs are questioned. This is only a warning. Without the embedding it finds just 11 %.

## Learning from corrections

Nine rounds of use by four development signers, starting with one example per sign.

| What is learned | Right word at the end | Examples per sign | Signs right at first, lost later |
| --- | --- | --- | --- |
| Start | 60.8 % | 1 | |
| Approved corrections only (what the app does) | 80.4 % | 2.5 | 3.3 % |
| The same, one in five with the wrong label | 77.9 % | 2.7 | 4.2 % |
| Every recording | 86.2 % | 10 | 1.7 % |
| Every recording except near copies | 85.0 % | 5.6 | 1.2 % |
| Up to five varied recordings | 84.2 % | 5 | 2.1 % |

- **No collapse.** Quality rose in every setting, even with wrong labels.
- **Correct answers teach too.** Learning only from mistakes misses about 6 points. The app could offer to save a confirmed sign, always with its own tick box.
- **Near copies add little.** Leaving them out saves almost half the examples for about one point. The app points them out and deletes nothing itself.
- **Wrong labels are only partly caught.** When every take was learned, the check questioned 466 of 520 wrong labels and 15 genuine ones. With corrections only, when most signs have one or two examples, it caught 44 of 95 and questioned 22 genuine ones. The user's own review still matters.

## Slow devices

The shipped worker in Chromium, limited to one desktop core and stopped for part of every 20 ms. The data is synthetic, and **this is not a phone test**.

| Share of one core | Start | First answer | Answer, 20 signs: median (95th percentile) | Answer, 500 signs | Load 500 signs × 5 |
| --- | --- | --- | --- | --- | --- |
| Whole core | 1.4 s | 0.2 s | 29 ms (38) | 29 ms (39) | 0.4 s |
| 1/2 | 3.6 s | 0.5 s | 71 ms (91) | 69 ms (109) | 1.0 s |
| 1/4 | 5.9 s | 0.7 s | 132 ms (202) | 116 ms (153) | 1.8 s |
| 1/8 | 9.7 s | 1.5 s | 190 ms (296) | 189 ms (296) | 2.9 s |

- **The number of signs hardly matters.** V3.1 takes nearly all the time. Comparing with 500 signs takes about 1 ms.
- **The page stays responsive.** Its longest pause was 160 ms, on an eighth of a core.
- **Memory.** The worker adds about 179 MB to the browser. After 1,500 answers it had grown by 6 MB, and after 25 restarts it was back to 59 MB above the start.
- **Storage.** 500 signs with 10 examples each take 34 MB and load in 1.1 s on a full core.
- **Without the embedding,** 500 signs with 10 examples take 214 ms to compare, so landmark-only matching suits small vocabularies.
- **A smaller runtime.** Adapt's worker now uses the plain WebAssembly build of ONNX Runtime. Outputs are identical on 60 recordings. In a separate comparison memory fell from about 307 to 148 MB, time per run from 84 to 49 ms, and the download from 23.8 to 11.9 MB.

These times leave out hand tracking, which is the larger cost (86 to 107 ms a frame without a graphics card). Adapt can't make that faster.

## Live tracking

See the [handoff document](handoff/TRACKING.md).

## Limits

- **Recordings.** All ASL results come from PopSign: portrait phone videos of isolated signs, made for a game. None of this shows how Adapt does with fluent conversation, other cameras or other sign languages.
- **People.** There are few signers, so the intervals are wide.
- **Unknown signs.** "Unknown" means single signs from the same recordings. Other movements, such as scratching or talking with the hands, are not in the data.

## Is it ready?

**Not for general release. Keep it off by default.** It is ready for a small opt-in trial with people who sign and know it is experimental.

- **For:** on people it had never seen, it beats V3.1 alone, the original panel and sprint 3 on right and wrong answers for taught signs, with three examples each. Every word is still confirmed by the user, and everything can be undone.
- **Against:** the unknown-sign target is missed, and by more as the vocabulary grows, teaching signs costs about 3 points on other general words, similar signs are suggested correctly less than half the time, and four or six people are too few to rely on. Live tracking loses more signs than these recordings show. Nobody has tested it on a phone or with fluent signers.

Until that is solved, a trial should stay at about 25 signs per person.

Before a release:

1. A live trial with signers, on their own phones and computers.
2. A review of the wording and workflow by fluent signers.
3. The landscape tracking fix from the [handoff](handoff/TRACKING.md), measured by the team that owns tracking.
4. A better decision for large vocabularies and for signs with more than three examples, tested on new people.
