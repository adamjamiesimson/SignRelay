# May the V4.1 L model be distributed?

**Assessment, not legal advice (24 December 2026): yes, with attribution.** Everything that shaped the weights comes from CC BY 4.0 or CC0 material. The last column
says what I could and could not verify.

| What went into the weights | Terms | Requirement | Verified how |
| --- | --- | --- | --- |
| PopSign v2.1, 27,714 training clips and those behind V3.1 | CC BY 4.0 | Name the source, link the licence, say it was changed | Publisher's data card |
| FSBoard, 735 windows | CC BY 4.0 | same | Publisher's data card |
| SWL-LSE, 6,628 landmark clips | CC BY 4.0 | same | Zenodo record. The people in it were not asked by us about this use |
| Studio Galt motion capture: base-hand shapes, and words in some members | CC0 | none | Publisher's page |
| V3.1 weights as start, member and teacher | SignRelay's own, trained on PopSign and FSBoard | its attribution | V3.1's exact training list was not kept; its plan is the upper bound ([audit](OVERLAP-AUDIT.md)) |
| Hand marks for 523 words (`hands523.py`) | written for this project | none | from general knowledge of ASL, not from restricted recordings |
| MediaPipe hand and pose landmarkers | Apache 2.0 | licence notice, already shipped with the app | |

**Did not enter:** ASL Citizen, WLASL, Slovo, 2M-Flores, SignBD-Word, Sem-Lex, BIM-SIGN, and V4 R. That means no clip, label, teacher output, starting weight,
embedding, epoch choice or threshold. The trainer and the exporter refuse any run that is not marked track L.

**What a careful reader should know**

1. **Design choices saw ASL Citizen results.** Which ideas and which networks to combine was decided with development scores on it. That is evaluation, which its
   research licence covers for this non-commercial sprint; no value from it is in the weights. If a lawyer sees even this as a problem, choose by PopSign `val` alone.
2. **Evaluation results on ASL Citizen and WLASL are research use.** The figures may be published; the recordings, per-clip results and gloss lists stay out of the repository.
3. CC BY 4.0 does not settle privacy or personality rights of the people filmed. Only landmarks were used, and no recording or landmark ships.
4. The share-alike corpora (Slovo, 2M-Flores, SignBD-Word) were left out so that no share-alike question arises.

Track R (`v4.0-r1`) remains **not distributable**: it learned from ASL Citizen, which is non-commercial.
