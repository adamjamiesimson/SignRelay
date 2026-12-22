# SignRelay Adapt 3.1: evaluation

<!-- HEADLINE: written after the fresh signers are scored -->

This is replayed-recording evidence. It is not live-camera accuracy. The rules were committed first, in [PROTOCOL-3.1.md](../../evaluation/adapt/PROTOCOL-3.1.md).

<!-- FRESH -->

<!-- HISTORICAL -->

<!-- SIZE -->

## Why sprint 3 was wrong on unknown signs

<!-- UNKNOWN -->

## Why signers differ

<!-- SIGNERS -->

## What was tried

All on development signers, always leaving out the signer being scored. "Right at 2 %" is the share of taught signs matched when the threshold lets 2 % of unknown signs through.

### Kept

<!-- KEPT -->

### Not kept

| Idea | Result |
| --- | --- |
| Medoid (the most typical example stands for the sign) | Worst of all prototypes |
| Nearest example, two nearest, two prototypes per sign | About the same as the plain average |
| Adaptive radius per sign, radius from other signs, local density | Small or no gain on a left-out signer |
| Filing hands under left or right by body position | No gain. MediaPipe's labels already agree with the wrist in 97.5 % of one-handed frames |
| Keeping a lone hand on one side for the whole sign | No gain |
| Checking that a trimmed copy of the sign gives the same embedding | No gain |
| Adding landmark distance (dynamic time warping) to the embedding | No gain |
| Asking for a replacement of the least typical take | Harmful: 77.5 % right, against 81.2 % when kept. Adding a take instead gave 83.8 % |

## Teaching

Measured on four development signers with ten takes per sign.

| Takes per sign | 1 | 2 | 3 | 4 | 5 | 7 | 10 |
| --- | --- | --- | --- | --- | --- | --- | --- |
| Right word | 65.0 % | 77.5 % | 81.2 % | 83.8 % | 82.5 % | 88.8 % | 88.8 % |

- **Stopping when the takes agree** gave 82.5 % with 2.75 takes per sign on average, about as good as always recording 4 or 5.
- **Wrong labels.** With one wrong take among three, the right word fell to 65.4 %. Giving odd takes less weight brought it back to 74.6 %.
- **Spotting wrong labels.** "Clearly closer to another sign you taught" found 98 to 99 % of planted wrong labels and questioned 1 to 2 % of genuine takes. It can only find mix-ups between signs the user has taught.
- **Unusual takes are kept.** They are how the person really signs, and dropping them hurt. The app only questions a take that looks like something else.

- **Teaching a sign twice under two names.** With 19 other signs taught, the first take is recognised as an existing sign 60 % of the time, and 4 % of genuinely new signs are questioned. This is only a warning. Without the embedding it finds just 12 %.

## Learning from corrections

Nine rounds of use on development signers, starting with one example per sign.

| Which recordings are learned | Right word at the end | Examples per sign |
| --- | --- | --- |
| Start | 63.3 % | 1 |
| Approved corrections only (what the app does) | 80.8 % | 2.35 |
| Corrections, one in five with the wrong label | 78.8 % | |
| Every recording | 87.9 % | 10 |
| Up to five varied recordings | 87.1 % | 5 |

- **No collapse.** Quality rose in every setting, and with a cap of five varied examples only 0.4 % of signs that worked were lost.
- **Correct answers teach too.** Learning only from mistakes misses about 7 points. The app could offer to save a confirmed sign, always with its own tick box.
- **Wrong labels.** The review found 465 of 520 planted wrong labels and questioned 14 genuine examples.

<!-- DEVICE -->

## Live tracking

See the [handoff document](handoff/TRACKING.md).

## Limits

- **Recordings.** All ASL results come from PopSign: portrait phone videos of isolated signs, made for a game. None of this shows how Adapt does with fluent conversation, other cameras or other sign languages.
- **People.** There are few signers, so the intervals are wide.
- **Unknown signs.** "Unknown" means single signs from the same recordings. Other movements, such as scratching or talking with the hands, are not in the data.

<!-- READINESS -->
