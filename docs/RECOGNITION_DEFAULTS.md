# Which recognition runs where

Nothing here changes for the public site until the owner decides it should.

| Setting | Public build | Preview build | Where |
| --- | --- | --- | --- |
| ASL engine | Standard (`baseline`) | Standard, others selectable | `ASL_V31_TUNING_DEFAULT` in `lib/asl-v31-assets.mjs` |
| Signing without pauses | Off, not selectable | Off, selectable | `ASL_CONTINUOUS_DEFAULT`, same file |
| Learn my signs (Adapt) | Not in the build | Off, selectable | `scripts/experiments.mjs` |

`tests/recognition-mode.test.ts` fails if a default changes, so a change is always deliberate.

## The four choices

People choose in **Settings → Recognition**. Only one runs at a time. The choice is stored as `signrelay.recognition.v1`; Standard stores nothing.

| Choice | What it does | What it costs |
| --- | --- | --- |
| **Standard** | What `main` runs: `model.onnx`, both hands, no bridging of stalls (see below for the first seconds of a first visit) | Loses most signs when the camera stutters |
| **Improved recognition** | Sprint 02: INT8 network (3.9 instead of 13.7 MB), only the signing hand, stalls up to 750 ms bridged, hands also looked for in the middle square of a landscape picture | More false activations on webcam recordings |
| **Signing without pauses** | Improved, plus the continuous decoder | Many wrong words |
| **Learn my signs** | SignRelay Adapt: up to 25 personal signs per language | About 1 in 10 untaught signs is taken for a taught one; about 180 MB more memory |

**Standard's first moments.** On a device that does not have `model.onnx` yet (13.7 MB), Standard starts with the INT8 weights (3.9 MB) and changes to `model.onnx` once that has arrived, about 13 seconds later at 10 Mbit/s. Everything else about Standard stays the same: both hands, no bridging, the same decision policy. On 209 PopSign test clips, once as recorded in 4:3 and once with the landscape tracker, both files gave the same answers, except for 2 more right answers with INT8 in the second set; wrong words and accepted unknown signs were equal. The larger sprint 02 test found 0.25 points fewer right answers with INT8 on PopSign clips. So the first seconds may be very slightly less accurate, which is the price for being ready about 7 seconds sooner at 10 Mbit/s. `?perf` shows which weights answer. To make Standard wait for `model.onnx` as before, set `ASL_V31_QUICK_START_FILE` to `null` in `lib/asl-v31-assets.mjs` and rebuild the worker.

"Improved" and "Signing without pauses" exist for ASL only. Other languages use Standard.

## Evidence for the open decision

From the [sprint 02 report](sprint-02-recognition/REPORT.md):

| | Standard | Improved |
| --- | --- | --- |
| Single signs right, PopSign / webcam | 52.3 % / 31.7 % | 53.3 % / 35.6 % |
| The same with camera stalls | 5.5 % / 4.8 % | 47.6 % / 29.9 % |
| Unknown signs accepted, webcam | 26 of 400 | 32 of 400 |
| False activations, webcam / PopSign | 63 / 109 | 73 / 106 |

The gain without stalls is small and the extra false activations are real. With stalls the gain is large. That is why it is a choice in the preview and not the default.

## Switching

- **Preview build:** `NEXT_PUBLIC_SIGNRELAY_EXPERIMENTS=1`. Vercel previews get it automatically. `=0` leaves the experiments out of a preview.
- **Adapt alone:** `NEXT_PUBLIC_SIGNRELAY_ADAPT=1` or `=0` overrides it for Adapt.
- **Firebase:** `scripts/deploy-firebase.sh` refuses an export that contains experiments, unless `SIGNRELAY_DEPLOY_EXPERIMENTS=1` is set.
- **Make Improved the default:** set `ASL_V31_TUNING_DEFAULT` to `"improved"`, run `npm run build:worker`, commit the worker bundle and update the test. Setting it back undoes it. Both networks stay in the repository.
