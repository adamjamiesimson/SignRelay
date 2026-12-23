# Sprint 04: integration

Branch `sprint/signrelay-integration`, on `main` at `345a94d`. It combines the experience redesign ([PR #73](https://github.com/adamjamiesimson/SignRelay/pull/73) at `dfb043e`), SignRelay Adapt ([PR #74](https://github.com/adamjamiesimson/SignRelay/pull/74) at `1d5b9f4`) and Recognition Intelligence ([PR #75](https://github.com/adamjamiesimson/SignRelay/pull/75) at `72eb6ea`). Nothing from the competing redesign in PR #72 was taken. Later work on #74 and #75 is not included.

## What a person gets

**A queue of suggestions.** Recognised words wait in signing order below the camera. A new word never replaces one that is being reviewed. Each can be added, rejected or corrected, in any order, and lands in the transcript where it was signed. The same word can appear twice. Words from an earlier session, another language or a hidden tab are dropped. Speech happens only after a word was added.

**Every word is confirmed, in every language.** On `main`, words from the older recognisers (for example BSL) and signs taught in the original panel went straight into the transcript and could be spoken at once. They now wait like all others. This is the one behaviour change that reaches the public build.

**Settings → Recognition**, in preview builds: Standard, Improved recognition, Signing without pauses, Learn my signs. See [RECOGNITION_DEFAULTS.md](../RECOGNITION_DEFAULTS.md).

**Learn my signs** puts Adapt inside the approved design. The My signs tab holds teaching, quality feedback, testing, the vocabulary, backup, restore, reset and deletion, and says how well it works. Correcting a word can also teach the movement, if the person switched that on and ticks it for that word. "Undo learning" takes it back.

**Tracking without WebGL.** MediaPipe needs WebGL to hand pictures to its CPU path, so SignRelay did not start in browsers without it. `lib/cpu-image-canvas.ts` gives it an in-memory replacement. Landmarks were identical on the 8 frames compared with and without WebGL. No browser security setting changes.

## One recogniser at a time

| Choice | Workers beside the tracker | Original personal matcher |
| --- | --- | --- |
| Standard, Improved, Without pauses | `recognition.worker` | On |
| Learn my signs, ASL | `adapt.worker` only | Not started |
| Learn my signs, other languages | `adapt.worker`, and `recognition.worker` with an empty template list. Its word goes to Adapt, which gives one answer | Empty |
| Learn my signs, but Adapt cannot start | `recognition.worker` | On again, with a message |

## Tracking and PR #75

The landscape patch from [TRACKING.md](../adapt/handoff/TRACKING.md) applies to this branch. 209 PopSign test clips, 640×480 landscape, every frame tracked by the shipped worker in Chromium:

| | Right, of 150 known signs | Wrong words | Suggested for 59 clips of unknown signs |
| --- | --- | --- | --- |
| `main` | 64 (42.7 %) | 8 | 7 |
| Integrated, Standard | 64, every event identical to `main` | 8 | 7 |
| Improved, tracker unchanged | 65 (43.3 %) | 8 | 7 |
| Improved with the landscape patch | 70 (46.7 %) | 6 | 8 |
| Standard, 450 ms stall every 2 s | 8 (5.3 %) | 2 | 0 |
| Improved, same stalls, tracker unchanged | 46 (30.7 %) | 9 | 4 |

The patch gained 9 signs and lost 4. That direction agrees with TRACKING.md, but chance could explain it. It also cuts off signs wider than the middle square. It is therefore part of Improved and not of Standard. Adapt keeps the tracker it was evaluated with.

## Checks

| Check | Result |
| --- | --- |
| Types, lint, repository policy, secret scan, rendered export | Pass |
| Dependency advisories | 0. The updates from #73 to #75 suffice, and no check was relaxed |
| Unit tests | 1106 pass, 1 skipped (a skip already on `main`) |
| Builds: production, offline demo, rehearsal, preview, Adapt lab | Pass |
| 14 existing browser smokes, including WCAG A and AA on the main screens, offline use and faults | Pass |
| `adapt-browser-smoke` | Pass |
| `integrated-journey-smoke` (new) | Pass, with no WCAG A or AA violations on 8 new screens in light and dark |
| `camera-reliability-smoke` (new), Standard and Learn my signs | Pass, also without WebGL and on one processor core |

`integrated-journey-smoke` covers the queue, each choice, teaching, testing, using, correcting, undoing, returning later, backup, reset, restore and clearing. Its hand movements are synthetic. `camera-reliability-smoke` covers refused, missing and busy cameras, unplugging, another camera taking over and hidden tabs.

Two existing smokes expected words in the transcript without confirmation. They now check that the words wait and nothing is spoken, then add them. `fault-injection-smoke` now records a short-lived message instead of polling for it.

**Compared with `main`** (production build, headless Chromium without a graphics card, 4 cores):

| | `main` | Integrated |
| --- | --- | --- |
| Frames per second to the recogniser, clip of a person signing | 13.9 (13.5–14.2) | 13.3 (13.0–13.9) |
| Median tracking time per frame | 57–62 ms | 57–62 ms |
| Largest paint on the first page | 92–96 ms | 64–72 ms |
| JavaScript / CSS / fonts and images | 657 / 55 / 303 KB | 695 / 60 / 103 KB |

Each recognition network is downloaded once. Later loads are confirmed by the server and read from the browser cache.

## What is not proven

- **No live signer has used this build.** Browser tests use fake cameras, synthetic movements and recordings.
- **No real phone, Safari or Firefox** was tested. Phone layouts were checked in Chromium.
- **Real device switching** was simulated with two fake cameras.
- Deaf signers and people using assistive technology have not reviewed the new flow.

## Known limits and regressions

- Frame rate may be slightly lower than `main` (about 4 % here, runs overlap).
- Improved recognition accepts a few more unknown signs on webcam recordings.
- Signing without pauses gives many wrong words (152 in the sprint 02 test).
- Learn my signs takes about 1 in 10 untaught signs for a taught one with 25 signs, uses about 180 MB more memory and stores hand and body coordinates unencrypted in the browser.
- There is no camera picker. After unplugging, the browser's default camera is used.
- "Undecided" results wait outside "Add all", because a person has to choose.

## Readiness

| Part | Assessment |
| --- | --- |
| Redesign, queue, Standard recognition, no-WebGL support | Candidate for production after a session with real signers on real devices |
| Improved recognition | Owner's decision: large gain with stalls against more false activations |
| Learn my signs | Preview only |
| Signing without pauses | Preview only, not close to ready |

## Rollback

1. **One person:** Settings → Recognition → Standard. Taught signs are kept.
2. **One preview:** build with `NEXT_PUBLIC_SIGNRELAY_EXPERIMENTS=0`.
3. **Before a merge:** nothing to do. `main` and production are untouched.
4. **After a merge:** `git revert -m 1 <merge commit>`, then the normal release. On Firebase the previous release can be restored from the Hosting history at once.
5. **Stored data:** transcripts and settings keep their format, and the added `order` field is ignored by `main`. Signs taught with Adapt are in their own database, which `main` does not read. Download a backup first.

## Screenshots

In [screenshots](screenshots). The person is a drawing used as the camera picture. The suggestions in 1, 2 and 9 were written by the test, and the taught signs in 4 to 8 are synthetic movements. None shows real recognition.
