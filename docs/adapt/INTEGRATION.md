# Adding SignRelay Adapt to the app

Adapt is a separate module. It does not import the translator UI, and the translator UI does not import it. You need three things from it: the store, the session and, if you want them, the ready-made components.

| Path | What it is |
| --- | --- |
| `lib/adapt/index.ts` | Public API: `AdaptStore`, `AdaptSession`, types, backup |
| `components/adapt/index.ts` | React components for teaching, testing, correcting, vocabulary and settings |
| `app/adapt-lab/page.tsx` | Working example of everything below. `npm run dev`, then open `/adapt-lab` |
| `workers/adapt.worker.ts` | Matching, built by `npm run build:worker` |

## Turn it on

Set `NEXT_PUBLIC_SIGNRELAY_ADAPT=1` when building. Without it, `ADAPT_ENABLED` is `false`, the worker is left out of public exports, and nothing changes for users. `/adapt-lab` is never part of a public export.

```tsx
import { ADAPT_ENABLED } from "@/lib/adapt";
{ADAPT_ENABLED && <AdaptProvider language={language}>…</AdaptProvider>}
```

## Feed it the camera

Adapt does not open a camera or run a tracker. Give it the frames you already have:

```tsx
const { session } = useAdapt();
// In the tracker's onFrame:
session?.pushFrame(frame);                                   // ASL: V3.1 features are used as they are
session?.pushFrame(frame, video.videoWidth / video.videoHeight); // other languages: pass the aspect ratio
// When the camera stops, tracking is lost or the user pauses:
session?.reset();
```

It finds each complete sign (hands up, sign, hands at rest) and reports one result for it.

## Show a result

```tsx
useEffect(() => session?.onResult(({ recognition }) => {
  const { outcome, choice, alternatives, reason, explanation } = recognition.decision;
}), [session]);
```

| `outcome` | Meaning | What the UI should do |
| --- | --- | --- |
| `suggest` | One clear answer | Show `choice.text` for the user to add |
| `choose` | One or two plausible answers | Offer `choice` and `alternatives` |
| `none` | Nothing reliable | Keep what you show today |

- **Never add a word without the user.** V3.1 words are suggestions today, and personal ones are no more certain.
- **Label gestures.** When `choice.kind === "gesture"`, show that it is the user's own gesture and not sign-language vocabulary. `SIGN_KIND_LABELS` has the wording.
- `choice.source` is `general`, `personal` or `both`. `reason` names the rule that decided. `explanation` is a sentence you can show.
- `choice.confidence` is an estimate fitted on a small group of signers. Don't show it as a percentage.

`<CorrectPrediction onAccept={addWord} onCorrect={addWord} />` does all of this.

### Run one matcher and one model

`recognition.worker.ts` still matches signs from the original panel and gives them priority. When Adapt is on, send that worker an empty list in its `templates` message, or both will answer. Adapt has already copied those signs.

For ASL, don't start `recognition.worker.ts` at all while Adapt is on. Adapt runs the same V3.1 model with the same policy on the same frames, and its result already contains the general answer. Running both loads the model twice. That costs a second download and, more importantly, up to about 300 MB of browser memory.

If the user turns Adapt off, `session.status.state` becomes `"off"`: its worker stops, nothing is downloaded and `pushFrame` does nothing. Start `recognition.worker.ts` again at that point, exactly as today.

```ts
session.onStatus(() => session.status.state === "off" || session.status.state === "failed" ? startGeneralWorker() : stopGeneralWorker());
```

### Languages other than ASL

Adapt has no general vocabulary for these. Tell it what your recogniser said about the same sign:

```ts
session.setGeneralSource(() => latest && ({ label: latest.gloss, accepted: true, confidence: null, alternatives: [] }));
```

Use `confidence: null`. Those scores are not calibrated against personal matches, so in a conflict Adapt asks the user instead of picking a winner.

## Teach, correct and manage

```tsx
<AdaptProvider language={language} fallback={<Loading />}>
  <TeachSign cameraReady={ready} />          {/* pass sign={…} to add examples */}
  <CorrectPrediction onAccept={addWord} onCorrect={addWord} />
  <VocabularyManager onAddExamples={openTeaching} />
  <DataControls />                            {/* on/off, corrections, profiles, backup, storage, delete */}
</AdaptProvider>
```

`TeachSign` tells the user when another take is likely to help, when a take looks like a different sign they taught, and when they have enough. To build your own screen, call `session.guide(target)` after each take and show `message`. `session.review()` lists saved examples worth a second look. `session.insights()` says which signs are easily mixed up, which have the same movement, and whether one more example would help. All of these return `null` or nothing when signs are compared by landmarks only. The values in `measured` are similarities, not chances of being right, so don't show them.

Styles use the tokens in `globals.css` and the existing `.button`, `.tag` and `.notice` classes. To build your own UI, call the store:

```ts
const store = await AdaptStore.open();
await store.learn({ language: "asl", label: "Adam", kind: "name" }, [{ clip: observation.packed }], "teach");
await store.learn({ signId }, [{ clip: observation.packed }], "correction", shownWord); // throws unless correctionLearning is on
await store.undoLastLearning();
await store.deleteExample(id); await store.deleteSign(id); await store.resetProfile(); await store.deleteEverything();
await store.updateSettings({ enabled: false });
```

### When signs are mixed up

- `guide(...).affects` lists other signs that would become harder to recognise if these takes were saved. Say so before the user saves.
- When a user corrects one of their signs to another, call `session.noteConfusion({ meantId, shownId })`. It is kept in memory for this visit only and nothing is learned. After the second time, `insights().confusions` has one thing to do: record one more example, or nothing, because both signs are the same movement.
- A decision with `reason: "same-movement"` offers two taught signs that look alike. Show both.

`CorrectPrediction`, `TeachSign` and `VocabularyManager` do this already.

### When the global model changes

While `session.status.updating` is a number, a new model is reading that many saved recordings. Matching goes on with the older one. See [V4-HANDOFF.md](V4-HANDOFF.md).

Call `learn` only from a button the user pressed for that recording. A prediction the user has not corrected is not a label, and pressing "add word" is not permission to learn.

Failures throw `AdaptError` with a `code` (`quota`, `unavailable`, `newer-version`, `invalid`, `disabled`, `limit`, `duplicate`, `passphrase`, `not-found`) and a message you can show. If the matching worker fails twice, `session.status.state` is `"failed"` and `recognise` rejects; keep using your general recogniser.

## Clear local data

`clearCalibrationTemplates()` now also deletes Adapt's database, so the app's existing "Clear local data" control covers it.

## Merging with the integration branch

[PR #76](https://github.com/adamjamiesimson/SignRelay/pull/76) already contains Adapt 3.1 with small changes. A trial merge gives four conflicts: `components/adapt/index.ts`, `lib/adapt/session.ts` (both sides added a field to `Observation`: keep `took` and `endedAt`), `next.config.ts` and `scripts/prepare-export.mjs` (both added a flag). Keep both sides in each.

## Before you ship it

- Update the privacy page. Personal signs are stored in the browser until the user deletes them, as coordinates of the hands, arms, shoulders and seven points on the head.
- Read the limits in [EVALUATION-4.0.md](EVALUATION-4.0.md), and test with signers of the languages you turn it on for.
