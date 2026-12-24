# Performance baseline

> Sprint 09 measured again, before and after its changes and with compressed files, as a real host sends them: [handoff](../sprint-09/RELEASE_HANDOFF.md#startup-in-detail).

Measured on 23 December 2026 in a Linux container with 4 processor cores, headless Chrome and **no graphics card**. Weaker computers were imitated by limiting Chrome to fewer cores. **No physical device was used, so these are not figures for the Dell Latitude 3510.** Use them to compare versions on the same machine.

## A session

Production build of this branch on top of PR #76. A 32-second recording of five signs served as the camera. One run each.

| | 4 cores | 2 cores | 1 core |
| --- | --- | --- | --- |
| First paint | 0.13 s | 0.13 s | 0.20 s |
| Page responds | 0.29 s | 0.24 s | 0.45 s |
| Camera ready after pressing Start | 0.7 s | 1.0 s | 1.4 s |
| Recognition ready | 2.7 s | 4.0 s | 7.4 s |
| Frames tracked per second | 14.2 | 12.7 | 9.9 |
| Tracking per frame, median / P95 | 47 / 87 ms | 67 / 112 ms | 82 / 158 ms |
| Recognition per sign, median of 3 to 5 runs | 20 ms | 40 ms | 91 ms |
| Main thread blocked (tasks over 50 ms) | 0 | 0 | 0 |
| Page memory | 6 MB | 7 MB | 7 MB |
| All Chrome processes | 1.37 GB | 1.23 GB | 1.29 GB |
| Workers | 3 | 2 | 2 |

- **Memory is the risk on small computers.** Chrome as a whole takes 1.2 to 1.4 GB, nearly all of it in workers and the models. An 8 GB laptop with other programs open needs a real test.
- **Tracking is the bottleneck, not recognition.** At 10 frames per second or less, short signs may have too few frames.

## The first visit

Limited to 10 Mbit/s, 4 cores, two runs that agree to within 0.1 s:

| | |
| --- | --- |
| First paint | 0.13 s |
| Camera ready after pressing Start | 16.5 s |
| Recognition ready | 49.5 s |
| Downloaded until recognition works | 66 MB, uncompressed |
| Downloaded in the whole first visit | 69.5 MB in 13 large files |
| Downloaded on a return visit | 0.2 MB. Every large file is confirmed and reused |

The largest parts are the ONNX runtime (23.8 MB), the four hand, body and face models (25.7 MB on disk, not all used in ASL) and the vision runtime (11.2 MB).

## Long sessions

Two sessions with real tracking and recognition, on 2 cores, with the recording repeating and every suggestion added and spoken.

| | 60 minutes, #73, #75 and #74 merged | 30 minutes, this branch |
| --- | --- | --- |
| Frames analysed | 45,009 | 23,254 |
| Words added | 258 | 127 |
| Errors, extra workers, extra cameras | 0 | 0 |
| Tracking per frame, median at start and end | 72 → 60 ms | 69 → 64 ms |
| All Chrome processes, middle and last third | 1260 → 1268 MB | 1288 → 1293 MB |
| Growth from the middle to the last third | 24 MB per hour | 30 MB per hour |
| Page memory | 5.9 → 6.7 MB | 6.0 → 6.6 MB |
| Stored transcript | 34 KB | 18 KB |

Nothing slows down. Page elements grow with the words in the transcript. The cause of the last few megabytes was not traced.

**Repeated actions**, 12 times each, counted with the camera off:

| | Listeners before → after | Page nodes before → after |
| --- | --- | --- |
| Pause and start the camera | 380 → 383 | 858 → 858 |
| Switch to BSL and back | 402 → 475 (QA-024) | 868 → 904 |
| Open and close the introduction | 470 → 468 | 904 → 904 |

No worker or camera is left over. A separate run of 96 camera restarts also stayed flat.

## Not measured

- P95 of recognition, and the time from the end of a sign to its suggestion. A handful of signs per run is too few.
- Processor use and battery, heat, sleep and resume, on any device.
- Throttled storage, WebGPU and computers with a graphics card.
- Transfer sizes from the real host, which compresses files.

## Repeating it

On an otherwise idle computer:

```bash
npm run qa -- /path/to/chrome --area performance
```

```bash
QA_SOAK_MINUTES=30 npm run qa -- /path/to/chrome --area soak
```

Add `QA_CAMERA=/path/to/clip.y4m` for a recording. Without one, Chrome shows a test pattern with no hands, which makes tracking faster than in use. The only limits enforced are 8 frames per second with 2 or more cores, no file downloaded twice, and bounded memory growth. Timing on shared CI machines varies too much for more.
