# Distribution-compatible corpus for track L (checked 24 December 2026)

Two tracks, never mixed. **Track L** may use only material whose licence allows a model trained on it to be distributed.
**Track R** is research only and stays at V4's `v4.0-r1`. The V4 inventory, with all restricted sources, is [here](../sprint-05-v4/DATASETS.md).

## Used in track L

| Source | Language | Licence | What is used | How |
| --- | --- | --- | --- | --- |
| [PopSign v2.1](https://signdata.cc.gatech.edu/) | ASL | CC BY 4.0, publisher's data card | phone clips, one visible hand in 97 % of frames | the 523 words, UNKNOWN |
| [FSBoard](https://signdata.cc.gatech.edu/) | ASL fingerspelling | CC BY 4.0 | short windows | UNKNOWN |
| [SWL-LSE](https://zenodo.org/records/13691887) | **Spanish** Sign Language | CC BY 4.0, Zenodo record | 6,628 webcam and phone clips, 300 signs, both hands | geometry of a real second hand; a separate output with Spanish sign numbers that is deleted before export. Never labelled ASL and never "unknown ASL" |
| Studio Galt motion capture | ASL | CC0 | 4,306 rendered views of ASL signs | geometry of base hands. As words and as UNKNOWN it was tried and **not** used in `v4.1-l1` |

Attribution for CC BY sources ships in the model card.

## Checked in this sprint and not used

| Source | Licence shown | Why not |
| --- | --- | --- |
| [ASL Citizen](https://www.microsoft.com/en-us/research/project/asl-citizen/) | Microsoft Research licence | The "CC BY 4.0" that search results show is the licence of the [paper on arXiv](https://arxiv.org/abs/2304.05934), not of the recordings. Non-commercial research only |
| [DynASL-24](https://zenodo.org/records/21462002), ASL, 3,600 recordings, both hands | CC BY 4.0 | Downloaded and inspected. In every frame one body point is stored 23 times, so there are no shoulders and no hand-to-body position. 24 signs, no signer information |
| [ASL-Skeleton3D](https://zenodo.org/records/5484110) and ASL-Phono | CC BY 4.0 | Derived from ASLLVD, which has its own terms. The tag alone does not settle it |
| [ASL for semantic communications](https://zenodo.org/records/14635573) | CC BY 4.0 | Still pictures of letters |
| [Ghanaian Sign Language Lexicon](https://zenodo.org/records/4533753) | CC BY 4.0 | One signer, OpenPose points instead of MediaPipe, another language |
| [Greek Sign Language dataset](https://zenodo.org/records/4756317) | CC BY 4.0 | Compatible, and the best lead for **continuous** signing: 10,290 real sentences by 7 signers with the order of the signs. Inspected: the download holds sentence pictures only, with times per sentence and not per sign; the 40,785 cut-out signs of the paper are not in it. About 26 GB of pictures and several hours of processing. Another language. Not fetched in this sprint |
| [Azerbaijani AzSLD](https://zenodo.org/records/13860232) | CC BY 4.0 | Its authors also ask for permission for commercial use |
| [SignBD-Word](https://zenodo.org/records/6779843), Slovo, 2M-Flores-ASL | share-alike | Would put share-alike conditions on the model. Left out until the owner decides |
| [BIM-SIGN](https://zenodo.org/records/21635765) | CC BY-NC 4.0 | Non-commercial |
| [Sem-Lex](https://github.com/leekezar/SemLex) | CC BY-NC-SA 4.0 | Non-commercial, and a person must accept its terms |

**The gap that remains:** no source found has ordinary webcam recordings of two-handed *ASL* words under terms that allow distribution.
