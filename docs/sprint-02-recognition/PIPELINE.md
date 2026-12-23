# From camera to word: the ASL recognition path

Production default at the start of this sprint: commit `345a94d`, ASL workspace, Engine V3.1 Strict (523 signs).
Engine 1 (hand-written rules plus the ASL-2000 TGCN) runs only when `useAslV3` is false.
Steps marked **S02** changed in this sprint.

| # | Step | Where | Details |
|---|---|---|---|
| 1 | Camera frame | `components/translator-experience.tsx` | `<video>`; at most 15 analysed frames per second, newest frame wins |
| 2 | Landmarks | `lib/asl-v3-tracker*`, `workers/asl-v3-tracker.worker.ts` | MediaPipe hands every frame; pose every second frame in a helper worker when there are at least 4 cores; face every 400 ms (display only) |
| 3 | Features | `engine-v3/web/preprocess.mjs: gatherFrame` | 86 points x 3. Slot 0 = the hand MediaPipe calls "Left", slot 1 = "Right". Pose points need visibility of at least 0.5. The model ignores the face |
| 4 | To the recognizer | `lib/recognition-session.ts` | One frame in flight, one replaceable latest frame, restart on a fault, output of old sessions dropped |
| 4b | Signing hand **S02** | `engine-v3/web/hands.mjs` | The model was trained on one-handed signing. If two hands are visible, each is followed by position and only the one that moves most is given to the model (applied in 7a and 7b) |
| 5 | Gap check **S02** | `workers/recognition.worker.ts` | A pause in the frames longer than 750 ms (was about 240 ms) discards the movement in progress |
| 6 | Movement | `lib/asl-v31-segmenter.ts`; with continuous decoding on, `AslPhraseSegmenter` **S02** | Opens when a wrist is above mid-torso; ends after 500 ms without one. With continuous decoding: up to 2.4 s = isolated sign; longer, or two signs already found = phrase |
| 7a | Isolated sign | `lib/asl-v31-runtime.ts: recognizeAslV31` | Whole movement ±600 ms, on a 15 Hz grid, trimmed to the hands, at most 48 frames. Weights are INT8 since **S02**; `ASL_V31_MODEL_FILE` switches back to float |
| 7b | Phrase **S02**, opt-in | `scoreAslV31Windows`, `AslPhraseDecoder` | Overlapping windows every 267 ms, scored in one batch; the best non-overlapping windows become signs |
| 8 | Queue | `workers/recognition.worker.ts` | One inference at a time. Isolated signs: FIFO of 5, 2.5 s expiry (December branch). Windows: 2 batches, oldest dropped |
| 9 | Decision | `engine-v3/web/decision.mjs`, policy JSON | Unknown score, calibrated top-1 probability, similarity to the class prototype |
| 10 | Suggestion | `suggestion` message | The page holds **one** suggestion; the user taps *Add to transcript*. Nothing is added or spoken automatically |

Continuous decoding is off by default (`ASL_CONTINUOUS_DEFAULT = false`); a page turns it on with `aslContinuous: true`. If window scoring needs more than half of real time, a device scores one window length instead of three. If even that does
not fit, the previous isolated segmenter runs unchanged.

## Interface for the application

All additions are optional; code written for the previous messages keeps working.

* `suggestion` messages may carry `modelVersion`, `candidates` (isolated signs), `continuous`, `startedAt`, `endedAt`
  and `landmarkQuality` (frames and hand frames of an isolated sign).
* `evidence: true` in the `templates` message adds `rejection` messages (status, reason, candidates, landmark quality) and the
  384-value `embedding` on isolated suggestions. Both stay on the device; nothing is uploaded.
* The `templates` message accepts `aslContinuous: boolean` to override the default.
* Diagnostics (`?perf`) also report `continuous`, `phrases`, `phraseBatches`, `phraseBatchesDropped`, `phraseSigns`, and the
  rejection reason of the last isolated sign as before.

**Needed from the page:** it replaces the shown suggestion whenever a new one arrives. In continuous signing words can follow
each other in under a second, so earlier words are lost before the user can add them. The page should append
suggestions with `continuous: true` to the ones already waiting for review. This was left alone because the presentation
components belong to another workstream.
