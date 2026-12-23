#!/bin/bash
# Try thresholds in the real worker on development streams.  live_policy.sh MODEL_DIR WORK_DIR TEMPERATURE "u,p,c u,p,c ..." STREAM_PREFIX ...
here=$(cd "$(dirname "$0")/../.." && pwd); cd "$here"; m=$1; w=$2; T=$3; L=$4; shift 4; mkdir -p "$w"
for q in $L; do IFS=, read -r u p c <<< "$q"; d="$w/$q"; mkdir -p "$d"; ln -sf "$m/model.onnx" "$m/meta.json" "$d/"; echo "{\"temperature\":$T,\"max_unknown\":$u,\"min_top1\":$p,\"min_margin\":null,\"min_proto\":$c,\"min_hand_frames\":3}" > "$d/policy.json"
  for s in "$@"; do o="$d/$(basename "$s").json"; [ -s "$o" ] || engine-v4/bench/run.sh "$s" "$o" "$d"; done; done
