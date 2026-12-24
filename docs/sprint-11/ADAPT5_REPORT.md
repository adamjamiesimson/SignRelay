# Adapt 5: does V4 L make personal signs better?

Sprint 11, 24 December 2026. Branch `sprint/adapt-v5`, on top of PR #79. Rules were set beforehand in [PROTOCOL.md](PROTOCOL.md). For adding it to the app, see [INTEGRATION_HANDOFF.md](INTEGRATION_HANDOFF.md).

## Answer

**Yes, but by less than the bar set for replacing Adapt 3.1.** On 22 ASL signers whose recordings neither model was trained on, using V4 L for the user's own signs gets **4.0 points more of them right** [+1.4, +6.7] at the same error rates (25 signs, one example each). The rule, fixed before scoring, asked for at least 5. At 10, 50 and 100 signs the gain is 5.5, 4.9 and 5.2 points.

@@RECOMMENDATION@@

- **It is the model, not the rules.** V3.1 with the same new rules gains nothing at equal error rates (−0.6 points at 25 signs, −2.0 at 100).
- **Most of the gain is on signs made with two hands:** +5.5 points, against +2.1 for one hand (25 signs).
- **PR #80's gain of 10 points** (79 → 90 %) came mostly from ten signs V3.1 had been trained to reject. Without them the difference is 1.8 points.
- **The cost is modest:** 8 MB more to download, about 20 ms more per sign on a desktop core, and about 40 MB more memory.

## Independent ASL result

22 ASL Citizen signers, **one example per sign**, scored once after the code was frozen (commit `7e712c1`). Nobody there recorded enough repeats for three.

**A** is V3.1 with Adapt 3.1's rules, the version recommended today. **F** is V3.1 for general words and V4 L for the user's own signs, with the new rules.

### At the same error rates

F's two limits are moved until as many untaught known words are right, and as many never-met signs get a wrong word, as with A. What is left is recognition, not caution.

| Taught signs | People | A: taught signs right | F: difference | Other way round: wrong words for never-met signs at equal taught signs right |
| --- | --- | --- | --- | --- |
| 5 | 22 | 76.8 % | +4.2 [−0.2, +8.7] | −0.7 [−1.5, 0.0] |
| 10 | 22 | 76.3 % | **+5.5** [+1.6, +9.3] | −1.3 [−2.2, −0.4] |
| **25 (main comparison)** | 22 | 72.7 % | **+4.0** [+1.4, +6.7] | **−2.1** [−3.0, −0.9] |
| 50 | 22 | 69.9 % | **+4.9** [+2.7, +6.9] | −3.0 [−4.0, −1.8] |
| 100 | 22 | 66.1 % | **+5.2** [+3.1, +7.1] | −3.8 [−5.2, −2.3] |
| 250 | 3 | 69.5 % | +3.4 [−0.9, +6.9] | −6.2 [−10.3, +1.5] |

Brackets are 95 % intervals over people and signs. The two test sets agree when scored alone: +3.9 (8 people) and +4.1 (14 people) at 25 signs.

### At each version's own limits

| 25 signs | V3.1, nothing taught | A | B | C | D | E | **F** | G |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| General words from | V3.1 | V3.1 | V3.1 | V4 L | V4 L | V4 L | V3.1 | V3.1 |
| Taught signs matched by | – | V3.1 | V3.1 | V4 L | V4 L | V4 L | **V4 L** | V3.1 |
| Rules | – | 3.1 | 4.2 | 3.1 | 4.2 | 5 | 5 | 5 |
| Taught: right word suggested | 4.9 | 72.7 | 76.3 | 63.2 | 79.3 | 79.3 | **80.5** | 77.5 |
| Taught: right word among the options asked | 0 | 9.1 | 1.2 | 13.5 | 1.1 | 1.6 | 1.1 | 1.8 |
| Taught: wrong word | 5.8 | 1.5 | 2.1 | 0.5 | 1.3 | 1.3 | 1.6 | 2.5 |
| Never met: wrong word | 6.4 | 10.0 | 13.4 | 6.8 | 12.2 | 12.2 | 12.8 | 14.7 |
| Never met: pointless question | 0 | 10.6 | 2.1 | 4.3 | 2.2 | 4.1 | 4.0 | 6.4 |
| Other general words: right | 31.6 | 28.2 | 29.6 | 30.0 | 28.7 | 28.7 | 28.4 | 29.6 |
| Other general words: wrong | 3.0 | 5.4 | 7.7 | 3.3 | 6.8 | 6.8 | 7.4 | 8.5 |
| **Taught right at A's error rates** | | 72.7 | −0.6 | **+3.7** | **+3.4** | **+3.4** | **+4.0** | −0.6 |

