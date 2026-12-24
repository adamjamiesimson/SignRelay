# Sprint 10: SignRelay V4.1

24 December 2026. Branch `sprint/signrelay-v4-1`, built on [PR 80](https://github.com/adamjamiesimson/SignRelay/pull/80), whose files and results are unchanged.
Nothing here is live: the UI, Adapt and the production model are untouched.

## Recommendation

**Do not ship V4.1 for general recognition.** It fails one clause of the rule that was fixed before training: it reacted once to ordinary movement, where the Sprint 2
engine never did. It also accepts more unknown webcam signs. Keep the current engine.

**Do use `v4.1-l1` as the new base for distributable work,** in place of V4 L. It recognises more signs than any earlier model that may be distributed, on every
test set. It is also worth trying in Adapt.

All five recognition targets were missed.

## The rule

Final test on recordings no evaluation had scored, opened once after [the freeze](FREEZE.json) was committed. Live recognition worker. Differences in points with 95 % intervals over people.

| Clause ([protocol](PROTOCOL.md)) | Result | |
| --- | --- | --- |
| 1. Webcam: more right suggestions than Sprint 2 (S2) | 31.2 → 33.9 %: **+2.8 (1.1 to 4.5)** | Pass |
| 2. Phone: right suggestions at most 1 point lower | 48.9 → 51.3 %: +2.4 (−0.9 to 6.2) | Pass, barely: the limit is −1 |
| 3a. Total false activations do not rise | 170 → 168 | Pass |
| 3b. Accepted ordinary movement does not rise | 0 → 1 in 7 minutes | **Fail** |
| 4. Under 10 MB and 30 ms | 8.5 MB, 21 ms | Pass |

One event cannot show that V4.1 is truly worse with ordinary movement. But the clause is as written, and the unknown webcam signs below point the same way.

## Targets

| Target | V4 L | V4.1 L | Met? |
| --- | --- | --- | --- |
| Right suggestions, unfamiliar webcam people ≥ 45 % | 31.1 % | 33.9 % | **No** |
| Right suggestions, web recordings (WLASL) ≥ 35 % | 24.2 % | 28.1 % | **No** |
| Right suggestions, PopSign ≥ 55 % | 49.8 % | 51.3 % | **No** |
| Two-handed errors −25 % (webcam, best guess) | 51.5 % | 42.2 % (−18 %) | **No** |
| False activations −25 % | 157 | 168 (+7 %) | **No** |
| Ordinary movement: no material regression | 0 | 1 | **Not shown** |
| Model under 10 MB | 6.2 MB | 8.5 MB, plus 2.5 MB of metadata | Yes, for the model file |
| Median inference under 30 ms | 15 ms | 21 ms | Yes |

## Final test

"Unknown" is the share of signs outside the vocabulary that produced a word.

| Live worker | System | Right | Wrong | Unknown | False activations |
| --- | --- | --- | --- | --- | --- |
| **Webcam** `aslc_h5`: 22 people, 1,370 known + 1,000 unknown signs, 100 min | Production | 29.0 % | 2.8 % | 5.1 % | 89 |
| | S2 | 31.2 % | 3.5 % | 5.4 % | 102 |
| | V4 L | 31.1 % | 2.7 % | 6.0 % | 97 |
| | **V4.1 L** | **33.9 %** | **2.3 %** | **7.7 %** | 109 |
| **Phone** `pop_h5`: 10 people, 1,566 + 113, 70 min | Production | 47.5 % | 3.7 % | 10.6 % | 70 |
| | S2 | 48.9 % | 3.6 % | 10.6 % | 68 |
| | V4 L | 49.8 % | 2.9 % | 12.4 % | 60 |
| | **V4.1 L** | **51.3 %** | 2.7 % | 14.2 % | 58 |
| Fingerspelling and ordinary movement (repeat), 15 min | S2, V4 L, production | | | | 0 |
| | V4.1 L | | | | 1 |

| V4.1 L against V4 L | Right | Wrong | Unknown | False per minute |
| --- | --- | --- | --- | --- |
| Webcam | **+2.9 (1.0 to 4.7)** | −0.4 (−0.9 to 0.3) | **+1.7 (0.8 to 2.5), worse** | **+0.12 (0.02 to 0.24), worse** |
| Phone | +1.5 (−0.5 to 3.3) | −0.3 (−0.6 to 0.1) | +1.8 (0.0 to 6.0) | −0.03 (−0.08 to 0.03) |

| Whole clips, no thresholds | S2 | V4 L | V4.1 L |
| --- | --- | --- | --- |
| Webcam: best guess right | 59.3 % | 57.8 % | **63.8 %** (+4.5 against S2, 2.4 to 6.4) |
| … among the top five | 75.5 % | 76.6 % | **82.0 %** |
| … macro F1 over 301 signs | 0.58 | 0.56 | **0.63** |
| … two-handed / one-handed signs (695 / 675) | 50.8 / 68.1 % | 48.5 / 67.4 % | **57.8 / 69.9 %** |
| Phone: best guess right | 80.3 % | 82.1 % | **83.8 %** (+3.5, 1.2 to 5.8) |
| … top five; macro F1 over 522 signs | 96.7 %; 0.79 | 97.1 %; 0.81 | 97.7 %; 0.83 |

## Is V4.1 better, or does it just say more?

Better. With every system allowed the same number of false activations, V4.1 shows more right words. This comparison was planned; its thresholds are read off the test itself, so no product
could reach these exact values.

| Right suggestions when false activations are worth … of the known signs | 3.5 % | 5 % | 10 % |
| --- | --- | --- | --- |
| Webcam: V4 L → V4.1 | 22.3 → 25.0 (+2.7, 1.9 to 3.7) | 26.3 → 28.7 (+2.4, 1.3 to 3.6) | 33.3 → 37.9 (+4.6, 3.1 to 6.1) |
| Phone | 47.2 → 48.2 (+1.0, −0.4 to 2.3) | 52.6 → 56.1 (+3.5, 1.7 to 5.3) | 66.2 → 68.2 (+2.0, 0.7 to 3.6) |
| WLASL (repeat) | 24.9 → 30.5 (+5.7, 4.5 to 7.3) | 28.6 → 35.1 (+6.5, 5.4 to 7.6) | 35.9 → 42.9 (+7.0, 6.1 to 8.4) |

At the same number of words shown (half as many as there are known signs), V4.1 makes 156 false activations on the webcam test and V4 L 178.

## Why it still fails on rejection

1. **The thresholds come from phones.** Only permitted clips may set them, and those hold 251 recordings of 29 unknown signs, all by eight phone users. There V4.1 accepts as many
   unknown signs as V4 L, by construction. On 1,000 unknown webcam signs it accepts more. The final test found this; the smaller development sets had not.
2. **Confidence, not cutting, is the wall.** Of 100 webcam signs V4.1 shows 34 correctly, misreads 35, holds back 29 it had right, and loses 2 to cutting.
   No threshold fitted on the test itself would win back any of the 29 without more false activations.
3. The movement mistake was PENGUIN at 0.92, a sign that is itself a resting-arm movement. V4 R made the same mistake three times.

## Repeats on V4's spent test

They decide nothing, because V4's results on them were known. S2, production and V4 L give exactly the figures published in V4's report.

| | Right: S2 / V4 L / V4.1 | V4.1 against V4 L | Unknown: V4 L → V4.1 |
| --- | --- | --- | --- |
| Webcam, 11 people, 3,284 signs | 31.5 / 32.2 / **35.8 %** | +3.7 (3.0 to 4.4) | 7.1 → 6.8 % |
| WLASL, 70 people, 2,469 signs | 23.7 / 24.2 / **28.1 %** | +3.9 (3.1 to 5.0) | 7.1 → 7.7 % |
| Phone, 10 people, 2,746 signs | 48.0 / 50.4 / **51.1 %** | +0.7 (−1.1 to 3.3) | 10.0 → 8.8 % |
| False activations (V4's rule) | 281 / 254 / **232** | | |

Here unknown signs did not get measurably worse. So the two webcam tests disagree on rejection. The new one is independent, so it is the one that counts.

## What made the difference

[Experiments](EXPERIMENTS.md), all on development data:

1. **More and longer training on permitted clips.** 12,907 more phone clips and more epochs did more than any new idea.
2. **Teaching the second hand.** Phone signers show one hand, so V4 L ignored the other. Each word now gets a second hand that fits it, with shapes from real two-handed signing.
3. **Spanish signing as a side task** (CC BY 4.0). Never labelled as ASL, and removed before export.
4. **Correct depth.** The unit fault reported in PR 77 is real. Fixing it without retraining hurts phones; with retraining it is a small webcam gain. [Geometry](GEOMETRY.md)
5. Not worth it: self-supervised pretraining at this data size, a virtual camera, learned rejection rules, extra UNKNOWN examples from one signer.

## Adapt

In a development test with eight people, V4.1 finds 77 % of taught signs after one example, at 5 % false matches. V4 L finds 73 % and V3.1 65 %. V4.1 against V4 L: +3.8 (0.5 to 6.9)
with one example, no clear difference with three or five. Details and warnings: [ADAPT_HANDOFF.md](ADAPT_HANDOFF.md).

## Continuous signing

Still experimental and off. V4 L's scores separate signs that occur in a real video's gloss from other words only modestly. This was measured on V4 L and R and not repeated
with V4.1. [Diagnosis](CONTINUOUS.md)

## How far to trust this

* **`aslc_h5` is a true test for track L**: 22 people no L network, threshold or design choice had met. But 12 of them have fewer than 40 known signs in it, so the result rests mainly on
  ten people. V3.1 and S2 had been scored on other recordings of these people.
* **It shares its style with the development sets** (same project and website). WLASL comes from elsewhere, and there the gain is at least as large.
* **`pop_h5` has new recordings, not new people.** Its ten signers appear in every earlier test. One of them gives much of the gain (24 → 38 %).
* Design choices saw ASL Citizen development results. No weight, epoch or threshold did. [Eligibility](ELIGIBILITY.md)
* Signs were recorded one at a time and joined into streams. **No live test with deaf or fluent signers has been done.**
* The marks for which words use two hands were not checked by a Deaf signer.

## Speed

Chromium, WebAssembly, one thread, server CPU: 21 ms median (S2 9 ms, V4 L 15 ms), 96 ms at 4× throttling. No phone was measured.
A word appears about 0.6 s after the sign ends in every system. That is the pause the engine waits for, not the model.

## What would move the targets

1. **More PopSign clips: free, permitted and proven.** 182,000 training clips of the right signs are still unused. Adding 12,907 this sprint raised the same network by
   2 to 4 points on phones and webcams, although it trained for fewer rounds. Reading them all takes about 31 hours on this machine, plus longer training. They bring no new people (58) and no second hand.
2. **Consented webcam clips with both hands, including signs outside the vocabulary and ordinary movement,** recorded for SignRelay. This is what thresholds for webcams need, and no
   permitted source has it. V4 R shows what webcam data does: 52 % right suggestions.
3. Your decision on Sem-Lex, whose terms are non-commercial and must be accepted by a person.

## Files

[Protocol](PROTOCOL.md) · [Freeze](FREEZE.json) · [Overlap audit](OVERLAP-AUDIT.md) · [Corpus](CORPUS.md) · [Eligibility](ELIGIBILITY.md) · [Geometry](GEOMETRY.md) · [Experiments](EXPERIMENTS.md) ·
[Loss analysis](GAP-ANALYSIS.md) · [Continuous](CONTINUOUS.md) · [Model card](MODEL-CARD-L.md) · [Adapt handoff](ADAPT_HANDOFF.md) · [Reproduce](REPRODUCE.md) · per person and per sign: `results/`
