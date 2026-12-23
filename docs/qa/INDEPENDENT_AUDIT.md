# Independent quality audit

Sprint 08, 23 December 2026. **Verdict: not ready for production.** With this branch merged, SignRelay is ready for supervised sessions with real signers. [Why, and what is missing](RELEASE_READINESS.md).

- **26 confirmed defects.** 14 are fixed on this branch, 5 were already fixed in [PR #76](https://github.com/adamjamiesimson/SignRelay/pull/76), and 7 are open, none above P2. [Register](DEFECT_REGISTER.md).
- **Worst findings:** a reload lost the whole transcript. A word that had been removed or corrected was still spoken. In four languages, and for taught signs, words were spoken before anyone had agreed to them.
- **Not tested:** real signers, real phones, Safari, real microphones and speakers, screen reader users. Nothing here says how often recognition is right.

## What was tested

| Code | Commit | How |
| --- | --- | --- |
| `main` | `345a94d` | Install, types, lint, unit tests, build. No defects reproduced in its interface |
| PR #73, redesign | `dfb043e` | Full audit. This is where the defects were found |
| PR #76, integration | `55bf025` | The whole suite, on an unmodified build |
| This branch, on top of PR #76 | see the pull request | The whole suite, all existing browser checks, three engines, timing and long runs |

PR #74 and PR #75 were tested as part of #76. `sprint/signrelay-v4`, `sprint/adapt-v4` and `sprint/dataset-intelligence` were not audited. This branch adds no merge conflict with any of them. Four conflicts between #76 and `adapt-v4` exist without it.

## The existing tests

Before any change, `main` passed 948 unit tests with 1 skipped. #76 passes 1106. All 21 existing browser checks pass on this branch. `showcase-visual-parity.mjs` was not run.

| Kind | Examples | What a pass means |
| --- | --- | --- |
| Real behaviour, no stand-ins | `offline-vision-smoke`, `lse-`, `rsl-`, `bdsl-browser-smoke`, `asl-packed-model-browser-smoke` | The shipped models load and run in Chrome |
| Real interface, invented results | `workspace-browser-smoke`, `integrated-journey-smoke`, `fault-injection-smoke`, `gitex-rehearsal-smoke` | The page handles results correctly. Nothing about recognition |
| Unit tests with a mocked browser | `vision-engine`, `asl-v3-tracker`, `recognition-worker`, `landmark-model-loader` | The logic is right if the browser behaves as assumed. QA-005 and QA-007 passed all of them |
| Synthetic movements | Most `asl-*` tests | Rules are stable. Not accuracy |
| Source text or files | Parts of `landing-honesty`, `lse-activation`, `arbitration` | A sentence or setting exists, not that it works |
| Skipped | One opt-in experiment | Nothing |

**Tests that passed although people were affected:**

- Two checks required words to be added without confirmation, so they protected QA-003. #76 has corrected them.
- No test reloaded the page with words in the transcript (QA-001), or removed a word while speech was playing (QA-002).
- No test slowed the model download down (QA-006), or ran another engine than Chrome (QA-007).

**Flaky:** browser checks picked a random debugging port and sometimes met an occupied one. The launcher now lets Chrome choose. Several older checks still wait for fixed times, and could fail on a slow machine.

**No existing test was weakened.** `privacy-storage.test.ts` now also expects the kept transcript to be cleared.

## Results by area

| Area | Result |
| --- | --- |
| First use and return | Introduction completes with and without a camera, survives a refresh at every step, and leaves no example words behind |
| Transcript | 30 words with repeats keep their order, 300 stay usable, ten rapid presses add one word once |
| Speech | Only words in the transcript are heard, in their corrected form. Failure and missing voices are shown |
| Recognition messages | Late, stopped and older-session results are ignored. Words stay in signing order however they are decided. More than 24 waiting words are refused with a message |
| Camera | Six kinds of failure explained and recoverable, also unplugging, a frozen picture and an abandoned permission prompt. Ten quick restarts leave no camera or worker behind |
| Taught signs | Up to three examples, kept per language, deleted completely. A recording without hands is refused |
| SignRelay Adapt | Ten damaged backup files refused or skipped safely. Two tabs keep each other's profiles and respect deletion |
| Storage | Full, blocked and damaged storage keep the translator working |
| Offline | Losing the connection during use changes nothing. A return visit fails (QA-011) |

**Recorded signing.** A 32-second reel of five PopSign development clips ran through the camera, tracker and shipped model. "Yes", "No" and "Please" were suggested in order, "Hello" and "Thank you" were not, and nothing wrong was suggested. Which of the three appears varied between runs. Five clips show that the parts work together. They are **not an accuracy measurement**.

## Browsers

| | Chrome (Linux) | Firefox 153.9 ESR (Linux) | WebKitGTK 2.52.6 (Linux) |
| --- | --- | --- | --- |
| Pages, introduction, transcript, layout | Pass | Pass | Pass |
| Hand tracking, simulated camera | Pass | Pass, 67 ms median | Pass, about 76 ms. Crashed in 1 of 7 runs (QA-027) |
| Recognition model starts | Pass | Pass | Pass after about 48 s, only with the QA-007 fix |
| Speech | Pass with a stand-in voice | No voices here; explained | No speech support; explained |
| Kept transcript, removed word stays silent | Pass | Pass | Pass |

WebKitGTK shares its engine with Safari, but not its camera, voices, permissions or graphics. **Safari, iOS, Android, Edge and Windows are untested.**

**Sizes:** 320×568, 375×667, 390×844, 430×932, 844×390, 768×1024, 1024×768, 1366×768, 1440×900, 1920×1080 and 2560×1440, plus 1366×768 at 200 % and 400 % zoom. No page scrolls sideways and no control is covered or out of reach. The on-screen keyboard and touch on a real phone are untested.

## Accessibility

Checked against parts of WCAG 2.2 AA. **Automated checks do not prove that SignRelay conforms.**

| Passes here | Needs people |
| --- | --- |
| axe-core on the public pages, the translator and the states other suites skip | Whether announcements help or interrupt with NVDA, JAWS, VoiceOver and TalkBack |
| A whole conversation by keyboard, with focus kept (QA-022) | Whether deaf and hard-of-hearing people understand every state without help |
| Every recognition state differs in words, not only colour | Whether fluent signers agree with the wording and the labels |
| "Speaking…" is visible, so speech can be noticed without hearing it | Whether a 24-word queue is manageable while signing |
| Targets of at least 24 px, reduced motion, high contrast, 200 % text, 400 % zoom | Voice control and switch access |
| Arabic runs right to left | Arabic readers' review. The interface itself is only in English |

## Privacy

A full session made 42 requests, all for the site's own files. It sent no picture, landmark or word, and never asked for the microphone.

| Where | What | Removed by |
| --- | --- | --- |
| Memory only | Camera pictures, landmarks, words waiting for review | Closing the page |
| Local storage | Kept transcript (new), last eight saved transcripts, settings, language, introduction progress, theme, recognition choice in previews | Clear local data |
| IndexedDB | Taught signs: words and movement coordinates, no pictures. Adapt has its own database in previews | Clear local data, or one at a time |
| HTTP cache | Site files and models | The browser |
| Local storage and cookies, only where analytics is configured | Analytics choice, Google identifiers after Allow | Cookie choices. Clear local data keeps the choice, as the policy says |
| Other companies | Text to speak, if the chosen voice is an online one. Model files from jsDelivr or Google, only if the site's own copy fails. The host sees addresses and requested files | Not under SignRelay's control; all three are in the policy |

Every stored item was compared with the privacy policy, and none was missing. Google Analytics itself was not tested, because this build has no measurement ID.

## Running the checks

```bash
npm ci && npm run build
```

```bash
npm run qa -- /path/to/chrome --jobs 2
```

| Command | Time | Purpose |
| --- | --- | --- |
| `npm run qa -- <chrome>` | About 4 min with `--jobs 2` | Every pull request. Also runs in `independent-qa.yml` |
| `npm run qa -- <chrome> --area camera --only "unplugged"` | Seconds | One check |
| `npm run qa -- <chrome> --area performance` | About 3 min, on an idle computer | Timing. `QA_CAMERA=clip.y4m` uses a recording |
| `QA_SOAK_MINUTES=60 npm run qa -- <chrome> --area soak` | As set | Long sessions |
| `npm run qa:cross-browser -- firefox <geckodriver> <firefox>` | About 3 min | Firefox. For WebKit: `webkit <WebKitWebDriver> <MiniBrowser>` |
| `node tests/qa/adapt-hostile.mjs <address>` | 20 s | Adapt with damaged files. Needs a build with `/adapt-lab` |

A check for an open defect carries its ID and is expected to fail. When it starts to pass, the run fails until the marker is removed, so the register can't go stale.
