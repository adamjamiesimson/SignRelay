# Putting a V4 model into the app

Nothing in this sprint changes what users see. V4 lives in `engine-v4/`; the app still runs the Sprint 2 engine. These are the steps
for whoever integrates it, in the order that keeps every step reversible.

## What changes, and what does not

| Part | V4 |
| --- | --- |
| Camera, MediaPipe hand and pose tracking, 15 Hz resampling | unchanged |
| When a sign starts and ends (`asl-v31-segmenter.ts`) | unchanged |
| The second hand | **kept** when MediaPipe gives both hands the same label (`gatherFrame4`) |
| Input step | `prepareClip4` replaces `prepareClip(signingHand(clip))`: 55 points instead of 86, both hands |
| Model file, prototypes, thresholds | V4's own. Never mix with V3.1's |
| Decision rule (`decision.mjs`) | unchanged code, other numbers |
| Words | the same 523 |
| Continuous decoder (`asl-phrase-decoder.ts`) | stays **off**: its thresholds are fitted to V3.1 scores |
| UI | none |

## Steps

1. **Files.** The L candidate is in `engine-v4/models/v4.0-l1/`. Put `model.onnx`, `meta.json` and `policy.json` under `public/models/asl-v4/` and pin their sizes and SHA-256 in an
   `asl-v4-assets.mjs`, as `asl-v31-assets.mjs` does. **Only a track L model may go there** (see [DATASETS.md](DATASETS.md)).
2. **Tracker.** In `workers/asl-v3-tracker.worker.ts` use `gatherFrame4` for hand frames. V3.1 must not receive the extra hand: it was
   evaluated without it. Either switch the two together, or send which slot was added and let the V3.1 path blank it. The benchmark
   does the latter (`.second` files).
3. **Runtime.** `createV4(ort, files, sha256)` in `engine-v4/web/runtime.mjs` checks the hash, the input contract (`clip4-2`) and
   the prototype size, then runs clips. Wrap it like `asl-v31-runtime.ts`: `withLandmarkInference`, abort signal, warm-up.
4. **Worker.** In `submitV3`, call it in place of `recognizeAslV31`, and post its own `modelVersion`. Keep the phrase recogniser off.
5. **Switch.** Put it behind a build flag that defaults to V3.1. Rolling back is turning the flag off.
6. **Adapt.** Do not ship V4 to users of Adapt before the steps in [ADAPT-MIGRATION.md](ADAPT-MIGRATION.md).

## Checks before release

* `npx vitest run tests/asl-v4-engine.test.ts`
* `parity.py` then `parity.mjs`: Python and browser input must be identical (largest difference 0).
* `engine-v4/bench/run.sh` and `report.py`: the real worker on recorded streams against V3.1.
* `engine-v4/bench/browser.mjs`: inference time in Chromium.
* A live check on real phones and laptops with fluent ASL signers. **No test in this sprint replaces that**: every number comes from
  recordings.