All numbers in percent. Every configuration with V4 L is clearly better than A at equal error rates, and none with V3.1 is.

**F's own limits are not a free upgrade.** They give 7.8 points more taught signs right and a third of the pointless questions, but also 2.8 points more wrong words for never-met signs and 2.0 for other general words.

**With a stricter limit, F is better or level on every count at 10 and 25 signs.** Suggesting taught signs from .65 instead of .45 was chosen on development signers, to match A's error rates there. On the test:

| | 10 signs: A | F at .65 | 25 signs: A | F at .65 | 100 signs: A | F at .65 |
| --- | --- | --- | --- | --- | --- | --- |
| Taught: right word suggested | 76.3 | **83.0** | 72.7 | **75.3** | **66.1** | 59.4 |
| Taught: wrong word | 0.8 | 0.5 | 1.5 | 0.9 | 3.1 | 1.4 |
| Never met: wrong word | 8.5 | 8.7 | 10.0 | 9.0 | 14.6 | 9.0 |
| Never met: pointless question | 6.7 | 5.2 | 10.6 | 6.8 | 21.2 | 8.6 |
| Other general words: right | 28.6 | 27.9 | 28.2 | 28.4 | 26.2 | 29.2 |

This was worked out **after** the test had been scored, so it needs confirming, and the frozen code keeps .45. (`v5/strict.py`)

**E needs only one model** and does nearly as well as F. It replaces V3.1 for general words too, which this sprint did not set out to judge.

## Unseen signs in other languages

@@UNSEEN@@

## Large vocabularies

Development signers (PopSign, one-handed, 3 examples). They were used to fit the numbers of every version, so read these as a comparison between sizes, not as accuracy.

| Taught signs | People | Taught right: A | F | Never met, wrong word: A | F | Pointless question: A | F | Taught right at A's error rates |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| 5 | 18 | 90.5 | 98.0 | 14.3 | 16.2 | 3.9 | 5.6 | +2.8 [−1.1, +8.7] |
| 10 | 18 | 90.9 | 96.8 | 14.8 | 16.6 | 4.0 | 6.3 | +3.2 [−1.5, +7.0] |
| 25 | 18 | 86.5 | 93.5 | 15.4 | 20.0 | 6.2 | 6.2 | +1.6 [−4.3, +6.1] |
| 50 | 18 | 82.9 | 87.9 | 16.3 | 18.3 | 9.0 | 7.0 | +2.8 [−1.7, +7.2] |
| 100 | 9 | 86.5 | 87.2 | 22.8 | 22.7 | 14.4 | 8.8 | +1.1 [−1.3, +3.4] |
| 250 | 9 | 77.6 | 73.8 | 27.0 | 22.0 | 22.5 | 3.8 | +1.0 [−2.3, +3.5] |
| 400 | 4 | 75.7 | 67.8 | 34.6 | 23.7 | 21.2 | 3.8 | +1.3 [−3.0, +4.4] |

- **500 signs could not be tested:** no development signer has 500 signs with three examples and a test. PR #79's 500-sign test used people V4 L was trained on.
- **Vocabulary size still costs a lot.** V4 L doesn't change that. From 250 signs on, F says less than A instead of recognising more.
- **Never-met signs** already get a wrong word from V3.1 alone (11–14 % on these people) before anything is taught. Adapt can't get below that without holding back right words too.

**Recommended limit: 25 signs per person for a first trial**, for A and F. At 100 signs, one example each, a third of taught signs get no right suggestion.

## How many examples

The same people, signs and tests, keeping only the first examples (development, F):

| Signs with 10 examples (6 people) | 1 | 3 | 5 | 10 |
| --- | --- | --- | --- | --- |
| 5 taught signs: right | 94.0 | 96.2 | 96.1 | 95.4 |
| 10 taught signs: right | 90.7 | 92.5 | 92.5 | 91.9 |
| 10 taught signs: wrong word | 1.4 | 0.8 | 0.7 | 0.7 |

**Ask for three.** One already works, two more help a little, and beyond three nothing more was gained. (`results/v5/examples.json`)

## Similar signs

