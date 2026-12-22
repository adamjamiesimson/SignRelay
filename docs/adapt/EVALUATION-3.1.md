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
| Conformal thresholds, which promise a fixed error rate | The promise does not carry over to a new person. 5 % promised gave 0 to 12.5 % depending on the signer |
| A bank of negative examples: averages of unknown signs by other people | No gain (AUC 0.981 with and without). The 523 general words already do this job |
| Asking for a replacement of the least typical take | Harmful: 77.5 % right, against 81.2 % when kept. Adding a take instead gave 83.8 % |

## Teaching

Measured on four development signers with ten takes per sign.

| Takes per sign | 1 | 2 | 3 | 4 | 5 | 7 | 10 |
| --- | --- | --- | --- | --- | --- | --- | --- |
| Right word | 65.0 % | 77.5 % | 81.2 % | 83.8 % | 82.5 % | 88.8 % | 88.8 % |

- **Stopping when the takes agree** gave 82.5 % with 2.75 takes per sign on average, about as good as always recording 4 or 5.
- **Wrong labels.** With one wrong take among three, the right word fell to 65.4 %. Giving odd takes less weight brought it back to 74.6 %.
- **Spotting wrong labels.** "Clearly closer to another sign you taught" found 98 to 99 % of planted wrong labels and questioned 1 to 2 % of genuine takes. It can only find mix-ups between signs the user has taught.
- **Similar signs need balance.** Among the quarter of signs with the closest rival, two extra takes of one sign raised it from 87.1 to 90.6 % but lowered its rival from 86.2 to 83.5 %. One extra take of each helped both by about one point. The app therefore suggests adding a take to both.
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

## Slow devices

The shipped worker in Chromium, limited to one desktop core and stopped for part of every 20 ms. The data is synthetic, and **this is not a phone test**.

| Share of one core | Start | First answer | Answer, 20 signs: median (95th percentile) | Answer, 500 signs | Load 500 signs × 5 |
| --- | --- | --- | --- | --- | --- |
| Whole core | 1.4 s | 0.2 s | 29 ms (38) | 29 ms (39) | 0.4 s |
| 1/2 | 3.6 s | 0.5 s | 71 ms (91) | 69 ms (109) | 1.0 s |
| 1/4 | 5.9 s | 0.7 s | 132 ms (202) | 116 ms (153) | 1.8 s |
| 1/8 | 9.7 s | 1.5 s | 190 ms (296) | 189 ms (296) | 2.9 s |

- **The number of signs hardly matters.** V3.1 takes nearly all the time. Comparing with 500 signs takes about 1 ms.
- **The page stays responsive.** Its longest pause was 160 ms, on an eighth of a core.
- **Memory.** The worker adds about 179 MB to the browser. After 1,500 answers it had grown by 6 MB, and after 25 restarts it was back to 59 MB above the start.
- **Storage.** 500 signs with 10 examples each take 34 MB and load in 1.1 s on a full core.
- **Without the embedding,** 500 signs with 10 examples take 214 ms to compare, so landmark-only matching suits small vocabularies.
- **A smaller runtime.** Adapt's worker now uses the plain WebAssembly build of ONNX Runtime. Outputs are identical on 60 recordings. In a separate comparison memory fell from about 307 to 148 MB, time per run from 84 to 49 ms, and the download from 23.8 to 11.9 MB.

These times leave out hand tracking, which is the larger cost (86 to 107 ms a frame without a graphics card). Adapt can't make that faster.

## Live tracking

See the [handoff document](handoff/TRACKING.md).

## Limits

- **Recordings.** All ASL results come from PopSign: portrait phone videos of isolated signs, made for a game. None of this shows how Adapt does with fluent conversation, other cameras or other sign languages.
- **People.** There are few signers, so the intervals are wide.
- **Unknown signs.** "Unknown" means single signs from the same recordings. Other movements, such as scratching or talking with the hands, are not in the data.

<!-- READINESS -->
