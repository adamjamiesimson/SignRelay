# Handoff to Adapt research

## 1. Two of your tests overlap with V4

| Your cohort | Overlap | Effect |
|---|---|---|
| Test B, `new` (8 PopSign people) | 2,052 recordings are in V4's training plan, and 1,165 in Sprint 02's | Fine on V3.1. Not valid on a V4 or Sprint 02 model |
| Test A, `aslc` (8 people) | 4 people are V4 track R training signers. The other 4 share 551 recordings with V4's holdout | Fine on V3.1. Not valid on V4 track R. Not a second independent test next to V4's |
| `dev4` | 227 recordings are in V4's PopSign holdout | V4's holdout does not test V4 and Adapt 4 *together* |

Your registered result on V3.1 stands. Before you repeat it on another model, run:

```bash
cd data-engine
python -m signdata check plan-new.json --purpose test --model v4-l --dataset popsign-v2.1
```

V4 has been asked to remove the shared training clips ([V4_TRAINING_HANDOFF.md](V4_TRAINING_HANDOFF.md)). Check the outcome before you plan a joint test.

## 2. Cohorts for the next experiment

| Source | People | Repeats | Days known | State |
|---|---|---|---|---|
| Sem-Lex | 41 Deaf signers, webcam | Not checked | Not checked | Best option. The owner must accept its terms |
| MINDS-Libras | 12 | 5 per sign, 20 signs | Not checked | **Reserved for you.** CC BY 4.0, 65 GB. Brazilian signs, so it tests learning of *unknown* signs |
| SWL-LSE (Spanish health signs) | 124, not identified | 7,700 clips from own devices | Recording time is known, the person is not | Cannot be used per person. 1,070 recordings are reserved as unknown signs |
| ASL Citizen | All 52 are used | 5,787 pairs of person and sign with two or more takes | No | Development only from now on |
| PopSign | All 76 are used | Many, over several days | Yes, in the file name | Development only from now on |
| Slovo, reserved people | 69 | One person has 76 repeated signs, the next has 5 | No | Reserved, but thin |

**There is no untouched ASL personalisation cohort today.** Register the next one on Sem-Lex, or record new volunteers with written consent. The reserved Slovo pool can support a study of one person, not of a population.

## 3. A recording protocol would settle more than any download

No public set found here has the same people, on their own webcams, teaching signs on one day and signing them on later days, together with everyday movement. About 12 volunteers, 30 signs, 5 takes on each of 3 days, and 10 minutes of ordinary movement each would give that. It needs a consent form that names the uses, and an owner decision. It was not started.

## 4. Negative movement

| Kind | Source | State |
|---|---|---|
| Unsupported signs | SWL-LSE and Slovo | Ready: 6,628 recordings and 1,140 clips |
| Fingerspelling | FSBoard dmk_v3 | Ready: 410 windows |
| Idle and no sign | Slovo `no_event` | Spent as an independent test. Good for regression |
| Webcam users between gestures | IPN Hand: 50 people, 1,431 non-gesture segments, CC BY 4.0 | Top choice. Google Drive's quota blocked the download. Try again later |
| Conversation gestures | Seamless Interaction | Non-commercial. A few shards would do |
| Hand to face, eating, drinking | EatSense | Licence not read |
| Entering and leaving the frame, partial signs | None found | Can be cut from existing training clips. Real examples need recording |

## 5. Signals you can use

Every extracted clip carries both hands by identity, presence per frame, and `signdata.hands.relations`: wrist speed, distance between hands, wrist to nose and fingertip to other wrist in shoulder widths. A still supporting hand is kept as present. The app does not compute these today, so a method that needs them needs the same code in the browser.
