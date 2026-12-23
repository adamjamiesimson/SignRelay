#!/bin/sh
# Scores one cached cohort with the engines as they are in this checkout: sh run_cohort.sh NAME CACHE EXAMPLES WORK_DIR [PARTS]
# WORK_DIR holds benchmark-4.mjs from build.sh. Writes WORK_DIR/NAME-score.json and NAME-curve.json. Totals only.
set -e
name=$1 cache=$2 k=$3 work=$4 parts=${5:-3} here=$(dirname "$0") py=${PYTHON:-python}
export OMP_NUM_THREADS=1
$py "$here/plan_trials.py" "$cache" "$work/$name.json" "$k"
i=0; pids=""; while [ $i -lt "$parts" ]; do node "$work/benchmark-4.mjs" "$work/$name.json" "$work/$name-$i.json" "$i/$parts" & pids="$pids $!"; i=$((i + 1)); done
for p in $pids; do wait "$p"; done
i=0; files=""; while [ $i -lt "$parts" ]; do files="$files $work/$name-$i.json"; i=$((i + 1)); done
$py "$here/score.py" "$work/$name.json" "$work/$name-score.json" $files
$py "$here/curve.py" "$work/$name.json" "$work/$name-curve.json" $files
