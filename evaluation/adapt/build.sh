#!/bin/sh
# Bundle an evaluation script with the shipped engine code: sh build.sh embed OUT_DIR
set -e
old=""
if [ "$1" = benchmark-3.1 ]; then
  mkdir -p "$2/sprint3" && git archive b077658 lib engine-v3/web $(git ls-tree -r --name-only b077658 public/models | grep 'labels.json$') | tar x -C "$2/sprint3"
  ln -sfn "$PWD/node_modules" "$2/sprint3/node_modules"; old="--alias:sprint3=$2/sprint3/lib/adapt/engine.ts"
fi
npx esbuild "evaluation/adapt/$1.ts" $old --bundle --platform=node --format=esm --packages=external --outfile="$2/$1.mjs" --log-level=warning
