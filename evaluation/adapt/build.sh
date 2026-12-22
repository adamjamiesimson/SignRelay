#!/bin/sh
# Bundle a benchmark script with the shipped engine code: sh build.sh embed OUT_DIR
npx esbuild "evaluation/adapt/$1.ts" --bundle --platform=node --format=esm --packages=external --outfile="$2/$1.mjs" --log-level=warning
