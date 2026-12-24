# Camera geometry and depth

**In short:** the unit error is real. Correcting it without retraining hurts phones. Correcting it *and* retraining is a small gain on webcams and no loss on phones, so V4.1 uses it.

## Is the reported discrepancy real? Yes

[PR 77](https://github.com/adamjamiesimson/SignRelay/pull/77) reports that MediaPipe gives z in image *widths*, while V3.1 and V4 scale x and y by the
*longer side*. Checked here in a different way: the same video frames were padded with black bars to five image shapes, so the hand itself did not change
(`engine-v4/geometry/zscale.py`, six PopSign training clips, 46 to 53 frames per shape).

| Image padded to | Width grows by | Hand z changes by | Pose z changes by | Expected if z is in widths | Expected if z is in longer sides |
| --- | --- | --- | --- | --- | --- |
| 9:16 (taller only) | 1.00 | 1.00 | 0.98 | 1.00 | 0.75 |
| 1:1 | 1.33 | 0.75 | 0.76 | 0.75 | 1.00 |
| 4:3 | 1.78 | 0.55 | 0.59 | 0.56 | 1.00 |
| 16:9 | 2.37 | 0.36 | 0.46 | 0.42 | 0.75 |

So a portrait phone delivers z 1.33 (3:4) to 1.78 (9:16) times too large in relation to x and y. The training phones are a mix of both shapes; laptop webcams have no
error. After z × width / longer side, the median depth range of a hand per palm length is 0.59 (PopSign), 0.56 (SWL-LSE) and 0.64 (ASL Citizen), so the sources agree.
Compared with MediaPipe's own metric hand landmarks, image z is also flattened to about 0.28 of true depth, in every shape. The motion capture is scaled to match.

## Inference only, no retraining

Top guess right, in percent; differences in points with 95 % intervals over people. Two development sets.

| z given to the model | V3.1, phone | V4 L, phone | V3.1, webcam | V4 L, webcam |
| --- | --- | --- | --- | --- |
| as delivered | 81.4 | 82.7 | 59.9 | 63.2 |
| × width / longer side | −3.1 (−5.1 to 0.0) | −2.4 (−3.9 to 0.1) | no change | no change |
| the same, then × 1.33 (as a 3:4 phone) | −1.9 | −1.7 | **+1.7 (0.8 to 2.9)** | **+1.2 (0.1 to 1.9)** |
| × 1.78 (as a 9:16 phone) | −3.2 | −2.6 | +1.5 (0.7 to 3.2) | +1.1 (−0.8 to 2.3) |
| depth per palm forced to the training median | −5.1 | −4.2 | −1.2 | +1.0 |
| 0 (no depth) | −16.0 | −11.5 | −8.9 | −7.1 |
| sign flipped (control) | −41.8 | −35.0 | −20.2 | −18.1 |

- **Depth matters.** Removing it costs 7 to 16 points, so a depth-free model is not a shortcut.
- The networks learned the phones' unit. Giving webcams that unit wins 1 to 2 points. It explains only a small part of the 20-point gap to phones.
- It must not be applied to phones, so an inference-only fix would need to know the camera. It is **not adopted** for V3.1 or V4.

## Retrained

Same network (2.1 M parameters), same clips, same 12 epochs, one seed each; only z differs. Scored on the live worker's own cuts. Differences in points against
"as delivered", with 95 % intervals over people.

| Retrained with | Measure | Phone (8 people) | Webcam A (5 people) | Webcam B (12 people) |
| --- | --- | --- | --- | --- |
| z × width / longer side | best guess right | −0.1 (−1.1 to 0.8) | +0.5 (−1.3 to 2.2) | **+1.8 (0.7 to 3.0)** |
| | right at 5 % false activations | −0.6 (−1.3 to 0.1) | **+4.2 (2.6 to 5.5)** | +0.3 (−0.8 to 1.3) |
| no depth at all | best guess right | **−2.0 (−3.0 to −0.7)** | 0.0 (−3.7 to 4.5) | +0.8 (−0.6 to 2.2) |
| | right at 5 % false activations | **−1.5 (−2.4 to −0.6)** | +2.1 (0.6 to 4.2) | −1.4 (−3.0 to −0.2) |

- **Adopted for V4.1**, on the evidence of two webcam sets and a neutral phone set. The gain is small, and one seed per arm cannot separate it fully from training noise.
- A retrained network without depth loses 2 points on phones and nothing clear on webcams. Depth is worth keeping but is not what limits webcams.
- A virtual camera that turns the signer up to 23° sideways and 14° up or down and changes hand size did not help: −1.9 (−5.1 to 0.2) and −0.3 (−1.7 to 1.0) on webcams.

## What the other proposals became

| Proposal | Outcome |
| --- | --- |
| Palm-relative hands, relative joint geometry, scale-free motion | Already how V4 describes a hand: joints relative to the wrist and hand size, bone directions, speeds in shoulder widths |
| Depth per palm forced to one value | Tested without retraining only: −4 to −5 points on phones |
| Explicit depth confidence | Not possible from MediaPipe's image landmarks: they carry no confidence for z. Not tested |
| MediaPipe's metric "world" landmarks | Would remove the unit problem at the source, but none of the stored clips has them. Not tested |

## Contract `clip4-3`

Frames are stored exactly as before. The V4.1 runtime asks for the camera's shape (`aspectOf(width, height)`) and converts z itself; without the shape it refuses
to run. `clip4-2` models keep working. V3.1 and V4 must **not** be given converted z. Python and JavaScript agree (see the report).