2,471 development tests where another sign of the same person looks alike. Which of the two is closer?

| Evidence | Right | Right for the most similar pairs |
| --- | --- | --- |
| V3.1 | 88.1 % | 67.9 % |
| V4 L | 88.5 % | 69.3 % |
| Both | 88.4 % | 69.2 % |
| Finger bend | 62.8 % | 50.5 % |
| Finger spacing and touch | 66.2 % | 54.1 % |
| Palm and pointing direction | 67.5 % | 54.1 % |
| Hand place on the body | 68.3 % | 56.0 % |
| Contact points | 67.9 % | 57.4 % |
| Movement direction | 65.0 % | 51.3 % |
| Path of the hand | 55.2 % | 50.2 % |
| Order in time | 62.6 % | 54.3 % |
| All landmark checks together | 76.5 % | 59.8 % |
| **V4 L, then all landmark checks** | **88.2 %** | **68.7 %** |

- **Checking landmarks after V4 L doesn't help** (−0.4 points [−1.3, +0.5]), so no such stage was built.
- **The pairs that fail are mostly one movement with two names:** BIG/TALL, DEER/MOOSE, WAS/WERE, ALOT/MUCH, GENTLE/SOFT, BREAK/BROKEN. No feature separates them, so Adapt still asks, which is the honest answer. A fluent signer should check the list (`results/v5/similar-signs.json`).
- **On the ASL tests** there was no reliable difference for similar signs: +4.1 [−3.8, +11.5] at 100 signs.
- **Outside ASL, V4 L does separate look-alikes better:** 79.1 % against 72.5 % on 1,433 French Belgian tests (+6.6 [+4.1, +8.8]). Those signs mostly use two hands and are new to both models.
  How the two hands move together gave 59.2 % alone. Adding all landmark checks to V4 L gave +1.1 [−0.3, +2.7], so again no extra stage (`results/v5/similar-signs-lsfb-dev.json`).

## Who has met whom

`evaluation/adapt/v5/audit.py` compares every recording with the training lists of the three models. Full table in [PROTOCOL.md](PROTOCOL.md), counts in `results/v5/exposure.json`.

| Set | V3.1 trained on | V4 L trained on | Used here for |
| --- | --- | --- | --- |
| PopSign development, 18 people | nobody | nobody | Fitting and choosing |
| ASL Citizen tests A and C, 22 people | nobody | nobody | Confirming, once |
| PopSign test B, 8 people | all 8 | **all 8, 3,217 recordings** | **Not used** |
| LSFB development, 13 people | nobody | nobody | Choosing outside ASL |
| LSFB test, 14 people; MINDS, 12 people | nobody | nobody | Confirming outside ASL, once |

- **Tests A and C are a second look.** They were scored for earlier Adapt versions, A was also studied during Adapt 4.2, and 3 people of C helped choose V4. They are independent of both models' training, not of Adapt's history. The version that never influenced anything (C) shows the same gain.
- **They are now used up** for Adapt with V4 L. The next version needs new ASL signers.
- **V4 R was not used** in any comparison, file or build.

## What was built

- **V4 L as a provider** in the browser: pinned files, its own preprocessing, 640 values per sign. Browser code and Python agree on 627 recordings (lowest cosine 0.9998).
- **Seven named configurations.** The default gives exactly PR #74's answers: 0 differences in 74,092 tests.
- **Refitted numbers for V4 L,** development signers only, in one command (`v5/fit5.py`).
- **New rules (Adapt 5):** Adapt 4.2's evidence, with limits that suggest a little earlier and ask when the answer is probably among the options. Outside ASL they are stricter.
- **Safer migration:** progress saved every 1.5 seconds, no reading twice, V3.1 answering meanwhile and whenever V4 L is unavailable.
- **Better re-recording advice:** `VocabularyManager` marks recordings where the tracker lost the second hand, and recordings the current model can't read.

Everything from Adapt 3.1 and 4.2 still works: approval for each correction, undo, warnings before an example harms another sign, questions for look-alikes, backup, deletion. Nothing is learned without the user, and nothing leaves the device.

### Tried and dropped

| Idea | Result on development signers |
| --- | --- |
| V3.1 and V4 L together for taught signs | No better than V4 L alone |
| V4 L as a second opinion on general words | V4 L repeats V3.1's wrong word every time it was checked |
| Landmark check after V4 L | No gain (above) |
| Another matching space for V4 L | None beat the refitted one |
| V4 L with V3.1's numbers | Not possible by design: refused as a mismatch |

