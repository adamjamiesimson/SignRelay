# SignRelay cinematic homepage review

The candidate contains the six homepage interactions, the existing language search and translator entry points, and static alternatives for reduced motion or unavailable graphics. Screenshots from production show the unchanged `main` revision `345a94da01d7d7fd4a52a21a0d122a0e33ee15fa`. Candidate screenshots and measurements use the Firebase export of `e164de84c64b7e52f78748170f46f28f9c40c47e`. [Draft pull request #72](https://github.com/adamjamiesimson/SignRelay/pull/72)

## Visual review

| Viewport | Before | After |
| --- | --- | --- |
| 1440 × 900 desktop | [Production](before-desktop.webp) | [Candidate](after-desktop.webp) |
| 390 × 844 mobile | [Production](before-mobile.webp) | [Candidate](after-mobile.webp) |

The full screen capture follows the opening, pointer disintegration, landmark morph, product stages, liquid tracking reveal, carousel drag and keyboard navigation, feature cards, privacy section and closing. [Motion tour MP4](motion-tour.mp4)

## Homepage performance

Two loopback servers ran the same full Firebase export profile in headless Chromium on Windows. The browser cache was disabled. Each row is a single viewport sample. Animated draws were active in the candidate hero at all six sizes. Interaction timing is the longest recorded Event Timing entry from one scripted How it works click. It is a lab interaction sample. Field INP requires real visits.

| Viewport | LCP before → after, ms | Interaction before → after, ms | Frame p95 before → after, ms | Main-thread task time before → after, s |
| --- | ---: | ---: | ---: | ---: |
| 1920 × 1080 | 576 → 596 | 40 → 48 | 17.1 → 17.2 | 0.742 → 1.289 |
| 1440 × 900 | 164 → 204 | 40 → 40 | 17.0 → 17.1 | 0.345 → 0.784 |
| 1280 × 720 | 304 → 204 | 32 → 32 | 17.1 → 17.0 | 0.440 → 0.846 |
| 768 × 1024 | 276 → 204 | 40 → 24 | 17.0 → 17.0 | 0.357 → 0.631 |
| 390 × 844 | 128 → 196 | 24 → 40 | 17.0 → 17.0 | 0.296 → 0.642 |
| 360 × 800 | 112 → 288 | 24 → 40 | 17.0 → 17.1 | 0.292 → 0.672 |

- Median browser frame rate was 59.9 FPS in both builds at all six sizes. These are viewport emulations on one host.
- The maximum layout-shift score was 0.00031 before and 0.00023 after. Both builds fit every viewport without horizontal overflow.
- Initial JavaScript delivered by the uncompressed loopback server increased from 652,262 to 681,695 bytes, up 29,433 bytes or 4.5%. This includes framework and shared workspace code. The candidate added 168,530 bytes of compressed art across the hero poster and two tracking images.
- The homepage used more main-thread time at every size. The largest LCP increase was 176 ms at 360 × 800. JavaScript heap samples were 4.72–14.32 MiB before and 4.28–8.30 MiB after. These startup samples vary with garbage collection and track the JavaScript heap only.

## Translator regression

The paired run used the existing `?perf` diagnostics and Chromium’s virtual 640 × 480 camera. The camera ran for 30 seconds before the nine-second measurement. The virtual test pattern contained no hands, so the round-trip figures cover the existing tracker-to-worker pipeline without a recognised sign.

| Measure | Before | After |
| --- | ---: | ---: |
| Camera playback frames per second | 19.18 | 19.99 |
| Tracking p50 / p95 | 113 / 191 ms | 101 / 148 ms |
| Recognition worker round trip p50 / p95 | 1 / 2 ms | 1 / 2 ms |
| Analysed frames per second | 7.9 | 7.3 |
| Frames superseded before forwarding | 3% | 3% |
| JavaScript heap | 5.92 MiB | 5.45 MiB |
| Renderer main-thread task time over the sample | 0.462 s | 0.494 s |

The initial candidate run, sampled during startup while the baseline build was running, returned a recognition round trip of 1 / 399 ms. Both warmed runs returned 1 / 2 ms. In the warmed run, the candidate analysed 0.6 fewer frames per second. A single pair cannot establish its repeatability. Browser diagnostics did not expose a comparable GPU utilisation figure.

The generated open-palm still was also replayed through Chromium’s virtual camera. Both builds tracked a hand in 100% of analysed frames in both runs. The candidate was slower in the first run and faster when the order was reversed.

| Open-palm measure | First run before → after | Reverse-order run before → after |
| --- | ---: | ---: |
| Camera playback frames per second | 23.75 → 23.58 | 23.97 → 23.98 |
| Tracking p50 / p95 | 138 / 185 → 231 / 360 ms | 157 / 215 → 132 / 188 ms |
| Recognition worker round trip p50 / p95 | 1 / 2 → 1 / 3 ms | 1 / 1 → 1 / 2 ms |
| Analysed frames per second | 6.0 → 4.2 | 5.7 → 6.3 |
| Renderer main-thread task time over the sample | 0.445 → 0.419 s | 0.412 → 0.410 s |

The full-build runtime manifests matched all 51 recorded file hashes, including the recognition worker, ASL tracker and ASL checkpoint. The homepage smoke confirmed that opening the translator removes the homepage DOM and cancels draws and GPU buffers. Live native-signer accuracy, sign-to-output latency and performance on physical phones remain unmeasured. [Homepage architecture](../cinematic-homepage.md)

## Verification

- GitHub passed the full core suite, Firebase build and offline ASL demo workflows on the implementation commit. Firebase also passed the automated WCAG A/AA audit, workspace switches and camera-grant recovery, and model checks for ASL, Russian, Bangla and Spanish. [Core CI](https://github.com/adamjamiesimson/SignRelay/actions/runs/46244560707), [Firebase Static Build Check](https://github.com/adamjamiesimson/SignRelay/actions/runs/46244560705), [Offline ASL Demo and Rehearsal](https://github.com/adamjamiesimson/SignRelay/actions/runs/46244560702)
- Local checks passed for typecheck, lint, worker compilation, Firebase export, rendered pages, the asset guard, dependency advisories and the cinematic Chrome smoke. The Chrome smoke tests context loss and restoration, the WebGL poster, offscreen suspension, workspace cleanup, operating-system and manual motion preferences, scroll and manual device stages, fluid interaction, and keyboard, mouse and touch carousel navigation.
- Windows Vitest returned 945 passed, one skipped and six failures. The same six failures reproduced on unchanged `main` with Windows paths, link permissions and the missing Python interpreter. The corresponding Ubuntu CI suite passed. The Windows workspace smoke encountered a camera-start timeout and a locked Chrome profile during cleanup. The same workspace smoke passed on Ubuntu CI.
- Automated accessibility checks and browser keyboard and touch tests passed. Physical devices and a screen reader were outside this lab run.

Sources for benchmark terminology and method include [web.dev’s Web Vitals measurement guidance](https://web.dev/articles/vitals-measurement-getting-started?authuser=53).
