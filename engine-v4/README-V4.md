# V4 recognition: reproducing the sprint

Results and conclusions: [`docs/sprint-05-v4/REPORT.md`](../docs/sprint-05-v4/REPORT.md). Everything runs on 4 CPU cores with 15 GB of memory. No GPU
and no paid service was used. Older files in this folder (`challenge.mjs`, `model.mjs`, `reels.py`, …) belong to an earlier sprint.

`D` is a data folder outside the repository (`SIGNRELAY_DATA`). Landmarks, clip lists and track R weights stay there.

```bash
python engine-v3/pipeline/plan_v4.py                              # file lists; hashes in engine-v3/vocabulary/holdout-4.json
```

```bash
python engine-v3/pipeline/extract.py $D/v4/plans/pop-train.json $D/v4/lm --workers 4     # one call per plan; videos are deleted at once
```

```bash
python engine-v4/train/build.py $D/v4/lm,$D/lm $D/v4/c4 train fs_train aslc_train val aslc_dev4 fs_cal ne_cal
```

```bash
python engine-v4/train/harmonise.py $D/v4/c4 $D/v4/harmony4.json      # which ASL Citizen sign trains which class
```

Training. The full settings of each run are in [`configs/`](configs/).

```bash
python engine-v4/train/train4.py --cache $D/v4/c4 --harmony $D/v4/harmony4.json --out RUN --track R --kind tcn --dim 256 --epochs 22 --kd31 1 --runs31 V31_S0 V31_BAL
```

```bash
python engine-v4/train/train4.py --cache $D/v4/c4 --harmony $D/v4/harmony4.json --out d-tcn --track R --kind tcn --dim 256 --epochs 22 --distill .7 --teacher m-v31 m-tcn m-conf
```

Export, thresholds and checks:

```bash
python engine-v4/train/export4.py --runs d-tcn m-v31 --cache $D/v4/c4 --out MODEL --version v4.0-r1 --track R --harmony $D/v4/harmony4.json
```

```bash
python engine-v4/train/policy4.py --cache $D/v4/c4 --model MODEL --out MODEL/policy.json     # temperature; thresholds then come from bench/live_policy.sh
```

```bash
engine-v4/bench/live_policy.sh MODEL WORK 0.7 "0.05,0.93,0.725 0.03,0.925,0.74" STREAMS_VAL STREAMS_ASLC_DEV
```

The final test, `bench/final.sh`, refuses to run twice into the same folder, or with models, prototypes or thresholds that are not in a committed freeze file.
**Holdout-4 is now used.** Any later model needs a new holdout before it can claim independent evidence.

## What is where

| | |
| --- | --- |
| `web/clip4.mjs`, `web/runtime.mjs` | input step and runtime for the browser |
| `models/v4.0-l1/` | the licence-clean candidate |
| `models/v4.1-l1/` | V4.1 (Sprint 10): [report](../docs/sprint-10/REPORT.md), [how to reproduce](../docs/sprint-10/REPRODUCE.md) |
| `train/clip4.py`, `train/model.py`, `train/data.py` | the same input step in Python, networks, augmentation |
| `train/evaluate4.py` | clip-level comparison with V3.1 and Sprint 2 |
| `bench/run.sh`, `bench/report.py` | the real recognition worker on recorded streams |
| `bench/fewshot.py` | teaching new signs from a few examples |
| `bench/browser.mjs` | speed in Chromium |
