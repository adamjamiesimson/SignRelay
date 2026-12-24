# Sprint 09: release handoff

For the independent QA agent and the owner. 24 December 2026, branch `sprint/signrelay-integration` ([PR #76](https://github.com/adamjamiesimson/SignRelay/pull/76)).

**Verdict: ready for supervised sessions, not for production.** No P0 or P1 defect is known, and all 26 register entries are resolved. No fluent signer, phone, Mac or the Dell Latitude 3510 has used this build. Everything below was measured in a Linux container with 4 processor cores, no graphics card and a simulated camera.

## Results against the targets

| Target | Before (`55bf025`) | Now | Met |
| --- | --- | --- | --- |
| Navigation interactive within 3 s, at 10 Mbit/s | 0.5 to 0.8 s | 0.4 to 0.6 s | Yes |
| ASL: under 20 MB before the first usable recognition | 32.6 MB | 18.8 MB | Yes |
| ASL: at least 50 % less mandatory transfer | 32.6 MB | 18.8 MB, 42 % less | **No** |
| ASL: ready within 15 s at 10 Mbit/s | 28.5 s | 15.6 s | **No, by 0.6 s** |
| Repeat visit ready within 5 s | 3.0 s | 1.0 s, and 0.8 s offline | Yes |
| BSL: the same limits | Not measured | 62 MB, 50.5 s; repeat visit 1.1 s | **No** |
| More than 10 frames per second on constrained hardware | see [Frame rate and memory](#frame-rate-and-memory) | see there | Emulated only |

- The audit in PR #78 reported about 70 MB and 50 s. Its test server did not compress files. Firebase Hosting does, so this report counts compressed bytes. Uncompressed, ASL went from 69.5 to 44.2 MB.
- The Vercel preview may be slower than these figures: I could not check whether Vercel compresses the model files. Production on Firebase does.
- 18.8 MB take 15 s on a 10 Mbit/s line, whatever the software does. Only smaller models can go below that.
- "Ready" means that the recognition worker reports a loaded model that has run once. The page shows it no earlier: a check delays the model and records the page's status throughout.

## What changed

1. **PR #78 is merged with its full history** (`064331c`). I read all of it before merging. Its fixes were kept, except QA-001, which now follows your decision on privacy.
2. **Startup.** Downloads run at the same time and start before the camera question is answered. ASL uses a runtime without graphics card code. The face model waits until tracking runs. Interrupted downloads continue where they stopped.
3. **A service worker** makes languages work offline once they have been used.
4. **Privacy.** Unsaved words stay in the tab. End session, private sessions and an opt-in for longer keeping are new.
5. **Cameras** can be chosen and switched while signing, and come back after sleep, calls, unplugging and a changed permission.
6. **Defects found on the way are fixed:**
   - "Ready" showed for up to a second before a model was there. This was left over from QA-006.
   - The new End session button pushed the bar onto two rows on narrow phones.
   - A recogniser that never answered was replaced after 90 s instead of 8 s. This came with the earlier model loading and was found by CI.
   - A file still being stored could bring back removed downloads. Also found by CI.

PR #79 and PR #80 are not included.

**For your decision: the small ASL model.** On a first visit, Standard answers with the INT8 weights (3.9 MB) until the full weights (13.7 MB) have arrived, about 13 seconds later at 10 Mbit/s. On 209 recorded clips in two framings the answers were the same, apart from 2 more right ones with INT8. The larger sprint 02 test found 0.25 points fewer right answers. Without this step, ASL would need about 28 MB and 23 s (calculated). How to switch it off: [RECOGNITION_DEFAULTS.md](../RECOGNITION_DEFAULTS.md).

## Startup in detail

ASL, first visit, one shared 10 Mbit/s line, 40 ms delay, Brotli as on Firebase. Times count from pressing Start signing. Raw data: [evidence](evidence).

| File | Compressed / full MB | Before: from – to, s | Now: from – to, s | Needed for |
| --- | --- | --- | --- | --- |
| Page, styles, fonts, scripts | 0.51 / – | before Start | before Start | The page |
| `hand_landmarker.task` | 5.37 / 7.82 | 0.2 – 10.9 | 0.2 – 14.9 | Recognition |
| `pose_landmarker_lite.task` | 4.59 / 5.78 | 0.2 – 10.2 | 0.2 – 14.3 | Recognition |
| `vision_wasm_internal.wasm` | 2.30 / 11.15 | 11.0 – 12.9 | 0.2 – 9.8 | Recognition |
| `asl-v31/model-int8.onnx` | 3.17 / 3.90 | not used | 0.4 – 12.1 | Recognition |
| `ort-wasm-simd-threaded.wasm` | 1.97 / 11.91 | not used | 0.4 – 9.0 | Recognition |
| `asl-v31/meta.json` | 0.79 / 1.08 | 13.6 – 14.9 | 0.4 – 4.3 | Recognition |
| `recognition.worker.js` | 0.16 / 0.83 | 0 – 0.2 | 0 – 0.4 | Recognition |
| `ort-wasm-simd-threaded.jsep.wasm` | 3.30 / 23.82 | 24.6 – 27.3 | not for ASL | – |
| `asl-v31/model.onnx` | 12.53 / 13.74 | 13.6 – 24.5 | 15.6 – 28.5 | Later, in the background |
| `face_landmarker.task` | 3.15 / 3.76 | 0.2 – 7.9 | 17.5 – 22.9 | Overlay and personal signs, later |

- **What blocked the first interaction:** nothing large, before or now.
- **What blocked recognition before:** three steps one after the other: tracking models, then the ASL model, then a 24 MB runtime.
- **Other languages:** no file of another language is downloaded. A test on the Spanish workspace enforces this.
- **Experiments** download nothing until they are chosen.
- **Twice:** no large file. The pages and the 0.16 MB recognition worker are fetched again once, when the page is stored for offline use.
- **Browser cache:** a repeat visit transfers under 0.01 MB.
- **The camera picture appears later than before** (15.3 s instead of 13.3 s), because recognition now shares the line with it. Both are ready together.
- **In total** a first visit transfers 34.8 MB, 2 MB more than before, because the small and the full ASL weights are both fetched. Nothing waits for the second part.
- **BSL** needs a 42 MB model that hardly compresses. An INT8 version would help most, but needs its own accuracy test.

Repeat it: `npm run build`, then `node scripts/diagnostics/startup-audit.mjs /path/to/chrome --mbps 10 --visits first,return,offline [--language bsl] [--json file]`.

## Frame rate and memory

**Emulation, not a device test.** Chrome was limited to 4, 2 and 1 processor cores of the same machine. A recording of a person signing "yes" served as the camera. Two runs each of 20 seconds, both builds in turn.

| | 4 cores, before → now | 2 cores | 1 core |
| --- | --- | --- | --- |
| Frames tracked per second | 14.3, 13.9 → 14.5, 14.2 | 13.1, 12.5 → 13.0, 12.6 | 9.7, 9.3 → 9.9, 9.5 |
| Tracking per frame, median | 60 → 55 ms | 66 → 66 ms | 86 → 83 ms |
| Recognition ready, files local | 2.6 → 1.6 s | 3.8 → 1.9 s | 7.2 → 3.6 s |
| Camera ready, files local | 0.6 → 0.6 s | 0.8 → 0.9 s | 1.2 → 1.7 s |
| All of Chrome, memory | 1379 → 1402 MB | 1265 → 1267 MB | 1185 → 1174 MB |
| Page memory | 8 → 8 MB | 8 → 9 MB | 9 → 9 MB |

- **Speed and memory while signing did not change** beyond the scatter between runs. Over 10 frames per second holds with 2 cores and just fails with 1. The Latitude 3510 has 4 cores and 8 threads, but slower ones that also heat up. Only the device can answer this.
- **Battery:** after 30 seconds without hands, tracking slows to about 8 frames per second and returns to full speed with the first hand. The browser then used 77 % of one core instead of 136 % (one run each).
- **Low-power machines** still track on the processor when there is no WebGL. Hand tracking runs in a worker, and the main thread was blocked for 0 ms per minute.
- **Continuous session:** 25 minutes on 2 cores with 790 words added and spoken, and no error. Tracking stayed at 67 to 79 ms per frame (median). All of Chrome went from 1222 MB in minute 4 to 1255 MB in minute 25. The check measures 107 MB of growth per hour and allows 150. The old build ran beside it and measured 128, so this growth is not new, but **sessions of several hours are not tested**. [Data](evidence/long-session.json).
  Two earlier runs on this code or the commit before failed this limit, with 199 and 178 MB per hour. Other Chrome windows opened and closed during both. Chrome shares its program files between windows, and when one closes, about 110 MB are counted for the others. In the second run, that step is in the shared part only; the first run was recorded without this breakdown. The limit was not changed.
- **Switching language quickly** costs memory. After 25 round trips between ASL and BSL, the page's process grew from 470 to 1151 MB (before: 399 to 819 MB). It levels off: 90 round trips ended at 2.0 GB for all of Chrome and 1.6 GB after pausing. The BSL model is now loaded at once rather than with the first sign, and a tracker is kept for a minute to be used again.

## Defects

"Before" is `55bf025`, tested with today's checks. "Fails" means the check finds the defect there. "Now" is this branch.

| ID | Defect | Severity | Before | Now | Fixed in |
| --- | --- | --- | --- | --- | --- |
| QA-001 | Transcript lost on reload | P0 | Fails | Passes | `ba5d9cb`, changed to tab storage in `9a021cd` |
| QA-002 | Removed or corrected words are still spoken | P0 | Fails, 4 checks | Passes | `8ff14cb` |
| QA-003 | Words added without a decision | P0 | Passes, fixed in sprint 04 | Passes | `49a3a64` |
| QA-004 | A press lands on a word that has just replaced another | P1 | Passes | Passes | `36931df` |
| QA-005 | No WebGL: camera fails in a loop | P1 | Passes | Passes | `573a447` |
| QA-006 | "Ready" while signs are lost | P1 | Fails | Passes | `5b28baa`, last gap closed in `e1cc4cb` |
| QA-007 | Slow model start treated as a crash | P1 | Not run again in WebKitGTK | Passes | `5b28baa` |
| QA-008 | A second sign replaces an undecided one | P2 | Passes | Passes | Sprint 04 |
| QA-009 | Silent or wrong-language speech is not explained | P2 | Fails, 3 checks | Passes | `8ff14cb` |
| QA-010 | Camera stays on in a hidden tab | P2 | Fails | Passes | `3eb06d5` |
| QA-011 | No offline return | P2 | Fails | Passes | `2643a4b` |
| QA-012 | Suggestions not announced | P2 | Passes | Passes | Sprint 04 |
| QA-013 | No camera choice | P2 | Fails, 3 checks | Passes | `9a021cd` |
| QA-014 | Damaged saved session crashes the page | P2 | Fails | Passes | `144c648` |
| QA-015 | Signs from the introduction appear later | P2 | Fails | Passes | `ad68b8b` |
| QA-016 | Page claimed offline use | P2 | Read by hand | The claim is now true and limited to languages used before | `6be3a07`, `2643a4b` |
| QA-017 | Long suggestion overlaps at small sizes | P2 | Fails | Passes | `d3a95e2` |
| QA-018 | Arabic runs left to right | P2 | Fails | Passes | `a6a9319` |
| QA-019 | Text at 200 % leaves the screen | P2 | Fails | Passes | `d3a95e2`, `82b2ceb` |
| QA-020 | Local server unusable in WebKit | P3 | Not run again | Passes in WebKitGTK. Production policy unchanged | `2643a4b` |
| QA-021 | Escape keeps an edit | P3 | Fails | Passes | `b764c18` |
| QA-022 | Focus lost after Save & clear | P3 | Fails, tested directly: focus lands nowhere. The suite's keyboard check does not notice | Passes | `04bf95a` |
| QA-023 | Slow, large first visit | P2 | 32.6 MB, 28.5 s | 18.8 MB, 15.6 s for ASL. **Improved, targets partly met** | `a01f6d5` |
| QA-024 | Language switches leave listeners behind | P3 | Fails, 403 → 478 listeners in 12 switches | Passes, 404 → 411 | `a01f6d5` |
| QA-025 | Waiting words vanish with a hidden tab | P3 | Fails | Passes. A message offers "Bring them back" | `9a021cd` |
| QA-026 | Two tabs share one transcript | P3 | Came with the first fix of QA-001 | Passes, also with real tabs | `9a021cd` |
| QA-027 | One WebKitGTK crash, unconfirmed | – | – | 20 camera starts with tracking, no crash. **Still unconfirmed** | – |

## Privacy

| | Default | Opt-in | Private session |
| --- | --- | --- | --- |
| Unsaved words | In the tab. A reload keeps them, closing the tab ends them | Also on the device, 30 days at most, 8 tabs at most | In memory only |
| Saved transcripts, personal signs | Kept until deleted | Same | Neither shown nor written |
| Camera pictures, live landmarks | Never stored | Same | Same |
| Offline files | This site's pages and models only | Same | Same |

- **End session** is in the bar and in Settings. It turns the camera off and deletes the words at once. It can save them first, or delete everything SignRelay stored.
- **Words from older versions** are neither shown nor deleted. The translator says that they exist and offers to move them to History or delete them.
- **Clear local data** also clears words in other open tabs.

**What a website can't prevent:**

- **Reopened tabs.** Browsers store a closed tab together with its session storage. Tested in Chromium: after closing the browser and restoring the session, the unsaved words were back. Words from a session that was ended, or cleared with Clear local data, do not return, which was tested the same way. Firefox and Safari restore sessions too, but I did not test them.
  On a shared device, use a private session or End session.
- **Duplicated tabs** copy the words.
- **Safari** deletes a site's storage after seven days of browser use without a visit, including History, personal signs and offline files. This comes from Apple's documentation. I could not test it.
- **Anyone using the same browser profile** can read what is stored. It is not encrypted.

The privacy page describes all of this. It still says "Draft for owner and legal review".

## Offline

- Used once with a connection, a language works without one. Verified for ASL with the server stopped: the page opens, the real model loads and a recorded sign is recognised, with 0 requests. Settings lists the languages that are ready. The others can't be chosen while offline.
- ASL is verified in Chromium, Firefox and WebKitGTK. **Not verified offline:** the other languages with real recognition, Safari, and phones.
- Models are used only if their SHA-256 matches the build, so a page and a model from different versions can't mix. Online, the server always decides.
- What a language downloads anyway is stored if there is room. Anything extra is fetched only when three times its size is free, and not when the browser asks to save data. Settings → Remove downloads deletes everything.
- No recording, landmark or word enters these caches. A check reads every stored file.

![End session dialog](screenshots/2-end-session.png)

The person in the [screenshots](screenshots) is a drawing, and the words come from the test.

## Browsers

| | Result |
| --- | --- |
| Chromium, headless, Linux | Full suite, see [Tests](#tests) |
| Firefox 153 ESR, Linux | 15 of 15 main journeys, including offline return and 20 camera starts. Hand tracking and the ASL model run. No voices were installed. Its single fake camera leaves nothing to switch to, so camera choice is **not tested** there |
| WebKitGTK 2.52.6, Linux | 15 of 15, including switching cameras, offline return and 20 restarts. Speech does not exist there, and the page says so |
| Safari on iPhone, iPad and Mac | **Not tested.** WebKitGTK shares its engine, not its camera, voices or storage rules |
| Chrome on Android, Edge, Samsung Internet | **Not tested** |

## Tests

| Check | Result |
| --- | --- |
| Types, lint, repository policy, secret scan, rendered export | Pass |
| Dependency advisories | 0 |
| Unit tests | 1156 pass, 1 skipped (a skip already on `main`) |
| Builds: production, offline demo, rehearsal, Adapt lab, and the exact Vercel command | Pass |
| Independent QA suite in Chromium | 129 of 129, on the final code with two processor cores. New checks cover sessions, cameras, offline use and readiness |
| 14 browser smokes, including WCAG A and AA, strict offline use and faults | Pass |
| Experiments: integrated journey with no accessibility violations, Adapt journey, camera reliability in both modes, damaged Adapt files and two tabs | Pass |
| Real tabs and a real browser restart in Chromium | Pass |

A separate accessibility test with people is still missing: automatic checks find only part of the problems.

Four existing smoke tests were changed because the loading order changed on purpose. None got weaker:

- `lse-browser`: choosing a language downloads no weights, and starting downloads only that language's. Before, weights waited for the first sign.
- `asl-packed-model`: both sets of ASL weights must load, and the full one must take over.
- `fault-injection`: a missing or damaged tracking model is requested exactly twice, not once, because loading starts early and starting the camera retries.
- `offline-demo-strict`: now also observes the service worker.

## Before production

1. Fluent signers use each offered language in a supervised session, with wrong and missed signs counted.
2. iPhone with Safari, Android with Chrome and a Mac with Safari.
3. The Dell Latitude 3510 runs for 30 minutes at 10 or more frames per second.
4. A screen reader user and a keyboard-only user finish a conversation.
5. Speech is heard through real speakers in each offered language.

**Only the owner can supply:**

- the legal name and a contact address for the privacy page
- legal review of the privacy page
- a decision on the small ASL model above
- a decision on merging and on the date

## Testing on real devices

About 20 minutes per device. Note the device, browser and version. The preview address is in the pull request and needs your Vercel login.

1. Open it for the first time on Wi-Fi. Time from Start signing until "Show your hands to begin".
2. Refuse the camera. Allow it again in the browser's settings. It should start without a reload.
3. Sign and add five words. Turn on "Speak each word as I add it" and remove a word that is still waiting to be spoken. It should stay silent.
4. Reload. The words should be there. Close the tab and open a new one. They should be gone.
5. Switch between front and rear camera, or unplug a USB camera while signing. The words should stay.
6. Lock the device for two minutes, then return. Take a phone call while signing.
7. Wait until Settings lists your language as ready offline. Turn on flight mode, reload and sign.
8. End the session. Use the browser's "Reopen closed tab". No words should appear.
9. Rotate the device, and set text to 200 %.

**On the Dell Latitude 3510:** plug it in, open the address with `?perf` added, and sign for 30 minutes. Write down the frames per second every 5 minutes, and Chrome's memory in its own task manager at the start and the end. Repeat 10 minutes on battery. Below 10 frames per second, short signs get lost.

## Rollback

Nothing on `main` or in production has changed.

| To undo | Do this |
| --- | --- |
| The whole sprint | Build `55bf025`, the state before this sprint. To undo it on the branch: revert the commits after `064331c`, newest first, then `git revert -m 1 064331c` |
| Only the service worker | Build with `SIGNRELAY_SERVICE_WORKER=0`. The site then ships a file that removes the worker and its caches from every visitor |
| Only the small ASL model | `ASL_V31_QUICK_START_FILE = null` in `lib/asl-v31-assets.mjs`, then `npm run build:worker` |
| Only one part | Revert its commit: `a01f6d5` startup, `2643a4b` offline, `9a021cd` privacy and cameras. `29ea7a7` and other later commits build on them, so expect conflicts |

**After a production release:** if you go back to a version from before this sprint, publish it with `/sw.js` from a `SIGNRELAY_SERVICE_WORKER=0` build. Without it, visitors keep the old worker. They still get the restored pages while online, because pages always come from the server first, but could see the withdrawn version offline.

Saved transcripts and personal signs keep their format in both directions.
