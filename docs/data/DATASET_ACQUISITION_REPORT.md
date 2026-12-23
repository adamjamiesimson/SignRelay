# Dataset acquisition report

Sprint 07, 23 December 2026. Branch `sprint/dataset-intelligence`.

## Result

- **89 datasets in 27 sign languages are on record**, each with its licence, evidence and next step.
- **Four sources were processed into manifests**: 6,628 Spanish health signs from people's own webcams and phones, about 2,500 ASL motions from motion capture, 1,140 Russian Sign Language clips and 410 ASL fingerspelling windows.
- **The biggest need was not met.** No large set of two-handed ASL from many people on webcams has a licence that allows shipping. ASL Citizen and Sem-Lex are the only close matches, and both need a decision from the owner.
- **V4 and Adapt 4 overlap.** V4's training plan contains 2,052 recordings from Adapt 4's test. V4 can remove them with one command.
- **No untouched people remain for an ASL test** in the data SignRelay can reach today.

| Stage | Datasets | Meaning |
|---|---|---|
| Discovered only | 57 | Found and described. No file opened |
| Accessible | 25 | Files, listings or metadata could be opened without a login |
| Downloaded only | 1 | The Arabic words set, which turned out to hold 5 clips |
| Processed and training ready | 6 | Four with manifests from this sprint. PopSign v2.1 and FSBoard daun_v3 were prepared by earlier sprints |

Browse them in [DATASET_REGISTRY.md](DATASET_REGISTRY.md) and [LICENCE_MATRIX.md](LICENCE_MATRIX.md), or search with `python -m signdata registry`.

## Against the targets

| Target | Result |
|---|---|
| 50 or more credible resources | Met: 89, though 5 of them are unusable |
| 10 or more high-value usable sources | **Partly.** 22 have terms that allow use without research conditions, and 6 are training ready |
| More two-handed ASL | Partly: 3,541 synthetic views from one signer. No new real ASL |
| More independent webcam signers | Partly: up to 124 people signing Spanish and 69 signing Russian Sign Language, with 69 more reserved. No new ASL signers for signs |
| Better coverage of the 523 classes | Partly: 399 classes have a candidate in ASL Citizen or the motion capture. Only 77 of those are in the motion capture, which may ship |
| Negative movement | Partly: unsupported signs and fingerspelling are ready. Everyday webcam movement is not |
| Route to 1,000 or more ASL classes | Found: about 4,100 distinct words by name, before review by a fluent signer |
| 15 or more sign languages | Met: 27, counting each national language separately |

## Decisions for the owner

1. **ASL Citizen.** Using it counts as accepting Microsoft's non-commercial research terms. See [the question](requests/asl-citizen-licence-question.md).
2. **Sem-Lex.** Read and accept, or decline, its terms. It would give V4 and Adapt a fresh ASL test. See [the draft](requests/sem-lex.md).
3. **Share-alike data.** May weights trained on Slovo or 2M-Flores ship? Until you decide, keep both out of a model you intend to ship.
4. **Emirati Sign Language.** Only one dataset was found, and it has no public download. See [the draft request](requests/esl127-emirati.md).
5. **Models already in the app.** The Bangla model's weights are for non-commercial use, and its dataset, BdSLW401, forbids derivatives. The ASL 100 model is marked non-commercial. ASL 1000 and ASL 2000 come from WLASL, whose terms exclude commercial use. If SignRelay earns money or plans to, have these checked.

## What was processed

| | SWL-LSE | Motion capture | Slovo | FSBoard dmk_v3 |
|---|---|---|---|---|
| Licence | CC BY 4.0 | CC0 | Share-alike, by Sber | CC BY 4.0 |
| Clips processed | 6,930 | 5,068 views | 1,143 | 417 |
| Usable | 6,628 | 4,959 | 1,140 | 410 |
| Excluded, with reasons | 302 | 109 | 3 | 7 |
| People | Up to 124, not identified | 1 | 69 | 71 |
| With both hands | 4,101 | 3,541 | 767 | 11 |

Exclusions are listed in `data-engine/manifests/*-excluded.jsonl`, quality findings in `data-engine/reports/`.

