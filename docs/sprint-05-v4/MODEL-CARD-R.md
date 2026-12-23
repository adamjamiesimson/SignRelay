# Model card: `v4.0-r1` (track R, research only)

| | |
| --- | --- |
| Status | **Research only. Not published, not shippable** without Microsoft's permission |
| Networks | `d-tcn` (temporal convolutions, 2.6 M parameters, student of three networks) and `m-v31` (V3.1 fine-tuned, 2.1 M), probabilities averaged |
| File | INT8 ONNX, 4.3 MB, SHA-256 `707fbbadbe0fa4bf15ceec737d9e3a33d7f849affbe7536e82b2467dc73e1861` |
| Embedding | Own space, id in `meta.json`. Not comparable with V3.1 or L |
| Task | One isolated ASL sign from hand and upper-body landmarks, to one of 523 English words or "unknown" |
| Input | `clip4-2`: 48 frames at 15 per second, 55 points, from MediaPipe hands and pose. No image leaves the device |
| Decision | A word is suggested only above the frozen thresholds in `policy.json`; the person confirms it |
| Tested on | Holdout-4, opened once on 23 December 2026. [Report](REPORT.md) |
| Training data | 14,807 PopSign clips and 735 FSBoard clips (CC BY 4.0); 14,227 ASL Citizen *train* clips (Microsoft Research licence: non-commercial research, no redistribution) |

## Results

| Signers never seen in training | Right suggestions | Wrong | Best guess right |
| --- | --- | --- | --- |
| Webcam (ASL Citizen test, 11 signers) | 52.0 % | 0.6 % | 87.1 % |
| Web clips (WLASL, 70 signers) | 38.0 % | 1.7 % | 69.5 % |
| Phone (PopSign, 10 signers) | 50.5 % | 3.1 % | 81.2 % |

## Limits

* **Do not ship, publish or distil it into a shippable model.** That includes choosing or tuning a licence-clean model with it.
* It reacted to ordinary movement five times in seven minutes, with high confidence. S2 did not react.
* It accepts about 8 % of signs it does not know, as S2 does.
* It says nothing in fluent continuous signing, because the engine waits for a pause.
* The webcam test resembles its training data. WLASL is the better guide to new places.
* Best guesses fall from 87 % to 77 % in dim, noisy video.
* Signer age, skin tone, dialect and disability were not recorded in these sets, so fairness across them is **unknown**.
* Not for medical, legal or emergency communication.
