#!/bin/sh
# Runs the PF3 hidden benchmark: node --test on portfolioTotals, then builds the repo into ./dist and runs Playwright.
# Usage: sh run.sh [extra playwright args]
DIR="$(cd "$(dirname "$0")" && pwd)"
REPO="${METAGENT_REPO:-$HOME/MetAgent-hackathon/MetAgent}"
export METAGENT_REPO="$REPO"
node --test "$DIR/totals.unit.mjs" || exit 1
(cd "$REPO" && node "$DIR/build.mjs") || exit 1
cd "$REPO" && METAGENT_EXTENSION_PATH="$DIR/dist" npx playwright test -c "$DIR/playwright.config.js" "$@"
