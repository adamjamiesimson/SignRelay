# Dataset inventory and licences (checked 2026-12-23)

"Reachable" means from this project's cloud environment. Licences were read at the source named, not from mirrors.

## Used

| Dataset | Language | What it holds | Licence, and where it was read | Used for | Track |
| --- | --- | --- | --- | --- | --- |
| [PopSign v2.1](https://signdata.cc.gatech.edu/) | ASL | 314,112 phone clips, 562 signs, 79 signers. One-handed: the other hand holds the phone | CC BY 4.0, publisher's data card | training, development, final test | L, R |
| [FSBoard](https://signdata.cc.gatech.edu/) | ASL fingerspelling | phone clips | CC BY 4.0, publisher | UNKNOWN examples; final test | L, R |
| [ASL Citizen](https://www.microsoft.com/en-us/research/project/asl-citizen/) | ASL | 83,399 webcam clips, 2,731 signs, 52 signers, both hands | Microsoft Research licence, file `use.txt` in the archive and the [licence page](https://www.microsoft.com/en-us/research/project/asl-citizen/dataset-license/): "solely for non-commercial, non-revenue generating, research purposes"; the data and modifications of it may not be distributed | training (train split), development (val), final test (test) | **R only** |
| [WLASL](https://github.com/dxli94/WLASL) | ASL | web clips, 2,000 words, 119 signer IDs | C-UDA; "academic and computational use only. No commercial usage is allowed" (repository README) | final test only, aggregates only | none trained |
| [2M-Flores-ASL](https://huggingface.co/datasets/facebook/2M-Flores-ASL) | ASL | 2,015 continuous sentence videos with glosses | CC BY-SA 4.0, dataset card | real continuous signing: development and test | none trained |
| [Slovo](https://github.com/hukenovs/slovo) `no_event` | none (people not signing) | webcam and phone clips | its own licence based on CC BY-SA 4.0 | ordinary motion, evaluation only | none trained |

ASL Citizen landmarks, clip lists, sign names and per-clip results stay out of the repository. Videos are deleted as soon as
landmarks are extracted. The licence also asks for personal data to be destroyed when the research ends: delete `v4/lm/aslc_*` then.

**Is a model trained on ASL Citizen a "modification of the data"?** The licence does not say. It clearly rules out commercial or
revenue-generating use. This project therefore treats those weights as research-only and does not publish them. Microsoft names a
contact for commercial use on the project page.

## Not used

| Dataset | Why |
| --- | --- |
| [Sem-Lex](https://github.com/leekezar/SemLex) (ASL, 91,148 webcam clips, 41 deaf signers, both hands) | The most valuable missing source. Download needs a person to accept its terms in a form, which cannot be done on the owner's behalf. Listed as CC BY-NC-SA 4.0, so it would also be research-only |
| MS-ASL | Videos are on YouTube, which is not reachable. Terms were not stated on the pages we could read |
| [How2Sign](https://how2sign.github.io) | Continuous studio signing without sign labels; CC BY-NC 4.0 |
| [OpenASL](https://github.com/chevalierNoir/OpenASL), YouTube-ASL | OpenASL is CC BY-NC-ND 4.0; both point to online videos without sign labels |
| [Logos](https://github.com/ai-forever/logos) (Russian Sign Language) | On request, "for academic research purposes only". Its paper shows cross-language pre-training helps |
| Slovo signs (Russian Sign Language) | Another language, and its licence would add share-alike conditions to track L |
| Hugging Face "PrimaryMath-Classroom-ASL-118" (tagged CC BY 4.0) | Its own card says it is built from WLASL, MS-ASL and ASL Citizen. The tag cannot be relied on |
| Hugging Face "sem-lex-pilot-mirror" (tagged Apache-2.0) and ASL Citizen pose mirrors | Redistribution outside the publishers' terms |
| Kaggle `asl-signs` | Same signs and signers' style as PopSign, another tracker (Holistic) |

## What this means

There is **no licence-clean source of isolated two-handed ASL signs** among those reached. PopSign is one-handed throughout.
Track L can only imitate a second hand. Everything track R gains from real two-handed webcam signing depends on ASL Citizen.
To ship that gain, the owner needs one of: permission from Microsoft, permission from another publisher, or recordings made with
the signers' consent.

Different sign languages are never mixed: every training label is ASL.

## Label rules

`engine-v4/train/harmonise.py` decides per ASL Citizen sign, using training signers only:

* **Same word, same sign**: trains the SignRelay class. If the word has several ASL variants, a variant counts only when V3.1
  already recognises it as the class.
* **Same word, another variant** or **another word for a sign V3.1 knows** (FATHER and DAD): trains only the auxiliary
  2,000-sign output. Teaching it as the class, or as "unknown", could be wrong.
* **A different sign**: trains the auxiliary output and the UNKNOWN output.

Exact duplicate files are removed across each split by SHA-256. Clips that fail to decode or show a hand in fewer than three frames
are left out of training and counted as misses in tests.
