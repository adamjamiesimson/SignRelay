# SignRelay Adapt: evaluation

With three examples per sign, new signers saw the right word suggested **67 % of the time, up from 26 %** with SignRelay's general model alone. Wrong suggestions fell from 6.4 % to 2.5 %. The cost is on signs that neither side knows, where wrong suggestions rose from 4 % to 13 %.

This is replayed-recording evidence from six signers. It is not live-camera accuracy.

## Results on six held-out signers

**Suggested** means one word is shown for the user to confirm. **Offered** means the right word is one of the choices.

### Signs the user taught

| Examples per sign | General V3.1 alone | Personal alone | **Combined** | Combined: also offered | Combined: wrong |
| --- | --- | --- | --- | --- | --- |
| 1 | 25.9 % | 53.2 % | **62.7 %** (51 to 72) | 22.8 % | 4.2 % |
| 3 | 25.9 % | 62.5 % | **67.3 %** (56 to 76) | 23.6 % | 2.5 % |
| 5 | 25.9 % | 66.0 % | **68.8 %** (59 to 77) | 23.5 % | 2.1 % |
| 10 | 25.9 % | 69.5 % | **69.8 %** (59 to 78) | 22.5 % | 2.5 % |

Brackets are 95 % intervals. Most of the gain comes from the first three examples. Signers differ a lot: with three examples, the lowest was 41 % and the highest 80 %, but every signer improved on their general result.

With three examples:

| | General alone | Today's panel with V3.1 | Combined | Combined: also offered |
| --- | --- | --- | --- | --- |
| Words V3.1 knows | 36.9 % | 41.0 % | **76.1 %** | 14.9 % |
| Signs V3.1 does not know | 0 % | 16.8 % | **46.7 %** | 44.3 % |
| Of those, words V3.1 never met in any form | 0 % | 24.1 % | **34.9 %** | 57.7 % |
| Pairs V3.1 confuses | 29.6 % | 31.6 % | **67.1 %** | 19.8 % |
| Tested on a different day | 27.5 % | 35.7 % | **65.3 %** | 24.5 % |

For signs V3.1 does not know, personal matching alone suggests the right one slightly more often (53.6 %) than the combination (46.7 %). V3.1 sometimes accepts a wrong word for these signs, and Adapt then asks the user instead of overruling it.

Confusable pairs remain the weakest point for wrong answers: 6.6 %, against 2.5 % for all taught signs.

### Signs the user did not teach

Three examples per taught sign, about 20 taught signs.

| | General alone | Today's panel with V3.1 | Combined |
| --- | --- | --- | --- |
| **Other words V3.1 knows:** right | 45.8 % | 41.3 % | 44.9 % |
| wrong | 2.5 % | 9.7 % | 2.5 % |
| **Signs nobody taught either system:** wrong word suggested | 4.2 % | 10.5 % | **13.0 %** |
| choice shown, right word not in it | 0 % | 0 % | **30.1 %** |

- **Unrelated vocabulary is almost untouched.** Of 720 tests, 7 right answers became a choice. The right word was still offered every time, and none became wrong.
- **Unknown signs got worse.** Adapt suggests a wrong personal sign for 7.6 % of them, against 2.8 to 4.4 % on development signers. It asks a pointless question for another 30 %. This is the main reason that users must confirm every word. We did not retune after seeing it, because that would use up the held-out signers.

### Learning from corrections

Each user started with one example per sign, then used the app 1,071 times in total and approved 234 corrections (about 39 per user).

| | Before | After |
| --- | --- | --- |
| Right word suggested | 61.4 % | **67.8 %** |
| Also offered | 23.0 % | 24.7 % |
| Wrong word suggested | 4.2 % | 2.0 % |
| Untaught general words: right | 45.0 % | 45.4 % |
| Unknown signs: wrong word suggested | 9.6 % | 11.0 % |

### Another sign language

