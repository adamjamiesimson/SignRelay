# SignRelay Adapt

Adapt lets a person teach SignRelay their own signs from a few recordings, on their own device. It covers their way of signing a word, name signs, community signs, and private gestures that stand for a phrase.

It is experimental and off by default. [EVALUATION.md](EVALUATION.md) has the measured results and limits. [INTEGRATION.md](INTEGRATION.md) explains how to add it to the app.

## How it works

1. **Find the sign.** V3.1's segmenter cuts one complete sign out of the camera's landmarks: hands up, sign, hands at rest.
2. **Run V3.1 once.** The frozen network returns its general answer and a 384-number embedding of the movement.
3. **Compare with the user's signs.** Each personal sign is the average embedding of its approved examples. The score is the similarity, plus the lead over the closest competitor: another personal sign or any general word.
4. **Decide.** Both answers are turned into an estimated chance of being right, then combined by a short list of rules.
5. **The user confirms.** Adapt suggests one word, offers a choice or says nothing. It never adds a word.

Learning is averaging. Nothing is trained, V3.1's weights are only read, and adding or removing an example is immediate and exactly reversible.

When there is no embedding (signs from the original panel, or the model did not load), Adapt compares hand landmarks with dynamic time warping instead. This is clearly weaker, and has its own calibration.

### Decision rules (`lib/adapt/arbitration.ts`)

| Situation | Result |
| --- | --- |
| Both name the same word | Suggest it |
| General model accepts a word, no personal sign comes close | Suggest the general word |
| They disagree, and personal is at least 0.9 and leads by 0.1 | Suggest the personal sign, keep the general word as an alternative |
| They disagree otherwise | The user chooses |
| No general answer, personal at least 0.9 | Suggest the personal sign, or a choice if two are that close |
| No general answer, personal 0.3 to 0.9 | Offer it as a choice |
| Anything else | No match |

Raw scores are never compared across methods. A recogniser without calibration (every language except ASL) can never be overruled automatically. Every decision carries its rule (`reason`) and a sentence for the user (`explanation`).

## What is checked while teaching

A recording is refused when no hands are visible, it is too short or too long, the hands are lost for more than half of it, or it is the same recording again. The user is warned, and may keep it, when part of the sign was lost or cut off, movement does not match the chosen type, it looks unlike their other examples, or it looks more like another sign.

No number of recordings guarantees recognition, and the UI says so. After saving, the user tests the sign with new recordings, which are not learned.

## Learning from corrections

This is off until the user turns it on. Even then, each correction has its own tick box. The recording must pass the checks above, and the stored example keeps what SignRelay had said. Correcting a word without the tick box learns nothing. The last learning action can be undone, one at a time, back through the recent ones.

## Privacy and storage

- **On the device only.** Adapt makes no network request except loading V3.1 from the site itself. There is no account, analytics or upload.
- **What is stored.** Hand and upper-body coordinates at 15 frames per second, the embedding, the label, and when and how the example was added. No video, sound or face mesh. About 7 KB per example.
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
| `lib/adapt/quality.ts` | Checks on one recording |
| `lib/adapt/clip.ts`, `descriptor.ts`, `dtw.ts` | Landmark format and landmark matching |
| `lib/adapt/asl-v31-embedder.ts` | Reads the frozen V3.1 network, hash-checked |
| `lib/adapt/store.ts`, `backend.ts`, `validate.ts`, `legacy.ts`, `backup.ts` | Storage, migration, backup |
| `lib/adapt/session.ts`, `workers/adapt.worker.ts` | Connects a camera to matching in a worker |
| `components/adapt/`, `app/adapt-lab/` | Components and the development page |
| `evaluation/adapt/` | Cohort, protocol, benchmark and results |

## Tests

```bash
npx vitest run tests/adapt-
```

The browser test needs `npm run dev` in another terminal:

```bash
node tests/adapt-browser-smoke.mjs http://localhost:3000
```

It covers teaching, testing, correcting, undo, reload, deletion, encrypted backup and language separation with real IndexedDB, the real worker and real V3.1. Its hands are synthetic, so it proves the workflow, not recognition.