- **SWL-LSE:** the publisher released MediaPipe output, not video. Image shape and frame rate were not published. The landmarks show that the images were square, and 30 fps is assumed. 252 clips are near-copies of another clip and were excluded. None is a copy of a reserved recording, but the publisher's own splits share five near-copies. The files are Python pickles, which can run code, so they are read with a loader that refuses everything but plain records.
- **Motion capture:** the performer is one hearing signer, and the publisher says the set does not replace Deaf-led material. 18 views could not be converted and 45 more show no hand.
- **Slovo:** the four people who recorded the most were already used by Adapt 3, which limits the training pool. The published split mixes the same people into both halves, so a new split by person was made.
- **Clip edges:** 690 of the Slovo clips start or end while a hand is moving. They are flagged and kept.
- **Audit limits:** wrong labels can only be caught when the same movement carries two labels. No fluent signer has reviewed anything.

## Arabic sign languages

There is no single Arabic sign language, so each set is recorded under its own country where that is known.

| Set | Signs from | Contents | State |
|---|---|---|---|
| ESL127 | United Arab Emirates | 127 signs, 50 sentences | No download found. Draft request ready |
| Isharah-Selfie | Saudi Arabia | 960 glosses in sentences, phone in one hand | Non-commercial. Reachable |
| Isharah | Saudi Arabia | 30,000 clips, 18 people | Dataset terms not found |
| KSU-ArSL | Saudi Arabia | 80 signs, 40 people | Needs an account |
| KArSL | Mixed or unstated | 502 signs, 3 people | Terms unclear. Draft request ready |
| MoSL | Morocco | 2,199 clips | CC BY 4.0, but only the word lists are published |
| Arabic words (Zenodo 8035320) | Not stated | Described as 3,000 smartphone clips | CC BY 4.0, but the file holds 5 clips |

For Emirati, a partnership with local Deaf organisations is more likely to work than any download.

## What to fetch next

The environment's network was opened for Zenodo, OSF, Mendeley, Google Drive and Hugging Face's large files during the sprint. What is still open:

| Source | Why | State |
|---|---|---|
| IPN Hand, with the IPN HandS landmarks | Webcam users between gestures, and hand-corrected landmarks. CC BY 4.0 | Google Drive's download quota was used up. The annotation file does not match its published checksum, so it was not used |
| MINDS-Libras | 12 people, 5 repeats per sign. CC BY 4.0 | Reserved as a personalisation test. 65 GB |
| INCLUDE | 263 Indian signs, two hands, real video. CC BY 4.0 | 57 GB, about 13 MB per clip. Not started |
| NGT200 | Three camera angles. CC BY 4.0 | OSF refused the anonymous file list |

Kaggle sets need an account and accepted rules, so the owner has to download them.

## Cost

Nothing was paid. Measured on 4 CPU cores without a GPU:

| Work | Measured |
|---|---|
| Video to landmarks | 2.9 s per clip and core, including download |
| Landmarks | about 25 KB per 1.6 s clip |
| Motion capture, 5,068 views | 43 s, 173 MB |
| Video kept on disk | None. Each clip is deleted after tracking |

Estimates from these figures:

| Job | Time on 4 cores | Download | Kept |
|---|---|---|---|
| 35,391 more PopSign clips | 7 hours or more | 182 GB | about 1 GB |
| ASL Citizen, 83,399 clips | 17 hours or more | 46 GB | about 2 GB |

Longer clips and larger files take more time than Slovo's.

## How sure the licence entries are

| How the licence was checked | Datasets |
|---|---|
| Licence, terms page or licence field of the publisher's record read | 33 |
| Dataset card read | 16 |
| Recorded by an earlier SignRelay sprint | 11 |
| Search result only | 22 |
| Nothing found | 7 |

Read the licence at the source before you download anything in the last two groups. This is an engineering reading, not legal advice.

No agreement was accepted, no account was created, nobody was contacted and no recording was uploaded.

## Limits

- Landmark files exist only in the temporary cloud container that made them. The manifests, file hashes and commands are in Git, so anyone can make them again.
- Repeating the extraction on another processor can change landmarks slightly.
- Most dataset sizes and signer counts are the publishers' own figures.
- The search was wide but not complete. Sites in Chinese, Korean and Japanese that need a local account were not searched.
