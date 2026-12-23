# From video to landmarks

How `data-engine/signdata/extract.py` (version `signdata-extract-1`) turns a clip into landmarks. Anything that runs a model on this data has to do the same steps. The live tracker is not changed.

## Steps

1. **Read** the video with ffmpeg. Rotation in the file is applied. Nothing is mirrored.
2. **Resample** to 15 frames per second and scale so that the longer side is 480 px, both sides even.
3. **Track** with MediaPipe Tasks 0.10.35 in video mode: Hand Landmarker (two hands) and Pose Landmarker Lite. The code pins both models by SHA-256. The settings are those in `Tracker` in `extract.py`, taken from `engine-v3/pipeline/extract.py`.
4. **Keep every detection** in its original order, with MediaPipe's label and score.
5. **Resolve identity**: decide which detection is the signer's left hand and which the right (below).
6. **Save** one `.npz` per clip, about 25 KB for a 1.6 s clip, and one status line with the summary.

## What is in a file

| Key | Shape | Meaning |
|---|---|---|
| `hands`, `hand_score`, `hand_dropped`, `pose`, `face` | as in engine-v3 | Hands in slots by MediaPipe's own label. `build_cache.py` reads these unchanged. `face` is always missing |
| `obs`, `obs_world` | T, 2, 21, 3 | Every detected hand in image and in metric coordinates |
| `obs_label`, `obs_score` | T, 2 | MediaPipe's label (0 Left, 1 Right, -1 none) and score |
| `pose_world` | T, 33, 3 | Body in metres, centred on the hips |
| `left_right` | T, 2 | Which detection is the signer's left and right hand, or -1 |
| `frame_ok` | T | False if no body was found. The frame stays in place with its time |
| `ts_ms` | T | Time of each frame |

Missing points are NaN, never zero. A hand that rests in view has a position and near-zero speed, so it is not mistaken for a missing one. `signdata.hands.relations` derives wrist speed, distance between the hands, wrist to nose and fingertip to other wrist, all in shoulder widths.

## Which hand is which

MediaPipe's Left/Right label can flip in the middle of a sign. `signdata.hands.identify` finds the cheapest consistent naming over the whole clip from three kinds of evidence: the body model's wrists, where each hand was a moment ago, and the label.

It was measured on 500 motion-capture clips where the true hand is known. The detections were damaged on purpose:

| Damage | Hand frames named wrongly | Clips with any error |
|---|---|---|
| Detection order shuffled | 0.0 % | 0.0 % |
| Plus 30 % wrong labels | 0.03 % | 0.6 % |
| Plus position noise and 10 % lost detections | 0.3 % | 6.6 % |
| Shuffled, 30 % wrong labels, body wrists hidden | 3.4 % | 25.4 % |

These clips are clean motion capture, so real video will do worse. Clips named without the body carry the flag `identity_uncertain`.

MediaPipe sometimes reports one hand twice and misses the other. If both detections sit on one body wrist while the other wrist is clearly elsewhere, the weaker one is set aside for naming. It stays in `obs`.

**For V3.1 and anything that shares its input, use `hands`.** The browser fills its slots by MediaPipe's label. `left_right` helps only if the browser resolves identity in the same way.

## Portrait phones and landscape webcams

MediaPipe gives x and y as shares of width and height, but z in units of image *width*. Scaling x and y to the longer side and leaving z alone makes depth depend on the camera's shape. Measured on Slovo clips from people's own devices:

| | Portrait (898 clips) | Landscape (230 clips) |
|---|---|---|
| Depth range of a hand / hand size, z as delivered | 0.98 | 0.46 |
| The same after multiplying z by width / longer side | 0.53 | 0.46 |
| The same from the metric landmarks | 1.16 | 1.09 |
| Share of hand frames with both hands | 67 % | 33 % |

- V3.1 was trained on portrait phones with z as delivered, so a landscape webcam shows it half the depth it expects.
- A new model should multiply z by width / longer side, in training **and** in the browser. Files keep z as MediaPipe delivers it, and `signdata.extract.load` returns the factor as `z_to_long_side`.
- V3.1's own input must not be changed. It would need retraining.
- The both-hands row also reflects who used which device and which signs they made.

## SWL-LSE

`signdata/swl.py` converts MediaPipe output that the authors published. Three things differ from our own extraction:

- **Body model:** they used MediaPipe's Heavy pose model, SignRelay uses Lite.
- **Image shape:** it was not published. Comparing hand landmarks in the image with the metric ones gives width / height. On 1,140 Slovo clips of known shape this found the right one of five shapes in 98.4 % of cases. In SWL-LSE every session centres on 1.0, so all recordings are treated as square.
- **Frame rate:** it was not published. 30 fps is assumed and every second frame is kept, so speeds are uncertain.

## Motion capture

`signdata/mocap.py` turns the Studio Galt archive into the same format with a virtual camera. These rows have `synthetic: true`.

- Files published as 25 or 30 fps move as far per frame as the 60 fps files, so they are read as 60 fps. That is an inference from the motion. The publisher has not confirmed it. Each row records it in `provenance.timebase`.
- Fingertips and face points are extrapolated. Nothing is hidden and nothing jitters.
- V3.1 named the right sign in its first five guesses for 40 % of 103 name-matched motions (chance is 1 %). Setting depth to zero did not change that, and flipping its sign halved it. Treat synthetic depth as weak evidence.
