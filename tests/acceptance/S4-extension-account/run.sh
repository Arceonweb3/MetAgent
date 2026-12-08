#!/bin/sh
# Runs the S4 hidden benchmark. Usage: sh run.sh [unit|e2e|all]
DIR="$(cd "$(dirname "$0")" && pwd)"
REPO="${METAGENT_REPO:-$HOME/MetAgent-hackathon/MetAgent}"
export METAGENT_REPO="$REPO"
MODE="${1:-all}"
if [ "$MODE" = unit ] || [ "$MODE" = all ]; then
  (cd "$REPO" && node --test "$DIR/bg.bench.test.js") || FAIL=1
fi
if [ "$MODE" = e2e ] || [ "$MODE" = all ]; then
  (cd "$REPO" && node "$DIR/build.mjs") || exit 1
  (cd "$REPO" && METAGENT_EXTENSION_PATH="$DIR/dist" npx playwright test -c "$DIR/playwright.config.js") || FAIL=1
fi
exit ${FAIL:-0}
