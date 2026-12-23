# Research review and what we took from it

Read on arXiv, 23 December 2026: title and abstract of every paper below. The figures are the authors' own, on their datasets, and
are not comparable with ours: most use full RGB video, large models and a GPU. We take ideas from these papers, not weights.

## Findings, and the experiment each one led to

| Question | What the work says | What we do with it |
| --- | --- | --- |
| Is webcam signing from many people learnable? | [ASL Citizen](https://arxiv.org/abs/2304.05934): 83,399 clips, 2,731 signs, 52 signers; 63 % right first guess for people not in training | Train on its training signers; test on its test signers (track R) |
| How should hands be represented? | [DSLNet](https://arxiv.org/abs/2509.08661): describe hand shape relative to the wrist and movement relative to the face, in separate streams | Shape features in a hand frame, trajectory in a body frame; the `ms` model keeps the streams apart |
| Do skeletons suffice? | [SAM-SLR-v2](https://arxiv.org/abs/2110.06161): skeleton-aware ensemble with several data streams | Graph model `gcn` compared with convolution and attention models |
| Do we need sign linguistics? | [Sem-Lex](https://arxiv.org/abs/2310.00196): aligned with ASL-LEX for handshape and other sound-like features | Not possible without its data; we use the finer ASL Citizen sign names as an auxiliary output instead |
| Same meaning, different sign | [Logos](https://arxiv.org/abs/2505.10481): labelling of similar signs matters; pre-training helps other sign languages | Label rules that separate variants (see DATASETS.md); a separate output for a separate vocabulary |
| Self-supervised pre-training on poses | [SignBERT+](https://arxiv.org/abs/2305.04868), [BEST](https://arxiv.org/abs/2302.05075): rebuild masked hands and body | Masked-landmark pre-training: written, not finished on this machine |
| Self-supervised pre-training on video | [SHuBERT](https://arxiv.org/abs/2411.16765) (about 1,000 h of ASL), [SignRep](https://arxiv.org/abs/2503.08529), [SignDEG](https://arxiv.org/abs/2609.06296), [Uni-Sign](https://arxiv.org/abs/2501.15187) (1,985 h of Chinese Sign Language), [SignCLIP](https://arxiv.org/abs/2407.01264) | Not used: they need video pixels or other pose estimators, and their size does not suit a phone browser |
| One model for all tasks | [OneSign](https://arxiv.org/abs/2609.33090), [SignEcho](https://arxiv.org/abs/2612.20616) | Not used: built around language models. A generator that prefers likely words also conflicts with SignRelay's rule against inventing signs |
| Learning a sign from one example | [One-shot ISLR](https://arxiv.org/abs/2502.20171): an embedding plus nearest-neighbour search | Test V4 embeddings the way Adapt uses them; contrastive loss experiment |
| Better embeddings | [SupCon](https://arxiv.org/abs/2004.11362) | `--con` experiment |
| Unknown signs | [Open-set recognition](https://arxiv.org/abs/2110.06207): rejecting unknowns goes hand in hand with ordinary accuracy. [Deep nearest neighbours](https://arxiv.org/abs/2204.06507): distance to known examples | Improve accuracy first; then unknown output, probability and prototype distance decide together |
| Continuous signing | [Online recognition](https://arxiv.org/abs/2401.05336): an isolated-sign model on a sliding window | Matches the Sprint 2 engine. V4 changes the model, not the segmentation |
| Real continuous ASL for testing | [2M-Belebele](https://arxiv.org/abs/2412.08274) and its 2M-Flores-ASL videos with glosses | Development and final test on real sentences |

## Why no public pretrained model is used

We looked for a public encoder that takes MediaPipe landmarks, may be shipped, and is small enough for a phone. We found none.
Published encoders take cropped video or landmarks from other estimators (which cannot run next to the camera in our budget), and
several inherit non-commercial terms from their training data. V3.1 is therefore the only pretrained starting point, and fine-tuning
it is one of the compared systems (`v31`).
