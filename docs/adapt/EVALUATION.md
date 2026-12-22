# SignRelay Adapt: evaluation

<!-- HELDOUT -->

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

<!-- CHECKS -->

The limits come from development recordings. The two closest genuine recordings of one sign were 0.066 apart, so 0.033 counts as the same recording.

## Limits

- **Few signers, one app.** All ASL results come from PopSign players signing single words to a phone. Conversation, other cameras and other people will differ.
- **Not a live-camera accuracy claim.** Recordings were replayed through the app's landmark models. A small browser demonstration works, but nobody has tested this live.
- **Personal signs are stand-ins.** Real name signs and home gestures were not available. Words V3.1 does not know took their place.
- **V3.1 had met some of those words** as examples of "unknown". Results for words it never saw at all are reported separately above.
- **Corrections were simulated** by a user who always gives the right word. Wrong corrections make a sign worse until they are undone.
- **No fluent signer has reviewed** the wording or the workflow yet.
