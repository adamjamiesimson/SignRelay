#!/bin/bash
# The one-time final test (PROTOCOL.md). final.sh FREEZE.json DATA_DIR MODEL_R MODEL_L
# FREEZE.json must be committed and name the SHA-256 of every model, its prototypes and its thresholds. Needs LM (landmark dir), PY, ORT_NATIVE, MAIN_ROOT.
set -e; here=$(cd "$(dirname "$0")/../.." && pwd); cd "$here"; F=$(realpath "$1"); D=$2; R=$3; L=$4; mkdir -p "$D/cache" "$D/st" "$D/ev" "$D/out"
git diff --quiet HEAD -- "$F" engine-v4 engine-v3 || { echo "commit the freeze and the code first"; exit 1; }
for m in "$R" "$L"; do for f in model.onnx meta.json policy.json; do grep -q "$(sha256sum "$m/$f" | cut -c1-64)" "$F" || { echo "$m/$f is not frozen"; exit 1; }; done; done
[ ! -e "$D/opened.json" ] || { echo "already opened: $D"; exit 1; }
cp "$F" "$D/opened.json"; S="aslc_h4 pop_h4 wlasl_h4 fs_h4 flores_h4 aslc_h4_far aslc_h4_dark ne_test"
$PY engine-v4/train/build.py "$LM" "$D/cache" $S
for s in aslc_h4 pop_h4 wlasl_h4 aslc_h4_far aslc_h4_dark; do $PY engine-v4/train/evaluate4.py --cache "$D/cache" --split $s --freeze "$D/opened.json" --out "$D/out/clips-$s.json" S2=v31:s2 main=v31:prod V4R=onnx:$R V4L=onnx:$L; done
go(){ # NAME SPLIT "stream options" "worker options"
  $PY engine-v4/bench/streams.py --cache "$D/cache" --split $2 --out "$D/st/$1" $3; for y in s2 main R L; do case $y in R) m=$R;; L) m=$L;; *) m=$y;; esac; engine-v4/bench/run.sh "$D/st/$1" "$D/ev/$1-$y.json" $m $4; done
  $PY engine-v4/bench/report.py "$D/st/$1.json" "$D/out/live-$1.json" S2="$D/ev/$1-s2.json" main="$D/ev/$1-main.json" V4R="$D/ev/$1-R.json" V4L="$D/ev/$1-L.json"; }
go aslc aslc_h4 "" ""; go pop pop_h4 "" ""; go wlasl wlasl_h4 "" ""; go fs fs_h4 "" ""; go flores flores_h4 "" ""; go motion ne_test "" ""
go stall aslc_h4 "--limit 1100" "--stall 5000,700"; go fps8 aslc_h4 "--limit 1100" "--fps 8"; go loss aslc_h4 "--limit 1100 --loss 1" ""
engine-v4/bench/run.sh "$D/st/flores" "$D/ev/flores-s2c.json" s2c
$PY engine-v4/bench/score_flores.py "$D/st/flores.json" "$PLANS/H4-flores.json" S2="$D/ev/flores-s2.json" main="$D/ev/flores-main.json" V4R="$D/ev/flores-R.json" V4L="$D/ev/flores-L.json" S2cont="$D/ev/flores-s2c.json"
