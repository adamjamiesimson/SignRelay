# SignRelay Adapt

Adapt lets a person teach SignRelay their own signs from a few recordings, on their own device. It covers their way of signing a word, name signs, community signs, and private gestures that stand for a phrase.

It is experimental and off by default. Keep a trial to about 25 signs per person: wrong suggestions for unknown signs rise with every sign taught. [EVALUATION-3.1.md](EVALUATION-3.1.md) has the current results and limits, and [EVALUATION.md](EVALUATION.md) the first version's. [INTEGRATION.md](INTEGRATION.md) explains how to add it to the app.

## How it works

1. **Find the sign.** V3.1's segmenter cuts one complete sign out of the camera's landmarks: hands up, sign, hands at rest.
2. **Run V3.1 once.** The frozen network returns its general answer and a 384-number embedding of the movement.
3. **Compare with the user's signs.** Embeddings are first moved into a space where 32 directions that mostly show how one person varies are turned down (`lib/adapt/space.ts`). Each personal sign is the average of its examples there. With more than two examples, one that disagrees with the rest counts for less.
4. **Decide.** One model estimates three chances together: it is your sign, it is the general word, or it is neither. The more likely "neither" is, the less Adapt says.
5. **The user confirms.** Adapt suggests one word, offers a choice or says nothing. It never adds a word.

Learning is averaging. Nothing is trained on the user's device, V3.1's weights are only read, and adding or removing an example is immediate and exactly reversible.

When Adapt is off, it starts no worker and loads no model.

When there is no embedding (signs from the original panel, or the model did not load), Adapt compares hand landmarks with dynamic time warping instead. This is clearly weaker, and has its own calibration.

### Decision rules (`lib/adapt/arbitration.ts`)

The three chances depend on how similar the sign is to the closest personal sign, its lead over the other personal signs and over the general words, whether V3.1 names the same word, V3.1's own confidence and unknown score, and the number of examples.

| Situation | Result |
| --- | --- |
| The likelier answer passes its own bar | Suggest it |
| No answer passes, but the right one is probably among them | The user chooses |
| Anything else | No match |

- **General words.** One is only suggested when V3.1's own policy accepts it. Adapt can hold a general suggestion back, never add one. Without personal signs, the result is exactly V3.1's.
- **Other recognisers.** One without calibration (every language except ASL) can never be overruled automatically.
- **Explanations.** Every decision carries a `reason` and a sentence for the user (`explanation`).
- **Numbers.** Every fitted value is in `lib/adapt/calibration.ts`, written by `evaluation/adapt/fit_decision.py` from development signers only.

## What is checked while teaching

A recording is refused when no hands are visible, it is too short or too long, the hands are lost for more than half of it, or it is the same recording again. The user is warned, and may keep it, when part of the sign was lost or cut off, movement does not match the chosen type, it looks unlike their other examples, or it looks more like another sign.

After each take, `lib/adapt/guidance.ts` compares the takes with each other and with everything that could be confused with them. It says when another take is likely to help, when a take looks like a different sign the user taught, and when there are enough. An unusual take is not rejected: replacing genuine but unusual takes didn't help in our tests, and dropping them hurt. The app never shows these similarities as a score.

No number of recordings guarantees recognition, and the UI says so. After saving, the user tests the sign with new recordings, which are not learned.

## Learning from corrections

This is off until the user turns it on. Even then, each correction has its own tick box. The recording must pass the checks above, and the stored example keeps what SignRelay had said. Correcting a word without the tick box learns nothing. The last learning action can be undone, one at a time, back through the recent ones.

## Privacy and storage

- **On the device only.** Adapt makes no network request except loading V3.1 from the site itself. There is no account, analytics or upload.
- **What is stored.** Coordinates of the hands, arms, shoulders and seven points on the head (nose, eyes, ears, corners of the mouth) at 15 frames per second, the embedding, the label, and when and how the example was added. No video, sound or face mesh. About 7 KB per example.
- **Movement data is personal.** How someone signs may identify them. Treat a backup file like a private document.
- **Not encrypted at rest.** Anyone who can use this browser profile can read it. Profiles separate vocabularies; they do not protect them. Backups can be encrypted with a passphrase (AES-256-GCM, PBKDF2-SHA-256 with 600,000 rounds), using the browser's own Web Crypto.
- **Browsers can delete it.** Storage may be cleared when space runs out, after long disuse in some browsers, or with site data. The settings screen says this and offers a backup.
- **Damaged or newer data.** Broken records are skipped and counted, not fatal. Data from a newer version is left alone. A full disk leaves earlier data unchanged. If storage is blocked, Adapt runs in memory and says so.

| Limit | Value |
| --- | --- |
| Profiles | 12 |
| Signs | 500 |
| Examples per sign | 20 |
| Undoable learning actions | 50 |

### Existing personal signs

The original panel's signs are copied into Adapt the first time it opens. They are not changed or moved, and the original panel keeps working. Deleting one on either side removes it from the other. These older recordings can only use landmark matching, because the panel did not keep what the embedding needs, so re-teaching them helps.

## Files

| Path | Purpose |
| --- | --- |
| `lib/adapt/engine.ts` | Matching and checks between recordings |
| `lib/adapt/arbitration.ts`, `calibration.ts` | Decision rules and every fitted number |
| `lib/adapt/space.ts`, `space-data.ts` | The space personal signs are compared in |
| `lib/adapt/guidance.ts` | Teaching advice and review of saved examples |
| `lib/adapt/quality.ts` | Checks on one recording |
| `lib/adapt/clip.ts`, `descriptor.ts`, `dtw.ts` | Landmark format and landmark matching |
| `lib/adapt/asl-v31-embedder.ts` | Reads the frozen V3.1 network, hash-checked |
| `lib/adapt/store.ts`, `backend.ts`, `validate.ts`, `legacy.ts`, `backup.ts` | Storage, migration, backup |
| `lib/adapt/session.ts`, `workers/adapt.worker.ts` | Connects a camera to matching in a worker |
| `components/adapt/`, `app/adapt-lab/` | Components and the development page |
| `evaluation/adapt/` | Cohorts, protocols, benchmarks, experiments and results |
| `evaluation/tracking/`, `docs/adapt/handoff/` | Live tracking investigation, for the global recognition work |

## Tests

```bash
npx vitest run tests/adapt-
```

The browser test needs `npm run dev` in another terminal:

```bash
node tests/adapt-browser-smoke.mjs http://localhost:3000
```

It covers teaching, testing, correcting, undo, reload, deletion, encrypted backup and language separation with real IndexedDB, the real worker and real V3.1. Its hands are synthetic, so it proves the workflow, not recognition.
