# Handoff: why live tracking misses signs that offline tracking finds

For the global recognition sprint. Nothing here is applied on the Adapt branch: `workers/asl-v3-tracker.worker.ts`, `lib/asl-v3-tracker.ts` and `engine-v3/` are unchanged. A tested patch is in [landscape-tracking.patch](landscape-tracking.patch).

## Short answer

There are three separate causes. In order of where they first appear:

1. **The camera frame is landscape and the hands become too small for the palm detector.** The detector squeezes the whole frame into a small square. This is what lost Hello and Milk in the demo.
2. **Depth is scaled differently in landscape and portrait frames.** MediaPipe gives depth relative to the image *width*, while `gatherFrame` puts x and y on the scale of the *longer side*. The same sign therefore has 1.3 to 1.8 times less depth in a landscape frame. No hand is lost, but V3.1 recognises fewer signs.
3. **Slow computers skip frames.**

Not causes: the WebAssembly build, CPU or GPU delegate settings, carried-over tracker state, resolution (640 or 960), VIDEO or IMAGE mode, and confidence thresholds down to 0.3. With identical pixels the browser worker and the native reference agree almost frame for frame.

<!-- RESULTS -->

## How to reproduce

```bash
python evaluation/tracking/geometry.py CLIPS_DIR CLIPS.json OUT_PREFIX
```

```bash
node evaluation/tracking/browser.mjs CLIPS_DIR CLIPS.json OUT.json realtime portrait "4:3 640x480" "16:9 1280x720"
```

```bash
git apply docs/adapt/handoff/landscape-tracking.patch
```

`TRACKER=PATH` makes `browser.mjs` measure another build of the worker. The recordings are PopSign videos and stay outside the repository.
