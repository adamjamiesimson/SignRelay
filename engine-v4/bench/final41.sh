#!/bin/bash
# The one-time final test of V4.1 (docs/sprint-10/PROTOCOL.md).   final41.sh FREEZE.json OUT_DIR V41_DIR
# Needs PY, ORT_NATIVE, MAIN_ROOT, S2_MODEL, DATA (holds v4/ and v41/). FREEZE.json must be committed and name the SHA-256 of the candidate's files.
# aslc_h5 and pop_h5 are built here for the first time and opened once. Everything on V4's holdout-4 is a repeat and decides nothing.
set -e; here=$(cd "$(dirname "$0")/../.." && pwd); cd "$here"; F=$(realpath "$1"); O=$2; M=$3; L=engine-v4/models/v4.0-l1; mkdir -p "$O/cache" "$O/st" "$O/ev" "$O/out"
git diff --quiet HEAD -- "$F" engine-v4 engine-v3 || { echo "commit the freeze and the code first"; exit 1; }
for f in model.onnx meta.json policy.json; do grep -q "$(sha256sum "$M/$f" | cut -c1-64)" "$F" || { echo "$M/$f is not frozen"; exit 1; }; done
[ ! -e "$O/opened.json" ] || { echo "already opened: $O"; exit 1; }
cp "$F" "$O/opened.json"
$PY engine-v4/train/build41.py - - "$DATA/v4/c4" "$O/cache" --subset "$DATA/v41/plans/aslc_h5.json" aslc_h5
$PY engine-v4/train/build.py "$DATA/v41/lm" "$O/cache" pop_h5
for s in aslc_h4 pop_h4 wlasl_h4 fs_h4 ne_test; do for e in npz json; do ln -sf "$DATA/v4/final/cache/$s.$e" "$O/cache/"; done; done
for s in aslc_h5 pop_h5 aslc_h4 pop_h4 wlasl_h4; do $PY engine-v4/train/evaluate4.py --cache "$O/cache" --split $s --freeze "$O/opened.json" --out "$O/out/clips-$s.json" S2=v31:s2 main=v31:prod V4L=onnx:$L V41=onnx:$M; done
go(){ $PY engine-v4/bench/streams.py --cache "$O/cache" --split $1 --out "$O/st/$1"; for y in s2 main V4L V41; do case $y in V4L) m=$L;; V41) m=$M;; *) m=$y;; esac; engine-v4/bench/run.sh "$O/st/$1" "$O/ev/$1-$y.json" $m; done
  $PY engine-v4/bench/report.py "$O/st/$1.json" "$O/out/live-$1.json" S2="$O/ev/$1-s2.json" main="$O/ev/$1-main.json" V4L="$O/ev/$1-V4L.json" V41="$O/ev/$1-V41.json"; }
for s in aslc_h5 pop_h5 aslc_h4 pop_h4 wlasl_h4 fs_h4 ne_test; do go $s; done
