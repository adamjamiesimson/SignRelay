# Model card: `v4.1-l1` (track L, distributable)

| | |
| --- | --- |
| Status | May be distributed with attribution ([assessment](ELIGIBILITY.md)). **Not recommended for general recognition:** it failed one clause of the sprint's rule. New base for distributable work; worth trying in Adapt |
| Networks | `g-tcn` and `f-tcn` (temporal convolutions, 2.1 M parameters each), `g-v31` (V3.1 fine-tuned), one V3.1 member unchanged. Probabilities averaged |
| File | INT8 ONNX, 8.5 MB, SHA-256 `382cb806f2f76c77c35c1233644dff5fd57dd89bb943c03aef392d38d737a8fc`; `meta.json` 2.5 MB |
| Embedding | Own space, 896 values, id `asl-v4.1-l1:84a3741678b7`. Not comparable with V3.1, V4 L or R |
| Task | One isolated ASL sign from hand and upper-body landmarks, to one of 523 English words or "unknown" |
| Input | `clip4-3`: 48 frames at 15 per second, 55 points, plus `aspect`, the image's width / longer side. No image leaves the device |
| Decision | A word is suggested only if p ≥ 0.85, p(unknown) < 0.1, prototype similarity ≥ 0.75 (temperature 0.9). The person confirms it |
| Tested on | `aslc_h5` and `pop_h5`, opened once on 24 December 2026. [Report](REPORT.md) |
| Training data | PopSign ASL v2.1 (27,714 clips), FSBoard (735 windows), SWL-LSE (6,628 Spanish clips, side task and hand shapes), Studio Galt motion capture (hand shapes), plus the clips V3.1 was trained on. No ASL Citizen or WLASL |
| Attribution | [Full text](../../engine-v4/models/v4.1-l1/ATTRIBUTION.md), required by CC BY 4.0 |
| Speed | 21 ms median, 96 ms at 4× throttling (Chromium, WebAssembly, one thread, server CPU). Phones not measured |

## Results

| People never seen in training | Right suggestions | Wrong | Unknown signs accepted | Best guess right |
| --- | --- | --- | --- | --- |
| Webcam (22 people, 1,370 + 1,000 signs) | 33.9 % | 2.3 % | 7.7 % | 63.8 % |
| Phone (10 people, 1,566 + 113; people reused from earlier tests) | 51.3 % | 2.7 % | 14.2 % | 83.8 % |
| Web clips (WLASL, 70 people, 2,469 + 392; repeat of a spent test) | 28.1 % | 1.6 % | 7.7 % | 59.4 % |

## Limits

* On webcams it accepts more unknown signs than V4 L (7.7 against 6.0 %). Its thresholds were set on phone clips.
* It reacted once to 7 minutes of ordinary movement (PENGUIN, 0.92).
* 35 of 100 webcam signs are misread and 29 are recognised but held back.
* Two-handed signs remain harder: 57.8 % best guess right, against 69.9 % for one-handed signs. Their second hand is mostly synthetic in training.
* It needs the camera's shape. Without it the runtime refuses to answer.
* Isolated signs only. It is not a continuous sign language recogniser.
* Age, skin tone, dialect and disability were not recorded in these sets, so fairness across them is **unknown**.
* Not for medical, legal or emergency communication.
