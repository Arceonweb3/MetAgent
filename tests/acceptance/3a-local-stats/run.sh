#!/bin/sh
# Runs the hidden benchmark for 3a-local-stats. Usage: sh run.sh [unit|e2e|all]
DIR="$(cd "$(dirname "$0")" && pwd)"
REPO="${METAGENT_REPO:-$HOME/MetAgent-hackathon/MetAgent}"
export METAGENT_REPO="$REPO"
MODE="${1:-unit}"
if [ "$MODE" = unit ] || [ "$MODE" = all ]; then
  (cd "$REPO" && TZ=America/New_York node --test "$DIR/stats.bench.test.js" "$DIR/router.bench.test.js") || FAIL=1
fi
if [ "$MODE" = e2e ] || [ "$MODE" = all ]; then
  (cd "$REPO" && node -e "import('./scripts/build.js').then(m=>m.buildExtension({outDir:process.argv[1],silent:true}))" "$DIR/dist") || exit 1
  (cd "$REPO" && METAGENT_EXTENSION_PATH="$DIR/dist" npx playwright test -c "$DIR/pw.config.mjs") || FAIL=1
fi
exit ${FAIL:-0}
