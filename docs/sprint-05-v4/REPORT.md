# Sprint 05: SignRelay V4

23 December 2026. Branch `sprint/signrelay-v4`, built on the finished Sprint 2 branch ([PR #75](https://github.com/adamjamiesimson/SignRelay/pull/75)).
Nothing here is live: the UI, Adapt and the production model are unchanged.

## Summary

Two V4 models were trained, frozen and opened once on recordings kept back for this test.

* **R** (`v4.0-r1`) learns from PopSign and from ASL Citizen, webcam clips with both hands. On 11 unfamiliar webcam signers it
  suggests the right word for **52.0 %** of signs. The Sprint 2 engine manages 31.5 %. Wrong words fall from 108 to 19.
* **R cannot be shipped today.** ASL Citizen is licensed for non-commercial research only. Its weights are not in this repository.
* **L** (`v4.0-l1`) learns from openly licensed data only and may be shipped. It is in `engine-v4/models/`. It is slightly better on phone clips (+2.4 points) and
  **no better on webcam signers** (+0.6, within chance). It does not pass the rule set for recommending it.
* **Neither helps with continuous signing.** Over 34 minutes of real continuous ASL, every version suggested nothing.

* **Both look better for personal signs.** In a development test, V4 embeddings recognised taught signs about 10 points more often
  at the same rate of false matches. This holds for L too.

**Recommendation: keep the Sprint 2 engine in production, and seek the rights to two-handed webcam data.** The method works; the
missing part is data we may use.

## Targets

Live recognition worker, Sprint 2 engine (S2) against R. The targets were set before the test.

| Target | S2 | R | L | R meets it? |
| --- | --- | --- | --- | --- |
| Right suggestions, unfamiliar webcam signers ≥ 60 % | 31.5 % | 52.0 % | 32.2 % | **No** |
| Right suggestions, isolated PopSign ≥ 70 % | 48.0 % | 50.5 % | 50.4 % | **No** |
| False activations −30 % (webcam + PopSign + fingerspelling + motion) | 281 | 181 (−36 %) | 254 (−10 %) | Yes |
| Two-handed errors −20 % (webcam, best guess) | 49.6 % | 13.4 % (−73 %) | 47.7 % (−4 %) | Yes |
| One-handed signs no worse (webcam, best guess right) | 68.1 % | 87.7 % | 68.2 % | Yes |
| Browser model under 15 MB | 3.9 MB | 4.3 MB | 6.2 MB | Yes |
| Median inference under 80 ms | 10 ms | 11 ms | 16 ms | Yes |

Against today's **production** build, which makes fewer suggestions than S2, R's cut in false activations is 27 % (247 to 181).

The first two targets fail at the last step, not at recognition. R's best guess is right for 87 % of webcam signs and 81 % of
PopSign signs, but the engine stays silent when it is not sure. Lower thresholds would show more right words and more wrong ones.

## Final test

[Protocol](PROTOCOL.md) and [frozen models](FREEZE.json) were committed first. Differences are in points against S2, with 95 % intervals
over signers. "Unknown" is the share of signs outside the vocabulary that produced a word.

**Live worker**

| Recordings | System | Right | Wrong | Unknown | False per minute |
| --- | --- | --- | --- | --- | --- |
| **Webcam** (ASL Citizen test: 11 signers, 3,284 known + 800 unknown signs) | Production | 29.3 % | 2.9 % | 5.8 % | 0.80 |
| | S2 | 31.5 % | 3.3 % | 7.5 % | 0.96 |
| | **R** | **52.0 %** (+20.5 [19.1, 22.0]) | 0.6 % (−2.7 [−3.0, −2.4]) | 7.8 % (+0.3 [−1.4, 2.0]) | 0.46 |
| | L | 32.2 % (+0.6 [−1.0, 2.3]) | 3.3 % | 7.1 % | 0.93 |
| **Phone** (PopSign: 10 signers, 2,746 + 80) | Production | 47.2 % | 3.5 % | 13.8 % | 0.88 |
| | S2 | 48.0 % | 3.7 % | 13.8 % | 0.93 |
| | **R** | 50.5 % (+2.5 [−1.0, 7.9]) | 3.1 % (−0.6 [−1.3, 0.3]) | 11.3 % | 0.78 |
| | L | 50.4 % (+2.4 [0.7, 5.0]) | 3.0 % (−0.7 [−1.2, −0.1]) | 10.0 % | 0.74 |
| **Web clips** (WLASL: 70 signers, 2,469 + 392) | Production | 21.3 % | 2.3 % | 7.1 % | 0.74 |
| | S2 | 23.7 % | 2.8 % | 8.2 % | 0.88 |
| | **R** | **38.0 %** (+14.3 [11.8, 17.0]) | 1.7 % (−1.0 [−1.8, −0.4]) | 8.7 % | 0.67 |
| | L | 24.2 % (+0.5 [−1.0, 1.9]) | 1.9 % (−0.8 [−1.4, −0.2]) | 7.1 % | 0.67 |

**Best guess on whole clips** (no thresholds)

| Recordings | S2 | R | L |
| --- | --- | --- | --- |
| Webcam | 59.1 % | **87.1 %** | 60.1 % |
| … two-handed / one-handed signs | 50.4 / 68.1 % | 86.6 / 87.7 % | 52.3 / 68.2 % |
| Web clips | 52.2 % | **69.5 %** | 52.9 % |
| … two-handed / one-handed signs | 46.9 / 56.8 % | 74.6 / 65.0 % | 48.6 / 56.7 % |
| Phone (PopSign) | 80.9 % | 81.2 % | 81.4 % |

**Harder conditions, webcam signers**

| Condition | S2 right / wrong | R right / wrong | L right / wrong |
| --- | --- | --- | --- |
| Signer at half size (330 clips, best guess) | 57.6 % | 83.9 % | 57.0 % |
| Dim, noisy camera (330 clips, best guess) | 48.5 % | 76.7 % | 50.0 % |
| 0.7 s camera stall every 5 s (live, 881 signs) | 22.5 / 2.5 % | 37.0 / 0.6 % | 22.4 / 2.5 % |
| At most 8 frames per second (live) | 27.5 / 3.1 % | 50.2 / 0.3 % | 29.1 / 2.5 % |
| Hands lost for 250 ms in every sign (live) | 25.7 / 3.5 % | 43.7 / 0.5 % | 25.8 / 3.4 % |

**Every webcam signer gains with R**: the smallest gain is 17 points, and the weakest signer goes from 21 % to 39 %. On PopSign six
of ten signers gain more than a point and three lose more than one.

## How far to trust these numbers

* **The webcam test shares its style with R's training data.** Different people, but the same project, website and way of
  recording. WLASL comes from somewhere else, and there R gains 14 points rather than 20. **Expect the WLASL figure to be nearer
  to what new users would see.** WLASL labels are English words, so another ASL variant of a word counts as an error for all systems.
* **PopSign is close.** R passes the "no worse" clause by a hair: the lower bound is −0.99 and the limit is −1. Much of its average
  gain comes from one signer (17 % to 41 %).
* The 11 webcam signers were scored once in October for V3.0. No model was trained or tuned on them.
* The ten PopSign signers appear in earlier holdouts with other recordings.
* Signs were recorded one at a time. The streams join them with a one-second rest, at the camera rhythm measured in the app.
* All of this is recorded video. **No live test with deaf or fluent signers has been done.**

## False activations

| Source | Minutes | Production | S2 | R | L |
| --- | --- | --- | --- | --- | --- |
| Webcam: wrong word | 177 | 95 | 108 | **19** | 107 |
| Webcam: unknown sign | | 46 | 60 | 62 | 57 |
| Phone: wrong word | 121 | 95 | 101 | 84 | 82 |
| Phone: unknown sign | | 11 | 11 | 9 | 8 |
| Fingerspelling (240 windows) | 8 | 0 | 0 | 0 | 0 |
| Ordinary motion (235 Slovo clips, seen in earlier sprints) | 7 | 0 | 0 | **5** | 0 |
| A second word for the same sign | | 0 | 1 | 2 | 0 |
| **Total in the rule** | | 247 | 281 | **181** | 254 |
| Web clips: wrong word / unknown sign | 114 | 57 / 28 | 68 / 32 | 43 / 34 | 48 / 28 |

* **R confuses known signs far less, but is no better at refusing unknown ones.** Nearly all of its webcam gain is in wrong words.
  550 signs were held out of training for this measure, and it did not move. This is the main open problem in the model.
* **R reacted to ordinary motion five times** (BELLYBUTTON, PENGUIN three times, DIAPER), four of them with one person, with a confidence of
  0.93 to 0.99. Thresholds cannot remove that. It needs clips of ordinary movement in training. None of the data used here has them
  under a licence that suits both tracks.
* The gain does not come from silence: R makes more suggestions than S2 on every set (53 % of webcam signs get a word; S2 35 %).

## Real continuous signing

100 videos of 2M-Flores-ASL, 34 minutes.

| System | Words found in the video's gloss | Words not in it |
| --- | --- | --- |
| Production, S2, R, L | 0 | 0 |
| S2 with Sprint 2's continuous decoder on (it ships off) | 21 | 48 |

The engine waits for the hands to rest before it answers. In fluent signing they do not. **A better sign model alone does not change
this.** The continuous decoder does answer, but about 7 in 10 of its words are not in the gloss. On constructed streams in Sprint 2
it scored 89 % precision. Real signing is much harder, and leaving it off was right. The gloss has no timing and
is loose, so the true share of right words is somewhat higher.

## What was tried

[ARCHITECTURES.md](ARCHITECTURES.md) has the model comparison, ablations and why Sprint 2's fine-tune failed. In short:

1. **Data beats architecture.** Webcam signers in training add 47 points on webcam top-1. The new networks that trained well differ by about 5.
2. **Reading both hands matters.** Hiding the supporting hand costs 9 points on webcam signers. Extra features for the relation between the
   hands did not measurably help; hand-shape features and V3.1 as a teacher did.
3. **An input fault cost more than any design choice**: hands filed on the wrong side in 4 % of one-handed clips. It is fixed.
4. **A student of three networks beats each of them** and runs as one network of 2.6 M parameters.

## Teaching new signs (Adapt)

Development test, not independent: 8 PopSign validation signers, who also helped choose the V4 models. Each is taught about 40 signs from
their earlier recordings and tested on later ones. The model compares a clip with the average of the examples.

| Examples per sign | V3.1 | S2 | R | L |
| --- | --- | --- | --- | --- |
| Right among the taught signs: 1 / 3 / 5 | 90 / 94 / 96 % | 90 / 95 / 95 % | 92 / 96 / 97 % | 90 / 95 / 96 % |
| **Right while only 5 % of untaught signs get through**: 1 / 3 / 5 | 65 / 79 / 82 % | 66 / 80 / 83 % | **78 / 90 / 92 %** | **73 / 89 / 91 %** |
| Right for signs outside SignRelay's vocabulary: 1 / 3 / 5 | 86 / 91 / 94 % | 84 / 91 / 93 % | 90 / 95 / 99 % | 85 / 93 / 98 % |

**V4 embeddings tell taught from untaught signs better**, with three examples by 11 points for R [5, 18] and **10 points for L [4, 17]**. L may be shipped.
This compares the embeddings alone. Adapt adds landmark matching and its own fitted space, so its gain may be smaller. It must be measured in Adapt, on
other signers, after the refit in [ADAPT-MIGRATION.md](ADAPT-MIGRATION.md). Old and new vectors must never be mixed; the code refuses to.

## Browser speed

Chromium 159, WebAssembly, one thread, 55 webcam clips. "Slowed" uses Chromium's 4× processor throttling as a stand-in for a weak device.

| Model | File | Median / 95th percentile | Slowed: median / 95th percentile |
| --- | --- | --- | --- |
| Production V3.1 (float) | 13.7 MB | 15 / 16 ms | 60 / 62 ms |
| S2 (INT8) | 3.9 MB | 10 / 14 ms | 41 / 44 ms |
| R (INT8) | 4.3 MB | 11 / 12 ms | 49 / 56 ms |
| L (INT8) | 6.2 MB | 16 / 17 ms | 68 / 73 ms |

Prototypes add 1.3 MB (R) and 1.8 MB (L) of JSON. Hand tracking takes far longer than any of these and is unchanged. INT8 and float agree on 98.5 to
99.8 % of best guesses. No phone was tested.

## Recommendation

The rule was fixed before the test.

| Clause | R | L |
| --- | --- | --- |
| 1. Webcam right suggestions rise, interval above zero | Yes: +20.5 [19.1, 22.0] | **No**: +0.6 [−1.0, 2.3] |
| 2. PopSign right suggestions: lower bound above −1 | Yes, barely: −0.99 | Yes: +0.7 |
| 3. False activations do not rise in total | Yes: 281 to 181. Motion rises from 0 to 5 | Yes: 281 to 254 |
| 4. Under 15 MB and 80 ms | Yes | Yes |
| **Technical result** | **Recommended** | Not recommended |
| May it ship? | **No, not without Microsoft's permission** | Yes |

So **no V4 model should go to production now**. In order of value:

1. **Get two-handed webcam data with the right to use it.** Ask Microsoft for commercial terms on ASL Citizen. Or record our own:
   35 signers were enough for this gain. The Sem-Lex authors are a third route, though its listed licence is also non-commercial.
2. If permission comes, **fix the reaction to ordinary motion before release**, and test live with fluent signers.
3. **Continuous signing needs its own model**, trained on real sentences. It is the largest gap that remains.
4. **Try L in Adapt.** For general recognition it is a small gain on phones only. For personal signs it looks clearly better than V3.1, and its
   licence allows shipping. That needs its own test on new signers first.

## Files

| | |
| --- | --- |
| Model cards | [R](MODEL-CARD-R.md), [L](MODEL-CARD-L.md) |
| Data and licences | [DATASETS.md](DATASETS.md) |
| Literature | [RESEARCH.md](RESEARCH.md) |
| Putting a model in the app | [INTEGRATION.md](INTEGRATION.md) |
| Effect on Adapt | [ADAPT-MIGRATION.md](ADAPT-MIGRATION.md) |
| Results, including every PopSign sign | [`results/`](results/) |
| Code | [`engine-v4/`](../../engine-v4/) |

ASL Citizen's sign names and per-sign results are left out, because its licence forbids passing on the data.
