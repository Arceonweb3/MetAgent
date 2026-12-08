#!/bin/sh
# P1 hidden benchmark. Usage: sh run.sh   (builds into ./dist, then node + Playwright)
DIR="$(cd "$(dirname "$0")" && pwd)"
REPO="${METAGENT_REPO:-$HOME/MetAgent-hackathon/MetAgent}"
export METAGENT_REPO="$REPO"
(cd "$REPO" && node "$DIR/build.mjs") || exit 1
(cd "$REPO" && node --test "$DIR/p1.bench.test.js") || FAIL=1
(cd "$REPO" && METAGENT_EXTENSION_PATH="$DIR/dist" npx playwright test -c "$DIR/playwright.config.js") || FAIL=1
exit ${FAIL:-0}
