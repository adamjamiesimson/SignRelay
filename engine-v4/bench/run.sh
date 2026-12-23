#!/bin/bash
# run.sh STREAM_PREFIX OUT SYSTEM [run-worker options]     SYSTEM: main | s2 | s2c (s2 with its continuous decoder on) | DIR of an exported V4 model. Four processes.
# main needs MAIN_ROOT, a checkout of the production branch.
here=$(cd "$(dirname "$0")/../.." && pwd); p=$1; o=$2; s=$3; shift 3; cd "$here"
case $s in main) a="--root $MAIN_ROOT --both-hands --model ${MAIN_MODEL:-public/models/asl-v31}";; s2) a="--continuous false --model ${S2_MODEL:-public/models/asl-v31}";; s2c) a="--continuous true --model ${S2_MODEL:-public/models/asl-v31}";; *) a="--continuous false --v4 --model $s";; esac
for k in 0 1 2 3; do node engine-v3/bench/run-worker.mjs "$p" "$o.$k" $a --part $k/4 "$@" > "$o.$k.log" 2>&1 & done; wait
node -e 'const f=require("fs"),o=process.argv[1],r=[0,1,2,3].map(k=>JSON.parse(f.readFileSync(o+"."+k)));f.writeFileSync(o,JSON.stringify({...r[0],events:r.flatMap(x=>x.events)}));for(const k of [0,1,2,3])f.rmSync(o+"."+k)' "$o"
