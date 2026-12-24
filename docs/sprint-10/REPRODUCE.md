# Reproducing V4.1 (track L)

Python with `engine-v4` requirements, Node 22, `ffmpeg`. `DATA` is a folder outside the repository. Landmarks, clips and weights in training never enter Git.
Commands run from the repository root unless noted. Times are for 4 CPU cores without a GPU.

| Step | Command | Time |
| --- | --- | --- |
| 1. V4's stores and V3.1 weights | [V4 instructions](../../engine-v4/README-V4.md) | hours |
| 2. SWL-LSE and motion capture landmarks | `data-engine` of [PR 77](https://github.com/adamjamiesimson/SignRelay/pull/77) | 1 h |
| 3. Overlap ledger | `python engine-v4/ledger/build.py DATA_ENGINE V4_CACHE ADAPT_C.json` | 1 min |
| 4. Cohorts | `python engine-v4/ledger/plan_v41.py DATA_ENGINE DATA` | 1 min |
| 5. More phone clips | `python engine-v4/ledger/plan_more.py DATA_ENGINE DATA 24`, then `engine-v3/pipeline/extract.py` and `engine-v4/train/build.py` | 3 h |
| 6. Stores for V4.1 | `python engine-v4/train/build41.py DATA_ENGINE SIGNDATA_HOME V4_CACHE DATA/v41/c` | 2 min |
| 7. Train a member | `python engine-v4/train/train41.py --cache C --out RUN ...`; exact options are in `engine-v4/configs/v41/*.json`. The member `orig-bal` is V3.1's | 0.5 to 2 h each |
| 8. Export | `python engine-v4/train/export41.py --runs RUN ... --cache C --out DIR --version v4.1-l1` | 1 min |
| 9. Worker cuts for quick comparison | `python engine-v4/bench/streams.py ...`, `python engine-v4/bench/segments.py cut PREFIX ...` | 20 s |
| 10. Thresholds, permitted data only | `python engine-v4/bench/fit41.py --model DIR --streams ST --cache C --write` | 40 s |
| 11. Final test, once (its cohorts are now spent) | `engine-v4/bench/final41.sh docs/sprint-10/FREEZE.json OUT DIR` | 7 min |
| 12. Browser | `node engine-v4/bench/browser.mjs OUT.json CLIPS NAME=DIR` | 1 min |

Ablations: `engine-v4/bench/livecurve.py` and `pairs.py`. Gap analysis: `gap.py`. Continuous signing: `continuous.py`. Depth: `engine-v4/geometry/`.

Training uses bfloat16 on several threads, so a rerun gives a close but not bit-identical network. The frozen files' SHA-256 values are in `FREEZE.json`.
Two networks trained with the same settings and different seeds can differ by up to 4 points on a single measure.
