# Dataset registry

Written by `python -m signdata render-docs` from `data-engine/registry/datasets.jsonl`. Edit that file, not this one.

Figures come from the publishers. They were checked against files only for the datasets marked `training_ready`. A licence whose evidence is "search" or "none" must be read at the source before anyone downloads.

## Tier 1: public and explicitly usable (19)

| Dataset | Language | Contents | Signers | Both hands | Stage | Next step |
|---|---|---|---|---|---|---|
| [2M-Flores-ASL](https://huggingface.co/datasets/facebook/2M-Flores-ASL) | American | 2,009 sentences signed by Deaf signers with glosses, 1080p60. No gloss timings. |  | yes | accessible | V4 uses 60 dev and 100 devtest videos; the other 916 devtest videos are reserved. |
| [Assistant Phrase ASL v1.0](https://signdata.cc.gatech.edu/view/datasets/assistant_phrase_v1_0/) | American | Commands to voice assistants in ASL, landmarks and labels, upper body in view. |  | likely | discovered | The page says 'This dataset has not been released'. Check the page monthly. |
| [FSBoard daun_v3](https://signdata.cc.gatech.edu/data/fsboard/daun_v3/) | American | 95,250 fingerspelled phrases (addresses, URLs, numbers); ready-made landmark shards. | 124 | no | training_ready | Train on publisher train signers only; 19 held-out signers are reserved. |
| [FSBoard dmk_v3 (MacKenzie phrases)](https://signdata.cc.gatech.edu/data/fsboard/dmk_v3/) | American | 55,504 fingerspelled everyday phrases, train split only. No SignRelay document I found mentions it. | 72 | no | training_ready | First windows are in manifests/fsboard-dmk-train.jsonl.gz. |
| [popsign-images](https://huggingface.co/datasets/sign/popsign-images) | American | Frames of PopSign clips. |  | no | discovered |  |
| [PopSign ASL v1.0](https://signdata.cc.gatech.edu/view/datasets/popsign_v1_0/) | American | 200,686 clips, 250 signs, 47 signers; also a non-game set (567 sign archives). | 47 | no | accessible | Do not mix with v2.1. |
| [PopSign ASL v2.1](https://signdata.cc.gatech.edu/view/) | American | 314,112 clips, 562 sign folders, 76 signers in the index (58 train, 8 val, 10 test). Repeats on several days for most signer and sign pairs. | 76 | no: one hand holds the phone, both visible in about 1 % of validation frames | training_ready | V4 has a plan for rounds 0 and 1. |
| [Studio Galt Sign Language Mocap Archive](https://github.com/StudioGalt/Sign-Language-Mocap-Archive) | American | 2,643 motions of 2,112 ASL signs plus fingerspelling; body and fingers, no face. | 1 | yes | training_ready | Fluent-signer review before any label is used as a class. |
| [NGT200](https://osf.io/5zuyd/) | Dutch | 200 signs, 3 Deaf signers and an avatar, three camera angles, 75 Holistic points. | 3 | yes | discovered | Download once files.osf.io is reachable. |
| [INCLUDE](https://zenodo.org/records/4010759) | Indian | 4,292 clips, 263 signs, 7 signers. | 7 | yes | discovered | Acquire once zenodo.org is reachable. File names carry no signer id: treat the whole set as one group. |
| [ISL sign dictionary](https://huggingface.co/datasets/bridgeconn/sign-dictionary-isl) | Indian | 3,077 glosses, one clip each, with MediaPipe poses. |  | yes | accessible | Large files need the Hugging Face CDN. |
| [Nepali Sign Language NSL23](https://huggingface.co/datasets/Titung/nepali-sign-language-video) | Nepalese | Nepali manual alphabet video, two environments. |  | partly | accessible |  |
| [Pakistan Sign Language models in the app](https://github.com/sign-language-translator/sign-language-datasets) | Pakistan | Dictionary clips and landmarks. |  | yes | accessible |  |
| [Bukva](https://github.com/ai-forever/bukva) | Russian | 3,757 clips of the Russian alphabet. |  | no | accessible |  |
| [Slovo](https://github.com/hukenovs/slovo) | Russian | 20,400 clips, 1,000 signs and a no_event class, 194 signers. | 194 | yes | training_ready | 69 people released for training, 69 reserved (protection/reserve.json). The published split shares 92 of 194 people between its halves: do not use it. |
| [SWL-LSE](https://zenodo.org/records/13691887) | Spanish | 8,000 sequences of 300 health signs, 124 signers, MediaPipe Holistic keypoints; video only for one reference clip per sign. | 124 | yes | discovered | Get it once zenodo.org is reachable. training/download_swl_lse.py already has the file names and checks. Whether signers can be told apart was not established. |
| [Arabic Sign Language landmark set](https://zenodo.org/records/18363162) | Arabic, country not stated | 7,010 right-hand MediaPipe samples of 31 letters. |  | no | discovered | Acquire once zenodo.org is reachable. |
| [HaGRID / HaGRIDv2](https://github.com/hukenovs/hagrid) | none (gesture) | 1,086,158 still images, 33 gestures and no_gesture, 65,977 people. | 65977 | partly | accessible | Only if a static hand-shape check is wanted; v2 is very large. |
| [IPN Hand / IPN HandS](https://github.com/GibranBenitez/IPN-hand) | none (gesture) | 200 webcam videos of 50 people; 1,431 annotated non-gesture segments; 21 hand landmarks. | 50 | partly | discovered | Files are on Google Drive, which this environment blocks. |

## Tier 2: usable under research conditions (17)

| Dataset | Language | Contents | Signers | Both hands | Stage | Next step |
|---|---|---|---|---|---|---|
| [LSA64](https://facundoq.github.io/datasets/lsa64/) | Argentine | 3,200 clips, 64 signs, 10 signers, coloured gloves. | 10 | yes | discovered |  |
| [ASL Citizen](https://www.microsoft.com/en-us/research/project/asl-citizen/) | American | 83,399 clips, 2,731 glosses, 52 signers; 5,787 signer and gloss pairs have two or more takes. | 52 | yes | accessible | Owner to decide on the terms: see docs/data/requests/asl-citizen-licence-question.md. |
| [ASL-LEX 2.0](https://asl-lex.org) | American | Phonological properties of 2,723 signs: number of hands, location, movement. |  | yes | discovered | Confirm the licence on OSF, then join by code. |
| [ASL STEM Wiki](https://www.microsoft.com/en-us/research/project/asl-stem-wiki/) | American | 254 Wikipedia articles, about 300 hours, professional signers. |  | yes | accessible | Same owner decision as ASL Citizen. |
| [How2Sign](https://how2sign.github.io/) | American | About 80 hours of instructional sentences with English text; no glosses released. | 11 | yes | discovered | Confirm on the project page. |
| [OpenASL](https://github.com/chevalierNoir/OpenASL) | American | About 98,000 ASL clips from public videos with English text. |  | yes | discovered |  |
| [WLASL](https://github.com/dxli94/WLASL) | American | 2,000 glosses, about 21,000 clips cut from public video sites. Signer ids were assigned by face matching. | 119 | yes | accessible | Reserved. |
| [MM-WLAuslan](https://uq-cvlab.github.io/MM-WLAuslan-Dataset/) | Auslan | 3,215 glosses, 73 signers, 282,000 clips, four cameras. | 73 | yes | discovered | Pose files are 5.9 GB per camera. |
| [Dicta-Sign-LSF-v2](https://hdl.handle.net/11403/dicta-sign-lsf-v2) | French | 11 hours, 35,000 annotated tokens. | 16 | yes | discovered |  |
| [DGS avatar training set](https://huggingface.co/datasets/fhswf/sign-language-avatar-gloss-dgs) | German | Isolated DGS signs with poses, partly from SignDict. |  | yes | accessible |  |
| [Public DGS Corpus](https://www.sign-lang.uni-hamburg.de/meinedgs/) | German | About 50 hours of dialogue with glosses. | 330 | yes | discovered |  |
| [Isharah-Selfie (Selfi)](https://huggingface.co/datasets/GufranSabri/isharah-selfi) | Saudi Arabian | Saudi signing with one hand on a selfie phone, 960 glosses, signer-independent split, frames. | 19 | no | accessible | Acquire when an Arabic model is planned. Signer codes repeat across groups: use group/signer as the id. |
| [LSFB-ISOL and LSFB-CONT](https://huggingface.co/datasets/ppoitier/lsfb-isol) | French Belgian | Isolated signs cut from natural conversation, with landmarks, and the continuous originals. |  | yes | accessible | Large files need the Hugging Face CDN. |
| [TSL-51 Thai Sign Language](https://huggingface.co/datasets/Namonpas/thai-sign-language-tsl51) | Thai | 51 signs plus a 'null_act' class: resting, touching hair or clothes, transitions. |  | yes | accessible |  |
| [BdSLW401](https://www.kaggle.com/datasets/hasanssl/bdslw401) | Bangla | 401 Bangla signs, front and side views. | 18 | yes | discovered | Owner to review. |
| [Seamless Interaction](https://huggingface.co/datasets/facebook/seamless-interaction) | none (gesture) | Over 4,000 hours of face-to-face conversation, more than 4,000 people. | 4000 | yes | discovered | A few shards would do; the full set is 27 TB. |
| [SHOW / TalkSHOW](https://github.com/yhw-yhw/SHOW) | none (gesture) | Speech gestures of four TV presenters as body models. | 4 | yes | discovered |  |

## Tier 3: needs an application, account or agreement (17)

| Dataset | Language | Contents | Signers | Both hands | Stage | Next step |
|---|---|---|---|---|---|---|
| [Epee ASL keypoint corpus](https://github.com/melouxflorian-jpg/epee-asl-toolkit) | American | 2,400 clips, 180 minutes, 8 Deaf signers, 128 MediaPipe points per frame, no video. | 8 | yes | discovered | Short access form: owner's decision. |
| [Google Isolated Sign Language Recognition (asl-signs)](https://www.kaggle.com/competitions/asl-signs) | American | 94,477 landmark sequences of 250 signs from 21 people. | 21 | no | discovered | Skip. |
| [Sem-Lex](https://github.com/leekezar/SemLex) | American | 91,148 clips (README) or 84,568 (paper), 3,149 signs, 41 Deaf signers. | 41 | yes | discovered | Owner to read and accept the terms; request draft prepared. |
| [BOBSL](https://www.robots.ox.ac.uk/~vgg/data/bobsl/) | British | 1,940 episodes, about 1,400 hours, 37 signers. | 37 | yes | discovered |  |
| [Apoema-Libras560](https://zenodo.org/records/20421823) | Brazilian (Libras) | 23,520 clips, 560 signs, RGB and depth. |  | yes | discovered |  |
| [CSL-Daily / SLR500 / NMFs-CSL](https://ustc-slr.github.io/datasets/) | Chinese | 20,654 sentences (CSL-Daily); 500 words (SLR500). | 10 | yes | discovered |  |
| [CISLR](https://huggingface.co/datasets/Exploration-Lab/CISLR) | Indian | About 4,700 words. |  | yes | discovered | Gated. |
| [iSign](https://huggingface.co/datasets/Exploration-Lab/iSign) | Indian | Video and poses with English text, 228 GB. |  | yes | discovered | Gated: owner's account and consent to share details. |
| [JSL Colloquial Corpus](https://research.nii.ac.jp/jsl-corpus/public/) | Japanese | Regional dialogues. |  | yes | discovered |  |
| [KoSign](https://www.nii.ac.jp/dsc/idr/rdata/KoSign/) | Japanese | 6,359 words: optical motion capture, video and depth. | 2 | yes | discovered | Application through NII IDR. |
| [AI Hub Korean Sign Language](https://aihub.or.kr/aihubdata/data/view.do?dataSetSn=103) | Korean | Large word and sentence video set. |  | yes | discovered |  |
| [KSU-ArSL](https://ieee-dataport.org/documents/ksu-arsl-arabic-sign-language) | Saudi Arabian | 80 classes, 40 people, three cameras. | 40 | yes | discovered | Owner account and terms. |
| [AUTSL](https://cvml.ankara.edu.tr/datasets/) | Turkish | 38,336 clips, 226 signs, 43 signers. | 43 | yes | discovered | Application. |
| [BosphorusSign22k](https://ogulcanozdemir.github.io/bosphorussign22k/) | Turkish | 22,542 clips, 744 signs, 6 native signers. | 6 | yes | discovered |  |
| [ESL127 Emirati Sign Language](https://research.uaeu.ac.ae/en/publications/esl127-emirate-sign-language-datasets-and-e-dictionary-version-20/) | Emirati | 127 signs and 50 sentences, 708 recordings, validated with Dubai's CDA. |  | yes | discovered | Request draft prepared for the owner. |
| [Jester](https://www.qualcomm.com/developer/software/jester-dataset) | none (gesture) | 148,092 webcam clips, 27 classes including 'doing other things'. | 1376 | partly | discovered | Owner to read and accept Qualcomm's terms. |
| [LD-ConGR](https://github.com/Diananini/LD-ConGR-CVPR2022) | none (gesture) | 542 videos, 30 people, gestures seen from a distance. | 30 | yes | discovered |  |

## Tier 4: reachable, licence unclear (31)

| Dataset | Language | Contents | Signers | Both hands | Stage | Next step |
|---|---|---|---|---|---|---|
| [ASLLVD / ASLLRP Sign Bank](https://dai.cs.rutgers.edu/dai/s/dai) | American | About 3,300 signs with linguistic annotation, front and side cameras. | 6 | yes | discovered | Read the terms page once the host is reachable. |
| [ChicagoFSWild+](https://home.ttic.edu/~klivescu/ChicagoFSWild.htm) | American | Fingerspelling cut from public videos. |  | partly | discovered | Read the terms. |
| [MS-ASL](https://www.microsoft.com/en-us/research/project/ms-asl/) | American | 25,513 clips, 1,000 classes, 222 people; links to public videos, many now gone. | 222 | yes | discovered | Read the terms on the Microsoft download page. |
| [Sign Language Mocap as GLB](https://huggingface.co/datasets/codepawl/sign-language-mocap-glb) | American | Retargeted copy of 2,514 Studio Galt clips. | 1 | yes | discovered |  |
| [YouTube-ASL](https://github.com/google-research/google-research/tree/master/youtube_asl) | American | 11,093 videos, 984 hours, 610,193 captions, as video ids. |  | yes | discovered |  |
| [Auslan-Daily](https://uq-cvlab.github.io/Auslan-Daily-Dataset/) | Auslan | Auslan TV and news with sentences. |  | yes | discovered |  |
| [BSL SignBank](https://bslsignbank.ucl.ac.uk/) | British | Dictionary clips with regional variants. |  | yes | discovered | Find the current terms. |
| [MINDS-Libras](https://zenodo.org/records/2667329) | Brazilian (Libras) | 20 signs, 12 signers, 5 repeats each. | 12 | yes | discovered | Read the licence field. |
| [V-LIBRASIL](https://libras.cin.ufpe.br/) | Brazilian (Libras) | 4,089 clips, 1,364 signs, 3 signers. | 3 | yes | discovered |  |
| [Libras livre (LAViD avatar signs)](https://huggingface.co/datasets/PM-Monte/libras-livre-sinais) | Brazilian (Libras) | 23,360 animated signs on one avatar skeleton. |  | yes | accessible | Ask what GPL-3.0 means for landmarks and weights. |
| [MV-CISL](https://eie.tyut.edu.cn/info/1018/3741.htm) | Chinese | 60 signs, 20 native signers, three views, depth and skeleton. | 20 | yes | discovered | Read the page's terms. |
| [National CSL dual-view](https://doi.org/10.1038/s41597-025-04986-x) | Chinese | The full national sign list, 10 signers, front and left cameras. | 10 | yes | discovered | Read the data availability section. |
| [Elix LSF dictionary](https://meta.wikimedia.org/wiki/Wikimedia_France/Groupes_de_travail/Groupes_th%C3%A9matiques/Langues/LSF) | French | 13,000 sign clips. |  | yes | discovered | Watch. |
| [Ghanaian Sign Language lexicon](https://zenodo.org/record/4533753) | Ghanaian | OpenPose skeletons of dictionary signs. |  | yes | accessible | Read the Zenodo licence field. |
| [RWTH-PHOENIX-Weather 2014T](https://www-i6.informatik.rwth-aachen.de/~koller/RWTH-PHOENIX-2014-T/) | German | Weather forecasts with glosses, 9 signers. | 9 | yes | discovered |  |
| [Icelandic isolated signs](https://arxiv.org/abs/2609.25862) | Icelandic | Low-resource experiments; dataset access not seen. |  | yes | discovered |  |
| [FDMSE-ISL](https://arxiv.org/abs/2407.14224) | Indian | 40,033 clips, 2,002 words, 20 Deaf signers. | 20 | yes | discovered | Find the terms in the paper. |
| [ISLRTC dictionary (data.gov.in)](https://www.data.gov.in/resource/indian-sign-language-dictionary-till-january-2024) | Indian | Thousands of dictionary clips. |  | yes | discovered | Read the portal's terms, not the copy's. |
| [SignIT](https://arxiv.org/abs/2512.14489) | Italian | Italian Sign Language set with keypoints. |  | yes | discovered |  |
| [KSL-LEX](https://huggingface.co/datasets/AAILab/KSL-LEX) | Korean | Lexical database of 3,669 everyday signs. |  | yes | accessible | Ask what GPL means for the data. |
| [SignVerse-2M](https://huggingface.co/datasets/SignerX/SignVerse-2M) | several | About 2 million clips from 39,196 public videos in 55+ sign languages, as DWPose keypoints. |  | yes | accessible |  |
| [Logos](https://arxiv.org/abs/2505.10481) | Russian | Large RSL set with grouped look-alike signs. |  | yes | discovered | Read the dataset's terms. |
| [Isharah](https://snalyami.github.io/Isharah_CSLR/) | Saudi Arabian | 30,000 clips, over 2,000 sentences, glosses, 18 signers. | 18 | yes | discovered | Read the terms on the project page. |
| [Saudi Sign Language Dataset](https://data.mendeley.com/datasets/kc2kdcfgz2) | Saudi Arabian | Listed on Mendeley Data; contents not read. |  | unknown | discovered | Read the record once data.mendeley.com is reachable. |
| [ArabSign](https://hamzah-luqman.github.io/ArabSign/) | Arabic, country not stated | 50 sentences, 6 signers. | 6 | yes | discovered | Read the terms. |
| [ArSL21L](https://data.mendeley.com/datasets/f63xhm286w/1) | Arabic, country not stated | Still images of Arabic letters. | 50 | no | discovered | Read the record. |
| [KArSL](https://hamzah-luqman.github.io/KArSL/) | Arabic, country not stated | 502 signs, 3 signers, 75,300 clips. | 3 | yes | discovered | Ask for terms; request draft covers it. |
| [BdSLW60](https://www.kaggle.com/datasets/hasaniut/bdslw60) | Bangla | 9,307 clips, 60 Bangla signs, 18 signers. | 18 | yes | discovered | Read the Kaggle licence. |
| [MyWSL Malaysian words](https://www.ncbi.nlm.nih.gov/pmc/articles/PMC10439288/) | Malaysian | Malaysian sign words. |  | unknown | discovered | Read the data paper. |
| [Moroccan Sign Language (MoSL)](https://data.mendeley.com/datasets/23phgyt3mt) | Moroccan | 2,199 clips of isolated signs with Arabic translations. |  | yes | discovered | Read the licence field. |
| [EatSense](https://homepages.inf.ed.ac.uk/rbf/PAPERS/AREatSense2023.pdf) | none (gesture) | Upper-body eating and drinking with dense labels. | 27 | yes | discovered | Read the licence. |

## Tier 5: unavailable or unsuitable (3)

| Dataset | Language | Contents | Signers | Both hands | Stage | Next step |
|---|---|---|---|---|---|---|
| ['American-Sign-Language-Dataset' re-uploads](https://huggingface.co/datasets/just-me7ss/American-Sign-Language-Dataset) | American | 108,618 clips, 2,208 signs, at least six identical uploads. |  | yes | discovered |  |
| [PrimaryMath-Classroom-ASL-118](https://huggingface.co/datasets/umamas09/PrimaryMath-Classroom-ASL-118) | American | 12,357 landmark clips of 118 signs. |  | yes | discovered |  |
| [Emirati signs for the seven Emirates](https://bspace.buid.ac.ae/handle/1234/2043) | Emirati | Signs for seven place names. |  | unknown | discovered |  |
