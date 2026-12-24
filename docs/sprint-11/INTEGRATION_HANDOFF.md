# Adapt 5: integration handoff

For the engineer who maintains the app. Results and reasons are in [ADAPT5_REPORT.md](ADAPT5_REPORT.md). How to add Adapt to the app at all is in [docs/adapt/INTEGRATION.md](../adapt/INTEGRATION.md).

**Recommendation:** @@RECOMMENDATION@@

## What you have to do

Nothing. Merging this branch changes nothing for users: Adapt is off unless `NEXT_PUBLIC_SIGNRELAY_ADAPT=1`. With Adapt on and no engine named, it gives exactly the answers of Adapt 3.1 (PR #74): 0 differences in 74,092 development tests.

The translator UI, layouts, onboarding, the app's own recognition worker (`recognition.worker.js`, byte for byte) and the global models are untouched.

## Choosing a configuration

```bash
NEXT_PUBLIC_SIGNRELAY_ADAPT=1 NEXT_PUBLIC_SIGNRELAY_ADAPT_ENGINE=v31-v4l-adapt5 npm run build:firebase
```

| Name | General words | Taught signs | Rules | Use |
| --- | --- | --- | --- | --- |
| `v31-adapt31` | V3.1 | V3.1 | Adapt 3.1 | **Default** |
| `v31-adapt42` | V3.1 | V3.1 | Adapt 4.2 | Comparison |
| `v31-adapt5` | V3.1 | V3.1 | Adapt 5 | Comparison |
| `v4l-adapt31`, `v4l-adapt42`, `v4l-adapt5` | V4 L | V4 L | 3.1, 4.2 or 5 | Comparison |
| `v31-v4l-adapt5` | V3.1 | V4 L | Adapt 5 | **Experimental candidate** |

- **An unknown name** stops the build. At run time it means the default, so nobody loses access to their signs.
- **Public builds contain V4 L only** when Adapt is on and the name includes `v4l`. `scripts/exclude-private-routes.mjs` removes it from every other export.
- **To try one without a new build,** open `/adapt-lab?engine=v31-v4l-adapt5` in a private or development build.
- **In code,** pass `configuration` to `<AdaptProvider>` or as the fourth argument of `new AdaptSession(...)`.

## How it runs

1. The worker loads V3.1 and starts answering, as today.
2. When the first saved sign with a recording exists, it also loads V4 L. Until then V4 L costs nothing.
3. V4 L reads the saved recordings, 8 at a time. V3.1 keeps matching meanwhile. `session.status.updating` counts down, and `VocabularyManager` shows it.
4. When all are read, the worker switches. V3.1 stays loaded, because it still supplies the general words.

If V4 L can't be downloaded, or a file isn't the reviewed one, Adapt goes on with V3.1 and 3.1's rules.

@@COST@@

## Saved signs are safe

| Situation | What happens | Tested by |
| --- | --- | --- |
| Upgrade | Recordings, labels and settings stay as they are. V4 L's embeddings are added beside V3.1's | `evaluation/adapt/migration-5.ts`, from the real stores of PR #74 and PR #79 |
| Downgrade, also to an older app | V3.1's embeddings are still there, so nothing is lost. PR #74's app drops V4 L's; they are made again after the next upgrade | same |
| Page closed during the update | What was read is saved every 1.5 seconds. The next visit goes on from there | `tests/adapt-v4l-smoke.mjs`, in Chromium |
| Storage full | The new embeddings stay in memory for this visit, and are stored once there is room. Nothing old is removed | `tests/adapt-configurations.test.ts` |
| V4 L can't be loaded | V3.1 goes on matching everything | both |
| Two models with vectors of the same size | Never compared: every embedding carries the id of its exact model | `tests/adapt-configurations.test.ts` |
| A recording V4 L can't read | It stays, and is matched by landmarks. `session.review()` lists it as `unread` | same |
| Signs from the original panel | No recording in this format, so landmarks only, as today. Teaching them again helps | `tests/adapt-store.test.ts` |

**To go back,** build with `NEXT_PUBLIC_SIGNRELAY_ADAPT_ENGINE` unset or `v31-adapt31`. No data step is needed.

## New in the API

All optional. Existing code keeps working.

- `AdaptSession(..., configuration)` and `<AdaptProvider configuration>`.
- `session.review()` can return two more notes: `unread` (this model can't read the recording) and `one-hand` (the tracker lost the second hand). `VocabularyManager` has the wording.
- `Tuning.words`, `Tuning.twins` and `Tuning.limitsAlone`, for people who fit a new model.

## Settings to keep together

@@LIMITS@@

These limits belong to exactly these model files. Don't change one alone, and don't copy them to another model.

## Adding a later model

1. Write a provider like `lib/adapt/asl-v4l-embedder.ts`, about 40 lines, with pinned file hashes in `lib/adapt/pinned.ts` style.
2. Fit its numbers with `evaluation/adapt/v5/fit5.py`. This uses development signers only.
3. Add a name to `lib/adapt/configurations.ts` and `scripts/adapt-engines.mjs`. A test keeps the two lists equal.
4. Compare it with `benchmark-5.ts` and `score5.py`, on people it has never met. Check that with `evaluation/adapt/v5/audit.py`.

## Checks to run after merging

```bash
npx vitest run tests/adapt-
```

```bash
node tests/adapt-v4l-smoke.mjs http://localhost:3100
```

The second needs a private build being served, as in `.github/workflows/adapt-browser.yml`.

- `public/workers/recognition.worker.js` must stay the file the main app ships.
- After `NEXT_PUBLIC_SIGNRELAY_ADAPT=1 npm run build:firebase`, `out/models/asl-v4l` must not exist.

## Not done

@@NOTDONE@@