## Moving saved signs

`migration-5.ts` runs the real code of PR #74 and PR #79 against the same storage. 20 signs, 60 recordings, 60 tests of one development signer:

| Step | From Adapt 3.1 | From Adapt 4.2 |
| --- | --- | --- |
| In the older app | 57 right | 55 right |
| Upgraded | 56 | 56 |
| Back in the older app | 57 | 55 |
| Upgraded again | 56 | 56 |

Recordings, labels and settings were byte for byte the same after every step. While V4 L was still reading, V3.1 went on matching (57 of 60). In Chromium, 246 recordings moved over several visits, each cut short (6, 30, 150, 246). Full storage, a missing download and a changed file are tested too.

### When the second hand is missing

When the tracker calls both hands "left" or both "right", Adapt's recording keeps only one. On 2,478 French Belgian recordings where the dropped hand was still available:

- **It is common:** 25 % of recordings lost the second hand in more than a tenth of their frames, and 5 % in more than 30 %.
- **It hurts a little:** with the hand put back, V4 L got 61.2 % of the affected signs right instead of 57.7 %, and V3.1 50.5 % instead of 49.8 % (281 tests, too few to be sure).
- **Old and new recordings mix safely:** signs taught without the hand and tested with it did no worse than today.

So stored signs stay valid, and nobody has to start over. The hand can't be recovered from an old recording. Adapt marks a saved recording when one hand is missing that the sign's other
recordings show, and warns during teaching when the hand is gone for more than 30 % of the frames. **Worth fixing at the source:** the tracker could keep the second hand, as V4's own `gatherFrame4` does. That is in
files this sprint did not touch.

## Speed, size and memory

Chromium on one desktop core, and on a quarter of one to imitate a slow device. **Synthetic hands, and not a phone.** (`results/v5/device.json`)

| | V3.1 (A) | V4 L alone (E) | Both (F) |
| --- | --- | --- | --- |
| Model files to download | 14.8 MB | 8.0 MB | 22.8 MB |
| The same, compressed | 13.5 MB | 6.4 MB | 19.9 MB |
| Start | 1.9 s | 2.1 s | 1.8 s, then 0.9 s when the first sign exists |
| Answer, 100 signs | 20 ms | 21 ms | 40 ms |
| Answer, quarter core, 20 signs | 88 ms | 103 ms | 188 ms |
| Reading one saved recording | 19 ms | 21 ms | 21 ms |
| Moving 300 recordings | 5.8 s | 6.3 s | 6.2 s |
| Moving 1,250 recordings | 24 s | 26 s | 26 s |
| Browser memory with 250 signs | 532 MB | 536 MB | 570 MB |

- **Two models can't share work.** They prepare the hands differently from the first step, so F runs both. V4 L is loaded only when there is a sign to compare with.
- **Storage** grows by 2.6 KB per recording for V4 L's embedding, beside about 7 KB for the recording and V3.1's embedding.
- **The default start-up is unchanged.** V4 L is not even part of a public build unless its configuration is chosen.

## Targets

@@TARGETS@@

## Limits

- **One example only** in the independent ASL result. Three examples were confirmed only outside ASL.
- **Isolated signs.** People recorded one sign at a time on request. Real conversation is harder.
- **No phone was tested,** and no Deaf signer has tried this version.
- **The new limits for languages other than ASL** were chosen on French Belgian signs, and only checked on Brazilian and other French Belgian ones.

## Reproduce

```bash
python evaluation/adapt/v5/audit.py                      # who has met whom
python evaluation/adapt/v5/embed.py LM_DIR V31_CACHE OUT # V4 L's embeddings
python evaluation/adapt/v5/fit5.py                       # fitted numbers, written to lib/adapt
sh evaluation/adapt/build.sh benchmark-5 OUT_DIR         # the shipped engine as a benchmark
python evaluation/adapt/v4/plan_trials.py V31_CACHE TRIALS.json 1 5,10,25,50,100,250
node OUT_DIR/benchmark-5.mjs TRIALS.json V4L_CACHE ANSWERS.json
python evaluation/adapt/v5/score5.py TRIALS.json SCORES.json ANSWERS.json
```

Landmarks and embeddings of the signers are not in the repository. ASL Citizen and LSFB-ISOL were used for evaluation only, and only totals are published.
