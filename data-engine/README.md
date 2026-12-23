# data-engine

Finds, checks and prepares sign-language data for SignRelay. It trains nothing and changes nothing in the app.

Start with [the acquisition report](../docs/data/DATASET_ACQUISITION_REPORT.md). The two teams that use the data have their own pages: [V4 training](../docs/data/V4_TRAINING_HANDOFF.md) and [Adapt research](../docs/data/ADAPT_RESEARCH_HANDOFF.md).

## Setup

```bash
cd data-engine
python3 -m venv ~/signdata/venv && . ~/signdata/venv/bin/activate
pip install -r requirements.txt
export SIGNDATA_HOME=~/signdata
```

`SIGNDATA_HOME` holds every download, video and landmark file. Keep it outside the repository.

## Commands

| Command | What it does |
|---|---|
| `python -m signdata registry arabic --tier 1` | Search the registry by words, `--language`, `--tier`, `--track` or `--status` |
| `python -m signdata acquire slma` | Download files that need no login or agreement. For anything else it prints what the owner has to do |
| `python -m signdata plan slovo` | Choose clips to extract. Reserved people never get in |
| `python -m signdata extract PLAN OUT` | Video to landmarks. Stop and restart at any time |
| `python -m signdata refresh OUT` | Recompute hand identity from stored detections, without video |
| `python -m signdata swl` | SWL-LSE's published MediaPipe files to landmarks |
| `python -m signdata mocap` | Studio Galt motion capture to synthetic landmarks |
| `python -m signdata manifest slma` | Landmarks to manifest, quality report and exclusion list |
| `python -m signdata validate FILE` | Check a manifest against the schema in `signdata/manifest.py` |
| `python -m signdata check PLAN --purpose train` | Fail if a plan contains test, development or reserved recordings or people |
| `python -m signdata check PLAN --purpose test --model v4-l` | Fail if that model was trained on any of these recordings or people |
| `python -m signdata vocabulary --popsign-index F --aslc DIR` | Coverage of the 523 classes |
| `python -m signdata render-docs` | Rewrite the registry and licence tables in `docs/data` |

`check` exits with 1 on an error, so a training script can call it first.

## Folders

| Folder | Contents |
|---|---|
| `registry/` | `datasets.jsonl` (one dataset per line) and `licences.json` |
| `protection/` | Every recording earlier sprints used, what is reserved, the six inventories, and the scripts that rebuild them |
| `manifests/` | Clip lists with labels, licence, provenance and reasons. No video, no landmarks |
| `reports/` | Quality reports and vocabulary coverage |

## Adding a dataset

1. Read its licence at the source and add a line to `registry/datasets.jsonl` with what you read and where.
2. Reserve its test people in `protection/build_reserve.py` before anything else.
3. Add a plan function in `signdata/plans.py`, extract, and add a row function in `signdata/build.py`.
4. Run the tests, then `render-docs`.

## Tests

```bash
python -m unittest discover -s tests -t .
```
