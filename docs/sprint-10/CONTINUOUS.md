# Continuous signing: diagnosis (experimental, not a product claim)

Five different tasks are easily confused. Only the first is what SignRelay's V4 and V4.1 models are built for.

| Task | Tested on | What we may say |
| --- | --- | --- |
| Isolated signs | PopSign, ASL Citizen, WLASL clips with pauses | the accuracy results of this project |
| Isolated signs in a row | the same clips joined, one second of rest between them (our live streams) | the same results, live |
| Constructed continuous | isolated clips joined without rest (Sprint 2) | shows the decoder runs. Not evidence for real sentences |
| **Genuine continuous** | 100 videos of [2M-Flores-ASL](https://huggingface.co/datasets/facebook/2M-Flores-ASL), 34 minutes, already seen in V4's test | the diagnosis below |
| Translation into English | nothing | nothing |

The Flores videos come with a loose gloss line and **no sign times**. So detection time, localisation, word error rate and delay cannot be measured on them,
and are not reported. What can be measured without times: do words that are in a video's gloss get higher scores than words that are not?

## Why nothing is suggested today

The worker answers when the hands leave the view or rest. In these videos:

* a hand is in view in 97.8 % of frames, for 3.3 seconds at a time in the median and 13.4 seconds or more in one tenth of the stretches;
* about one gloss word is signed per second, so a stretch holds several signs. They are cut as one segment or run into the 4-second limit;
* only 26 % of the different gloss words in a video are in the 523-word vocabulary.

## If the cutting were solved, would the models be good enough? No

Every window of 0.8, 1.3 and 2.1 seconds was scored (21,267 windows), and each word got its best window. "Chance" gives each video another video's gloss.

| Model | Ranking of true over other words (AUC; 0.5 = no skill) | Average precision | Glossed words found at 1 / 2 / 5 wrong words a minute |
| --- | --- | --- | --- |
| V4 L | 0.73 | 0.053 | 3.6 / 4.3 / 8.9 % |
| V4 R, trained on webcam signers | 0.75 | 0.069 | 2.7 / 5.5 / 11.1 % |
| Chance | 0.52 to 0.55 | 0.010 | 0.2 / 0.5 / 1.0 % |

* There is a real signal, five to eight times chance, but it is far too weak to use.
* **Better isolated recognition hardly helps.** R is 27 points better than L on isolated webcam signs, and almost level here.
* The scores collapse: only 0.1 to 0.2 % of windows have a word above 0.9, against 16 % (webcam) and 28 % (phone) for isolated signs with V4 L. Fluent signs are shorter (the 0.8-second window
  wins for 7 in 10 true words), start and end in their neighbours' positions, and movement between signs looks like nothing the models were trained on.
* Loose glossing adds to the misses, because a gloss may name a variant that is not the vocabulary's sign. This share is unknown.

## What it would take

Training on real sentences with word times or gloss sequences, under a licence that allows it. The videos here are CC BY-SA and are evaluation only.
Until then continuous recognition stays off, and no result here should be read as sentence accuracy.
