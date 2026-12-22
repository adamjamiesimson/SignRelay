# Handoff: why live tracking misses signs that offline tracking finds

For the global recognition sprint. Nothing here is applied on the Adapt branch: `workers/asl-v3-tracker.worker.ts`, `lib/asl-v3-tracker.ts` and `engine-v3/` are unchanged. A tested patch is in [landscape-tracking.patch](landscape-tracking.patch).

## Short answer

There are three separate causes. In order of where they first appear:

1. **The camera frame is landscape and the hands become too small for the palm detector.** The detector squeezes the whole frame into a small square. This is what lost Hello and Milk in the demo.
2. **Depth is scaled differently in landscape and portrait frames.** MediaPipe gives depth relative to the image *width*, while `gatherFrame` puts x and y on the scale of the *longer side*. The same sign therefore has 1.3 to 1.8 times less depth in a landscape frame. No hand is lost, but V3.1 recognises fewer signs.
3. **Slow computers skip frames.**

Not causes: the WebAssembly build, CPU or GPU delegate settings, carried-over tracker state, resolution (640 or 960), VIDEO or IMAGE mode, and confidence thresholds down to 0.3. With identical pixels the browser worker and the native reference agree almost frame for frame.

## Evidence

### 1 and 2: the shape of the frame

120 PopSign recordings from 8 development signers, placed in frames as a camera of each shape would see the same person. Every frame is tracked (native MediaPipe, 15 per second), so nothing here is caused by speed.

| Frame | Too few hand frames to recognise | V3.1 right |
| --- | --- | --- |
| Portrait, as recorded | 0 % | **51.7 %** |
| 640×480 | 0 % | 45.0 % |
| 1280×720 | 1.7 % | 45.8 % |
| 1280×720, person further away | 3.3 % | 42.5 % |
| 1280×720, square crop for the hands | 0 % | 44.2 % |
| Further away, square crop | 0.8 % | 42.5 % |
| Further away, crop around the body | 0 % | 44.2 % |

A crop brings the hands back but not the recognition. Changing only the depth values does:

| Change | V3.1 right | Lost, gained | Exact paired test |
| --- | --- | --- | --- |
| Portrait, depth scaled as in landscape | 51.7 → 42.5 % | 13, 2 | p = 0.007 |
| 640×480, depth scaled as in portrait | 45.0 → 50.0 % | 2, 8 | p = 0.11 |
| 1280×720 square crop, depth as in portrait | 44.2 → 50.0 % | 3, 10 | p = 0.09 |
| Further away with body crop, depth as in portrait | 44.2 → 50.0 % | 0, 7 | p = 0.02 |

The effect goes the same way in all four comparisons, but 120 recordings can't pin down its size.

The six-clip demo reel overstated cause 1. It happened to contain two sensitive recordings (2 of 6 lost at 640×480). In the larger set, landscape framing loses 0 to 3.3 %.

### 3: real time

30 of the same recordings, played at 30 frames per second through a `<video>` element into the shipped `AslV3Tracker` and the app's segmenter, in Chromium without a graphics card on 4 processor cores (software tracking plus the pose helper).

| | Frames analysed | Sign reached recognition | V3.1 right | V3.1 wrong |
| --- | --- | --- | --- | --- |
| Offline, portrait | 100 % | 100 % | 50.0 % | 0 % |
| Offline, 640×480 | 100 % | 100 % | 33.3 % | 6.7 % |
| Offline, 1280×720 | 100 % | 96.7 % | 36.7 % | 0 % |
| Live, portrait | 70 % | 96.7 % | 36.7 % | 0 % |
| Live, 640×480 | 67 % | 100 % | 33.3 % | 6.7 % |
| Live, 1280×720 | 56 % | 90.0 % | 26.7 % | 0 % |

- **First detection** is about 50 ms later than offline.
- **Hands lost during a sign** for more than 0.14 s: 17 to 20 % of recordings offline, 77 to 80 % live. Most are single skipped frames. The median time to find them again is 0.17 s live.
- **Tracking time** was 86 to 107 ms a frame here, against the 67 ms that 15 frames per second allow. A computer with a graphics card should do much better. We could not measure one.

One recording is 3.3 points in this table, so read it for direction only.

## The patch

For landscape frames, hands are tracked in the middle square of the picture and mapped back. Depth from a square already has the portrait scale, so one change addresses both causes. Pose depth is put on the same scale.

The same 30 recordings live, before and after:

| | Tracking time a frame | Frames analysed | Sign reached recognition | V3.1 right |
| --- | --- | --- | --- | --- |
| 640×480 | 86 → 68 ms | 67 → 80 % | 100 → 100 % | 33.3 → 30.0 % |
| 1280×720 | 107 → 75 ms | 56 → 70 % | 90.0 → 96.7 % | 26.7 → 30.0 % |

Tracking gets clearly faster, because the square has fewer pixels. Fewer signs are lost at 1280×720. **Recognition did not measurably improve:** one more sign right in one shape and one fewer in the other. The offline comparison is the evidence for the depth change, and it needs a larger live test before you rely on it.

## Before you use it

- **Check signs trained on landscape video.** V3.1 also learned from other datasets, which are mostly landscape. PopSign is portrait, and it is all we tested. The depth change could hurt signs that came from the others.
- **Check wide signs.** The square leaves out 12.5 % on each side at 640×480 and 22 % at 1280×720. Everyone here sat in the middle.
- **Browsers without WebGL fail completely.** MediaPipe throws `activeTexture of undefined` and tracking never starts. Our CI met this when its image changed. The app should say so instead of waiting.

## What this means for Adapt

Teaching and recognising with the same camera shape is consistent, so causes 1 and 2 affect Adapt less than V3.1. Signs taught on a phone in portrait and used on a laptop in landscape would be affected by both.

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