Slovo, Russian Sign Language: 4 signers, 20 signs each, 80 tests with three examples. V3.1 has never seen this language and nothing was tuned on it. Recording dates are not published, so tests may come from the same session as the examples. Treat this as a hint, not a result.

| Three examples | Closest sign is right | Right suggested | Also offered | Wrong | Untaught sign suggested |
| --- | --- | --- | --- | --- | --- |
| V3.1 embedding | 87.5 % | 48.8 % | 31.3 % | 2.5 % | 2.5 % |
| Landmarks only | 87.5 % | 26.3 % | 38.8 % | 0 % | 0 % |

The embedding picks no better than landmarks here, but it is more often sure enough to suggest.

### Browser demonstration

One development signer, in headless Chrome with the app's real tracker, V3.1 and storage. Hello, Milk and Dance were taught from three recordings each. Then six recordings from the following day were played as a camera.

| Recording | Result |
| --- | --- |
| Hello, 1st | Nothing. The tracker saw no hands |
| Milk, 1st | Nothing. The tracker saw no hands |
| Dance, 1st | Dance suggested |
| Hello, 2nd | Hello suggested |
| Milk, 2nd | "Did you mean Milk?" |
| Dance, 2nd | Dance suggested |

Replaying the reel gave the same results. The two misses happened before Adapt received anything, and we do not know why the live tracker missed them. The benchmark above uses offline tracking, so **it does not include signs the live tracker misses**. An earlier run on a busy computer also failed to recognise Milk.

### Cost

Node 22, one thread, WebAssembly, on a 4-core cloud machine. Phones will be slower and have not been measured.

| | |
| --- | --- |
| V3.1 network, once per sign | 17 ms median, 21 ms at the 95th percentile |
| Matching against 20 / 100 / 500 signs | 0.3 / 0.5 / 1.8 ms |
| Landmark fallback, 20 / 100 / 500 signs | 3.5 / 19 / 193 ms |
| Storage per example | 6.8 KB on average, 13.4 KB at most |
| 20 signs with 5 examples | 0.8 MB stored, about 3 MB of memory |
| 500 signs with 10 examples | 34 MB stored, about 66 MB of memory |

Adapt's worker also loads V3.1 (13.7 MB, usually already in the browser cache). If the app keeps running V3.1 in its own worker, that is a second copy in memory. INTEGRATION.md explains how to use Adapt's result instead.

## How it was measured

[PROTOCOL.md](../../evaluation/adapt/PROTOCOL.md) and every constant were committed before any held-out signer was scored.

- **Recordings.** PopSign ASL v1.0: real phone recordings by Deaf signers. Landmarks were extracted with the same MediaPipe models the app uses, and run through the shipped TypeScript code.
- **Signers.** Four development signers were used for every choice below. Six other signers, never used by V3.1 or by us, were scored once.
- **Teaching and testing.** Examples come from a signer's ten earliest recordings of a word, tests from the three latest, mostly from another day. No tested recording is ever learned.
- **Averages** are per signer, then across signers. Intervals (95 %) come from resampling signers. With six signers they are wide.

## What was tried on development signers

### Learning methods

Share of tests where the closest of about 20 taught signs is the right one.

| Method | 1 example | 3 | 5 | 10 |
| --- | --- | --- | --- | --- |
| Original panel's matcher | 14.3 % | 19.4 % | 23.8 % | 27.9 % |
| New landmark matching (DTW) | 53.6 % | 68.8 % | 73.5 % | 77.9 % |
| V3.1 embedding, nearest example | 90.3 % | 92.1 % | 93.1 % | 95.8 % |
| **V3.1 embedding, average of examples** | **90.3 %** | **93.3 %** | **94.6 %** | **95.4 %** |
| Embedding and landmarks combined | 90.3 % | 93.3 % | 94.6 % | 95.4 % |

The average was kept. It is as accurate as anything else, better at rejecting unrelated signs than the nearest example, and makes undo exact. Landmark matching stays as the fallback.

