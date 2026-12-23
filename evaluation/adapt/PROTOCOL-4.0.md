# Adapt 4.0 protocol

Written and committed before any recording of the two independent cohorts was scored. Changes after that are listed at the end, with reasons.

## Question

Can Adapt keep its gain on taught signs when a person teaches 100, 250 or 500 signs, without suggesting wrong words for signs nobody taught it?

## Cohorts

Built by `build_cohort_4.py` without looking at any model output. Counts and file hashes are in `cohort-4.json`.

| Cohort | Who | Seen by V3.1's network? | Seen by Adapt? | Use |
| --- | --- | --- | --- | --- |
| `dev4` | 18 PopSign signers, 167 to 437 taught signs each | No | Yes, all of them. Includes the sprint 3 and 3.1 test signers, which are now exposed | Research, fitting, choosing |
| `aslc` | 8 ASL Citizen signers on home webcams, 205 to 384 signs, **one** example each | **No** | **No** | Independent test A, scored once |
| `new` | 8 PopSign training signers, 275 to 525 signs, three examples each | **Yes**: one recording of each sign. That recording is left out | **No** | Independent test B, scored once |

- **Test A** is the clean test of new people, and the only one with another kind of camera. It has one example per sign, because ASL Citizen has two takes at most.
- **Test B** is the only source with 500 signs from one person. The network has met these people, so absolute numbers may flatter every system that uses it. We report how much better V3.1 alone does on them than on `dev4`. Comparisons between systems on the same signers stay fair, and so do signs V3.1 was never trained on.
- ASL Citizen is used for evaluation only, as in the V3 reports. Nothing is fitted on it, and only totals are published.

## Trials

- **Sizes:** 10, 25, 50, 100, 250 and 500 taught signs, drawn at random from all the signs a person has enough recordings of. Draws per signer: 6, 5, 4, 3, 2, 1. A signer takes part in a size if they have at least 90 % of it.
- **Examples:** the earliest recordings. Every test was recorded after its examples (`new`, `dev4`), or is the other take (`aslc`).
- **Taught:** the test recordings of the taught signs.
- **Unknown:** signs neither V3.1 nor the user's vocabulary contains.
- **Other known words:** words V3.1 knows that were not taught in that draw, at most 150 per draw.

## Systems

