# Defect register

Sprint 08, independent QA. 26 confirmed defects and 1 unconfirmed observation.

> **Update, sprint 09 (24 December 2026):** all 26 are resolved on `sprint/signrelay-integration`. Rows marked "Sprint 09" were changed there. The [resolution matrix](../sprint-09/RELEASE_HANDOFF.md#defects) lists each one with its commit and its check before and after. The text below otherwise stays as the auditor wrote it.

| | P0 | P1 | P2 | P3 |
| --- | --- | --- | --- | --- |
| Fixed on this branch | 2 | 2 | 8 | 2 |
| Already fixed in [PR #76](https://github.com/adamjamiesimson/SignRelay/pull/76), confirmed here | 1 | 2 | 2 | 0 |
| Open at the end of sprint 08, resolved in sprint 09 | 0 | 0 | 3 | 4 |

- **Tested commits.** "#73" is `sprint/experience-redesign` at `dfb043e`. "#76" is `sprint/signrelay-integration` at `55bf025`. "Here" is `sprint/independent-qa`.
- **Environment**, unless a row says otherwise: headless Chrome in a Linux container, production export, simulated camera. Recognition results were written by the check; none is accuracy evidence.
- **Regression test** names a check in `tests/qa/<area>.mjs`. Run one with `npm run qa -- /path/to/chrome --area <area> --only "<words from its title>"`.
- **Verified** means that the check failed on the affected commit and passes here.
- **P0**: data loss, unintended speech or an unusable core. **P1**: major function broken with no practical way out. **P2**: a significant problem with a way round. **P3**: minor.

**The live site is affected too.** By reading its code, `main` (`345a94d`) has the same paths for QA-001, QA-002 and QA-003. They were not reproduced on production.

## P0

### QA-001 The transcript is lost when the page reloads or closes
- **Affected:** #73, #76. **Status:** fixed in `ba5d9cb`, verified.
- **Steps:** add words, then reload, or close the tab and return. **Expected:** the words are still there. **Actual:** an empty transcript, with nothing in History.
- **Cause:** words were stored only by Save & clear or a language change.
- **Fix:** the transcript on screen is kept in `signrelay.transcript.v1`, listed in the privacy policy and removed by Clear local data.
- **Test:** transcript, "survive a page reload", "does not come back"; session, all checks.
- **Sprint 09:** the owner did not accept keeping unsaved words on the device by default. They now live in the tab (session storage) and survive a reload. Keeping them after the tab closes is a choice in Settings, off by default.

### QA-002 A word removed, undone or corrected is still spoken
- **Affected:** #73, #76. **Status:** fixed in `8ff14cb`, verified.
- **Steps:** turn on Speak each word, add two words quickly, remove or correct the second while the first is spoken. **Expected:** only what the transcript says is heard. **Actual:** the removed word, or the mistake, is spoken.
- **Cause:** words went straight into the browser's speech queue, where they can't be changed.
- **Fix:** `lib/speech-queue.ts` holds them until their turn and follows the transcript.
- **Test:** speech, four checks; `tests/speech-queue.test.ts`; also run in Firefox and WebKit.

### QA-003 Words are added and spoken without a decision
- **Affected:** #73, for taught signs and for BSL, ISL, LSE and PSL. **Status:** fixed in #76 (`49a3a64`), confirmed here.
- **Steps:** turn on Speak each word and sign in one of these languages. **Expected:** "Nothing joins your sentence until you add it", as the introduction promises. **Actual:** the word is in the transcript and has been spoken.
- **Test:** recognition, five "waits for the person" checks.

## P1

### QA-004 A press lands on a word that has just replaced another
- **Affected:** #73. **Status:** fixed in #76, where new words wait behind the current one.
- **Steps:** press Add within a moment of a new suggestion. **Actual:** the word added was on screen for about 60 ms.
- **Test:** transcript, "a click aimed at one word".

### QA-005 Without WebGL, the camera fails in a loop with advice that can't help
- **Affected:** #73. **Status:** fixed in #76 (`573a447`), confirmed here.
- **Steps:** start Chrome with `--disable-3d-apis --disable-software-rasterizer`. **Actual:** "Check your connection and start the camera again", forever.
- **Cause:** MediaPipe passes pictures through WebGL even on its CPU path. This is also why browsers without software WebGL failed in CI.
- **Now:** tracking runs without WebGL in Chrome, and in WebKitGTK, whose workers have none.
- **Test:** camera, "a computer without WebGL".

### QA-006 "Ready. Show your hands to begin" while signs can't be recognised
- **Affected:** #73, #76. **Status:** fixed in `5b28baa`, verified. [Picture](evidence/QA-006-loading.png).
- **Steps:** first visit on a slow connection, or block `/models/asl-v31/`. **Actual:** the page said Ready for about half a minute at 10 Mbit/s while every sign was lost. It also said Ready when the model had failed.
- **Fix:** the worker reports that it is preparing. The page says "Loading recognition. The first time can take a minute."
- **Test:** offline, "while the recognition model downloads", "can't load is reported".

### QA-007 A slow start of the model is treated as a crash
- **Affected:** #73; the same code is in #76. **Environment:** WebKitGTK 2.52.6. **Status:** fixed in `5b28baa`, verified.
- **Steps:** open the translator where starting the model takes more than 8 s. **Actual:** the worker is restarted three times, then "Recognition unavailable". WebKitGTK needs about 48 s, so recognition could never start.
- **Fix:** 90 s are allowed while the model is preparing, 8 s after that.
- **Test:** cross-browser, "the recognition model loads and runs"; `tests/recognition-session.test.ts`.

## P2

| ID | Defect | Affected | Status | Regression test |
| --- | --- | --- | --- | --- |
| QA-008 | A second sign silently replaces one that is still undecided | #73 | Fixed in #76 | recognition, "silently replace", "signing order" |
| QA-009 | Automatic speech that fails says nothing. Nothing visible shows that speech is playing. Spanish words are read by an English voice without a word about it | #73, #76 | Fixed in `8ff14cb`, verified | speech, three checks |
| QA-010 | The camera stays on for as long as the tab is hidden, although nothing is analysed | #73, #76 | Fixed in `3eb06d5` (off after a minute, with a message), verified | camera, "a hidden tab" |
| QA-011 | A return visit without a connection shows the browser's error page. A paused camera can't restart offline. [Picture](evidence/QA-011-offline.png) | #73, #76 | Sprint 09: fixed with a service worker, verified | offline, "a return visit" |
| QA-012 | A waiting suggestion is not announced to screen readers | #73 | Fixed in #76 | accessibility, "is announced" |
| QA-013 | No way to choose between cameras. A person with a laptop and a USB camera gets the browser's default | #73, #76 | Sprint 09: fixed, camera choice and switch, verified | camera, "another camera" |
| QA-014 | One saved session with a damaged date crashes the page on every visit | #73, #76 | Fixed in `144c648`, verified | storage, "damaged saved data" |
| QA-015 | Signs recognised unseen during the introduction wait for a decision once it closes | #73, #76 | Fixed in `ad68b8b`, verified | recognition, "during the introduction" |
| QA-016 | The page claimed that it works offline after loading, which is not true (QA-011) | #73, #76 | Fixed in `6be3a07` | Read by a person |
| QA-017 | A long suggestion pushes the note and controls over each other at small sizes. [Picture](evidence/QA-017-long-suggestion-320.png) | #73, #76 | Fixed in `d3a95e2`, verified | responsive, "with a long suggestion" |
| QA-018 | Arabic words appear left to right, so a sentence reads backwards. [Picture](evidence/QA-018-arabic.png) | #73, #76 | Fixed in `a6a9319`, verified | transcript, "Arabic words" |
| QA-019 | With text at 200 %, the History tab and the bar leave a phone's screen | #73, #76 | Fixed in `d3a95e2` and `82b2ceb`, verified | responsive, "text at 200 %", "keep one row" |
| QA-023 | The first visit downloads 69.5 MB. At 10 Mbit/s the camera is ready after 16 s and recognition after 50 s | #73, #76 | Sprint 09: improved from 28.5 s to 15.6 s for ASL, targets partly met | performance, "first visit" (measured, no limit set) |

## P3

| ID | Defect | Affected | Status | Regression test |
| --- | --- | --- | --- | --- |
| QA-020 | Served over plain http on 127.0.0.1, the site has no scripts in WebKit, because the policy contains `upgrade-insecure-requests`. Production (https) is not affected. A local demonstration in Safari probably is | #73, #76 | Sprint 09: fixed for local servers, production policy unchanged | None; the cross-browser run removes the directive |
| QA-021 | Escape while editing a word keeps the edit | #73, #76 | Fixed in `b764c18`, verified | transcript, "Escape while editing" |
| QA-022 | Keyboard focus is lost after Save & clear | #73, #76 | Fixed in `04bf95a`, verified | accessibility, "keyboard alone" |
| QA-024 | Each switch to a language tracked on the main page (such as BSL) leaves 3 page nodes and 6 listeners behind | #73, #76 | Sprint 09: fixed, the tracker is used again, verified | soak, "repeated actions" (bounded) |
| QA-025 | Switching tabs drops every word waiting for review, up to 24, without a message | #76 | Sprint 09: fixed, the words can be brought back, verified | camera, "a hidden tab" states today's behaviour |
| QA-026 | Two open tabs share one kept transcript (QA-001), so after a reload the last one changed wins. Saved transcripts in History are not affected | Here | Sprint 09: fixed, each tab has its own words, verified | None |

## Unconfirmed

**QA-027 WebKitGTK crashed once while starting hand tracking without WebGL.** One run in seven ended with a segmentation fault in a worker thread of `libwebkit2gtk` 2.52.6. The other six tracked at 24 to 40 frames in six seconds. The page can't cause this by itself, so the fault is in the engine, but the in-memory hand-over of QA-005 may trigger it. Safari 17 and later has WebGL in workers and should not take this path. **Sprint 09:** 20 starts in a row in the same WebKitGTK version, with tracking each time, gave no crash. Still unconfirmed. **Next step:** start and stop the camera 20 times on a Mac and an iPhone.

## Recommended fixes for open defects

All were followed in sprint 09.

| ID | Recommendation | Owner |
| --- | --- | --- |
| QA-011 | A service worker that stores the page and the models under versioned names and deletes old versions when a new one takes over. It needs its own review: a wrong one serves old weights | Integration |
| QA-013 | A camera choice in Settings from `enumerateDevices()`, shown only with two or more cameras, stored by device ID with a fallback to the default | Redesign |
| QA-023 | Load the 23.8 MB ONNX runtime and the model only after the camera works, show progress, and test a smaller runtime build. Compressed transfer on the host was not measured | Recognition |
| QA-020 | Leave the directive out of `serve-export.mjs` answers and local builds. Keep it in production | Integration |
| QA-024 | Reuse one tracker between languages, or release MediaPipe's canvases | Recognition |
| QA-025 | Keep the words, or say that they were dropped | Integration |
| QA-026 | Key the kept transcript by tab in `sessionStorage`, and fall back to the shared copy | Integration |

## Withdrawn

These looked like defects and were faults of the checks.

**Duplicate downloads.** An earlier run showed the vision runtime four times and 95 to 105 MB. The test relay had dropped the browser's `If-None-Match` header. With that fixed, no large file is downloaded twice, and a return visit takes 0.2 MB.

**Silent speech on GitHub's runner.** The check asked for voices before Chrome had listed them. The runner has 19, so there was nothing to report. A change to the app made for this was reverted.

**Listeners and memory that seemed to grow.** While the camera runs, the number of listeners swings between 386 and 501 with nobody touching the page. With the camera off it is exact and unchanged by restarts. Chrome's memory climbs in steps to a plateau, which a straight line reported as growth. The checks now measure both properly.