### Ideas that were dropped

| Idea | Result | Decision |
| --- | --- | --- |
| Calibration session: learn the signer's overall offset from 14 words, apply it to other words | 78.1 % without, 77.5 to 78.1 % with | Dropped. Users are not asked to do it |
| Add landmark distance to the embedding's confidence | No consistent gain (log-loss 0.275 without, 0.287 with) | Dropped |
| Mix V3.1's own prototype into the user's sign | About 1 point at 1 to 3 examples, less rejection at 10 | Dropped |
| Use the number and consistency of examples in the confidence | No consistent gain | Dropped. Shown to the user instead |

**Kept:** measuring hands relative to the shoulders in landmark matching, which adds 4 to 6 points (49.2 to 53.6 % with one example, 63.2 to 68.8 % with three). It removes camera distance, position and body size without any setup. Camera distance and hand size are handled inside V3.1 as well.

**Not tested:** switching the signing hand between teaching and use. Signing speed was not varied on purpose.

### Confidence and decisions

Confidence uses the similarity and the lead over the closest competitor of any kind. It was fitted on vocabularies of 3, 8 and 20 signs so that it also holds for someone's first few signs. Checked by leaving out one signer at a time, predicted and observed rates agree within about 0.1, except around 0.3, where matches are right more often than predicted (0.30 predicted, 0.54 observed).

The suggestion limit made little difference between 0.6 and 0.9. We chose 0.9 because it halved wrong personal suggestions on untaught words (5.3 to 2.7 %).

### Quality checks

How often a genuine recording triggers each check, with three examples already saved. Lower is better, since all of these recordings are real signs.

| Check | Development (560) | Held-out (833) |
| --- | --- | --- |
| Refused: too short, hands lost or not visible | 3.8 % | 1.3 % |
| Warning: looks different from your other examples | 3.0 % | 4.4 % |
| Warning: looks like another sign | 12.1 % | 9.7 % |
| Warning: part of the sign was lost | 0.4 % | 4.0 % |
| Warning: start or end cut off | 14.3 % | 27.0 % |

The cut-off rate reflects PopSign clips, which are often trimmed tightly. In the app, the segmenter keeps the moments before and after a sign. The checks have only been tested on genuine recordings, so how many bad ones they catch is not measured beyond the unit tests.

The limits come from development recordings. The two closest genuine recordings of one sign were 0.066 apart, so 0.033 counts as the same recording.

## Repeat it

The recordings are public. Landmarks and video stay out of the repository. `evaluation/adapt/results/` holds the aggregate numbers.

```bash
python evaluation/adapt/build_cohort.py INDEX.json plans/
SIGNRELAY_MODELS=public/vision/models python evaluation/adapt/extract_landmarks.py plans/plan-eval.json lm-eval
python evaluation/adapt/export_clips.py plans/plan-eval.json lm-eval out/eval
for s in embed benchmark; do sh evaluation/adapt/build.sh $s out; done
node out/embed.mjs out/eval && node out/benchmark.mjs out/eval result.json
python evaluation/adapt/show.py result.json
```

Development choices come from `explore.ts`, `explore.py`, `signals.py`, `vocab_size.py`, `ablate.py`, `fit.py` and `sweep.ts`.

## Limits

- **Few signers, one app.** All ASL results come from PopSign players signing single words to a phone. Conversation, other cameras and other people will differ.
- **Not a live-camera accuracy claim.** Recordings were replayed through the app's landmark models. Nobody has tested this live, and the browser demonstration shows that the live tracker can miss signs the benchmark counts.
- **Personal signs are stand-ins.** Real name signs and home gestures were not available. Words V3.1 does not know took their place.
- **V3.1 had met some of those words** as examples of "unknown". Results for words it never saw at all are reported separately above.
- **Corrections were simulated** by a user who always gives the right word. Wrong corrections make a sign worse until they are undone.
- **No fluent signer has reviewed** the wording or the workflow yet.