V3.1 alone, Adapt 3.1 (PR #74, commit `1d5b9f4`), and Adapt 4.0, all on the same trials.

## Measures

Each is a mean over signers. Intervals (95 %) resample signers and, within signers, signs.

| Measure | Target |
| --- | --- |
| Taught: right word suggested | at least 80 % |
| Taught: wrong word suggested | below 2 % |
| Unknown: wrong word suggested, 100 signs | below 7 % |
| Unknown: wrong word suggested, 250 signs | below 10 % |
| Unknown: question asked, though no right answer exists | below 10 % |
| Worst signer | better than with 3.1 |

Also reported: questions on taught signs, other known words (right and wrong), similar signs, each signer, and V3.1's own rate on unknown signs, which Adapt inherits unless it holds a word back.

The targets apply to each size separately. A target counts as met only for the size, cohort and number of examples it was measured with, and its interval is always given. **Fewer answers is not an improvement:** no result is reported without the share of taught signs answered.

## Order of work

1. Research on `dev4`, always scoring a signer with everything fitted on the others.
2. Freeze code and numbers in a commit that names itself as the freeze.
3. Score `aslc` and `new` once with the frozen version. No change to the method afterwards. A bug that makes the scoring itself wrong may be fixed, and is listed below.

Synthetic data is used only for speed, memory, storage and migration tests, and is labelled as such.

## Changes after registration

All of these were made before any recording of `aslc` or `new` was scored.

- **Fewer development recordings.** 18,420 usable recordings of the 23,678 planned for `dev4`, from all 18 signers. Processing the rest would have delayed the independent tests. Nine signers have enough signs for 100 and 250.
- **How careful to be** was chosen on `dev4` by a rule written into `v4/limits.py` before the last fit: the highest limit at which at least as many taught signs are right as with 3.1 at 10, 25 and 50 signs, and at most 3 points fewer at 100. It gives 0.60. The rule puts no floor under 250 signs, where 4.0 gets clearly fewer taught signs right than 3.1 on `dev4`.
- **Similar signs** are defined in `v4/score.py`: two taught signs whose averages are at least 0.6 alike in Adapt's matching space. Results are also given without the 16 pairs in `v4/twins.json`, which were found on `dev4`. Headline numbers always include them.
- **A failed first extraction of `aslc`.** The extractor looked for the files in the wrong archive, so all 5,448 failed without producing data. The address was corrected and the run repeated. The list of recordings is unchanged.
- **One comparison added, after the freeze and before any scoring.** On `dev4`, much of the difference between 4.0 and 3.1 comes from 4.0 being more careful, not from it telling signs apart better. `v4/curve.py` therefore also compares the two at the same share of taught signs right. It describes the methods and chooses nothing. `benchmark-4.ts` was extended to write what it needs, and the headline scores on `dev4` stayed identical to the byte.

## Revision after test A: Adapt 4.1

Test A was scored once with the frozen 4.0 (`55018db`). Its result stands and is reported as it came out. It was worse than on `dev4`: at the same coverage, 4.0 gave more wrong words for unknown signs than 3.1.

**Suspected cause.** 83 % of the signs taught in test A are ones V3.1 has no word for, against about 6 % in `dev4`. The decision was fitted almost only on taught signs V3.1 knows. It learned to count "V3.1 does not agree" against a personal sign, even when V3.1 has no word it could agree with. `dev4` shows the same weakness on its few such signs.

**What happens now**, written down before the revision was developed:

1. Version 4.1 is developed on `dev4` only. To get vocabularies of mostly new signs, taught words are hidden from V3.1's vocabulary at random. No recording of test A, B or C is used for fitting or choosing.
2. Test A is exposed: it prompted the revision. Results of 4.1 on it are not independent, and are labelled so if given.
3. **Test C** is new: all 14 remaining ASL Citizen signers with at least 100 repeated signs (`cohort-4.1.json`), 8,400 recordings, one example per sign, built by the rule of test A. No version of Adapt has used them.
4. Whether 4.1 replaces 4.0 is decided on `dev4`, before C or B is scored.
5. C and B are then scored once, with V3.1 alone, 3.1, the frozen 4.0 and 4.1 on the same trials. Main measures and targets stay the same, and so does the comparison at equal coverage.
6. B has only 48 taught signs that are new to V3.1, out of 3,190. It says how 4.1 does with words V3.1 knows, and with 500 signs. C says how it does with new signs.

### What 4.1 is, decided on `dev4` before C and B were scored

- **Three new inputs to the decision:** whether V3.1 has a word for the sign, alone and combined with V3.1's confidence and its unknown score.
- **Fitted on vocabularies with 0, 50 and 90 % of the taught words hidden** from V3.1 (`v4/trials.py`, `fit41.py`), each counting the same. A hidden word gets the "unknown" score V3.1 gives to signs it really does not know. Hidden words still have somewhat clearer embeddings than truly new signs (median similarity 0.84 against 0.75), because V3.1 was trained on them. So this flatters all versions on new signs.
- **The simulation shows the fault of 4.0 without test A.** One example, 90 % hidden, 100 signs, 12 % of unknown signs wrong: 52 % of taught signs right with 3.1, 48 % with 4.0, 56 % with 4.1. At 250 signs: 43, 27 and 46 %.
- **Limit for suggesting: 0.55,** from the rule used for 4.0, applied to every share of hidden words with three examples.
- **It replaces 4.0** because on `dev4` it is about as good for words V3.1 knows, and better for signs it does not.
- The matching space, the general word as an example, the same-movement rule and the numbers for other languages are those of 4.0.
- The list of frequent wrong suggestions in `v4/score.py` had included right answers. Only that list was affected.

