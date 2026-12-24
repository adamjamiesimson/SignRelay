# Where signs are lost, and what rejection can win back

V4 L in the live worker. Every known sign ends in exactly one row. `engine-v4/bench/gap.py`; results in `results/gap-v40-*.json`.

| Of 100 signs | Phone, development (544) | Phone, V4's test (2,746) | Webcam A (430) | Webcam B (1,773) |
| --- | --- | --- | --- | --- |
| **Right word shown** | 51.5 | 50.4 | 35.6 | 33.7 |
| Best guess wrong (**classification**) | 17.5 | 16.6 | **35.8** | **35.8** |
| Best guess right, but held back (**rejection**) | **28.9** | **29.4** | 25.8 | 27.4 |
| Cut wrongly by the worker (**segmentation**) | 2.2 | 3.6 | 2.8 | 3.0 |
| *Of the held back: won back by thresholds fitted on that very set, without one more false activation (**calibration**)* | *0.0* | *0.6* | *3.3* | *0.0* |

So the distance between "best guess" (80 % phone, 61 % webcam) and "right word shown" (50 % and 34 %) is almost entirely **ranking**: right guesses
and wrong guesses get the same scores. Thresholds are already where they should be, also for webcams. Cutting costs 3 points.
On webcams, wrong best guesses are the larger loss.

## What gets through by mistake

Of the 502 false activations in the 1,800 most confident webcam cuts: 251 are signs outside the vocabulary, 251 are another vocabulary word.
Of those, 82 are a two-handed sign read as a one-handed one, 21 the reverse. Many pairs are close or identical signs under two words
(HURT and OWIE, LISTEN and HEAR, MUST and HAVE-TO).

**V4 L does not use the second hand.** With the quieter hand deleted from the input, two-handed webcam words stay at the same accuracy
(52.3 to 53.0 % on webcam A and 51.7 to 49.2 % on webcam B, measured on its network `l-tcn`). It has learned one-handed signing.

## Better rejection rules that were tried

Fitted on PopSign `val` (one person left out at a time), FSBoard windows and, for this diagnosis only, Slovo's ordinary movement; then read on the webcam sets.
None of these fits is shipped.
Right suggestions in % of known signs, at false activations worth 2 / 3.5 / 5 / 10 % of the known signs:

| Rule | Phone | Webcam A | Webcam B |
| --- | --- | --- | --- |
| Best word's probability | 41 / 48 / 58 / 67 | 23 / 29 / 34 / 43 | 23 / 29 / 34 / 42 |
| Today's three gates (word, unknown, prototype distance) | 40 / 51 / 56 / 62 | 22 / 28 / 34 / 41 | 23 / 29 / 34 / 39 |
| Prototype distance alone | 18 / 33 / 43 / 63 | 14 / 20 / 29 / 41 | 13 / 24 / 30 / 40 |
| Unknown score alone | 18 / 33 / 39 / 53 | 6 / 11 / 17 / 31 | 6 / 14 / 23 / 35 |
| Agreement of the three networks (lowest member) | 40 / 47 / 54 / 65 | 22 / 27 / 33 / 45 | 19 / 27 / 33 / 41 |
| Largest raw score (max logit) | 35 / 47 / 53 / 66 | 18 / 29 / 32 / 41 | 22 / 30 / 34 / 43 |
| Learned rule, 4 signals | 39 / 50 / 56 / 67 | 21 / 30 / 34 / 44 | 23 / 29 / 34 / 43 |
| Learned rule, 20 signals (all of the above, entropy, disagreement, visible frames) | 37 / 48 / 55 / 66 | 22 / 28 / 34 / 44 | 22 / 29 / 34 / 44 |

**No rule beats the plain probability by more than noise.** The information needed to tell right from wrong is not in the outputs; the network itself must improve.
A learned rule would add risk for nothing, so V4.1 keeps the three gates. Thresholds per word were not pursued: with about five development clips per word they would fit noise.

Training changes for rejection are in [EXPERIMENTS.md](EXPERIMENTS.md).

## The same on the final test, with V4.1

Of 100 signs (`results/gap-h5-*.json`):

| | Webcam: V4 L | Webcam: V4.1 L | Phone: V4 L | Phone: V4.1 L |
| --- | --- | --- | --- | --- |
| **Right word shown** | 31.2 | **34.0** | 49.8 | **51.5** |
| Best guess wrong (classification) | 39.8 | **35.0** | 15.7 | 14.9 |
| Best guess right, held back (rejection) | 27.3 | 28.6 | 31.1 | 30.8 |
| Cut wrongly (segmentation) | 1.8 | 2.3 | 3.4 | 2.9 |
| *Won back by better thresholds alone* | *0.0* | *0.0* | *0.0* | *0.0* |

V4.1 misreads fewer signs. About half of that gain is shown; the rest joins the signs that are held back. Rejection is still the open problem.
