# Model card: `v4.0-l1` (track L, licence-clean)

| | |
| --- | --- |
| Status | May be shipped with attribution. **Not recommended for general recognition** by the sprint's rule: no measurable webcam gain. Worth testing in Adapt |
| Networks | One V3.1 member unchanged, V3.1 fine-tuned (last epoch), `l-tcn` (temporal convolutions, 2.1 M parameters), probabilities averaged |
| File | INT8 ONNX, 6.2 MB, SHA-256 `7027be80cedb1d6111b61a9fc85464d8a8216a44c1339c56019278c9d0fe437f` |
| Embedding | Own space, 640 values, id in `meta.json`. Not comparable with V3.1 or R |
| Task | One isolated ASL sign from hand and upper-body landmarks, to one of 523 English words or "unknown" |
| Input | `clip4-2`: 48 frames at 15 per second, 55 points, from MediaPipe hands and pose. No image leaves the device |
| Decision | A word is suggested only above the frozen thresholds in `policy.json`; the person confirms it |
| Tested on | Holdout-4, opened once on 23 December 2026. [Report](REPORT.md) |
| Training data | PopSign ASL v2.1 and FSBoard, CC BY 4.0: 15,542 clips, plus the clips V3.1 was trained on |
| Attribution | PopSign ASL v2.1 (Starner et al., Georgia Tech and the Deaf Professional Arts Network) and FSBoard (Google), CC BY 4.0. [Full text](../../engine-v4/models/v4.0-l1/ATTRIBUTION.md) |

**What "licence-clean" covers.** No ASL Citizen clip trained this model, chose its epochs or set its thresholds. The general design, such as
the network type, the input and which networks to combine, was chosen on development results that include ASL Citizen validation signers.

## Results

| Signers never seen in training | Right suggestions | Wrong | Best guess right |
| --- | --- | --- | --- |
| Phone (PopSign, 10 signers) | 50.4 % | 3.0 % | 81.4 % |
| Webcam (ASL Citizen test, 11 signers) | 32.2 % | 3.3 % | 60.1 % |
| Web clips (WLASL, 70 signers) | 24.2 % | 1.9 % | 52.9 % |

## Limits

* Every training clip shows one hand; the second is imitated. On two-handed webcam signs its best guess is right for 52 %.
* It accepts 7 to 10 % of signs it does not know.
* It says nothing in fluent continuous signing, because the engine waits for a pause.
* Signer age, skin tone, dialect and disability were not recorded in these sets, so fairness across them is **unknown**.
* Not for medical, legal or emergency communication.
