#!/bin/sh
# Bundle an evaluation script with the shipped engine code: sh build.sh embed OUT_DIR
set -e
old=""
if [ "$1" = benchmark-3.1 ]; then
  mkdir -p "$2/sprint3" && git archive b077658 lib engine-v3/web $(git ls-tree -r --name-only b077658 public/models | grep 'labels.json$') | tar x -C "$2/sprint3"
  ln -sfn "$PWD/node_modules" "$2/sprint3/node_modules"; old="--alias:sprint3=$2/sprint3/lib/adapt/engine.ts"
fi
if [ "$1" = benchmark-4 ] || [ "$1" = benchmark-5 ]; then
  mkdir -p "$2/adapt31" && git archive 1d5b9f4 lib engine-v3/web $(git ls-tree -r --name-only 1d5b9f4 public/models | grep 'labels.json$') | tar x -C "$2/adapt31"
  ln -sfn "$PWD/node_modules" "$2/adapt31/node_modules"; old="--alias:adapt31=$2/adapt31/lib/adapt/engine.ts"
  mkdir -p "$2/adapt40" && git archive 55018db lib engine-v3/web $(git ls-tree -r --name-only 55018db public/models | grep 'labels.json$') | tar x -C "$2/adapt40"
  ln -sfn "$PWD/node_modules" "$2/adapt40/node_modules"; old="$old --alias:adapt40=$2/adapt40/lib/adapt/engine.ts --alias:adapt40-tuning=$2/adapt40/lib/adapt/tuning-v31.ts"
fi
if [ "$1" = migration-5 ]; then
  for v in 31:1d5b9f4 42:2b380a2; do n=${v%%:*} c=${v#*:}; mkdir -p "$2/adapt$n" && git archive $c lib engine-v3/web $(git ls-tree -r --name-only $c public/models | grep 'labels.json$') | tar x -C "$2/adapt$n"
    ln -sfn "$PWD/node_modules" "$2/adapt$n/node_modules"; old="$old --alias:adapt$n=$2/adapt$n/lib/adapt/engine.ts --alias:adapt$n-store=$2/adapt$n/lib/adapt/store.ts"; done
fi
npx esbuild "evaluation/adapt/$1.ts" $old --bundle --platform=node --format=esm --packages=external --outfile="$2/$1.mjs" --log-level=warning
