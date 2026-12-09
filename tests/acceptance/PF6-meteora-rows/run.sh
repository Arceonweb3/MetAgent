#!/bin/sh
# Runs the PF6-meteora-rows hidden benchmark: node --test on mappers + store, then builds the repo into ./dist and runs Playwright.
# Usage: sh run.sh [extra playwright args]
DIR="$(cd "$(dirname "$0")" && pwd)"
REPO="${METAGENT_REPO:-$HOME/MetAgent-hackathon/MetAgent}"
export METAGENT_REPO="$REPO"
UNIT=0
node --test "$DIR/mappers.unit.mjs" "$DIR/store.unit.mjs" || UNIT=1
(cd "$REPO" && node "$DIR/build.mjs") || exit 1
cd "$REPO" && METAGENT_EXTENSION_PATH="$DIR/dist" npx playwright test -c "$DIR/playwright.config.js" "$@"
PW=$?
[ $UNIT -eq 0 ] && [ $PW -eq 0 ]
