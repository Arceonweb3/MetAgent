#!/usr/bin/env bash
# assets-folder-move hidden benchmark. FULL=1 also runs npm test and the repo e2e suite.
set -u
B="$(cd "$(dirname "$0")" && pwd)"
REPO="${METAGENT_REPO:-$HOME/MetAgent-hackathon/MetAgent}"
cd "$REPO" || exit 1
node --test --test-concurrency=1 "$B"/*.test.js; N=$?
npx playwright test --config "$B/playwright.config.js"; P=$?
U=0; E=0
if [ "${FULL:-0}" = 1 ]; then
  npm test >"$B/npm-test.log" 2>&1; U=$?; tail -5 "$B/npm-test.log"
  npx playwright test --project=mocked --project=mocked-mobile >"$B/e2e.log" 2>&1; E=$?; tail -8 "$B/e2e.log"
fi
echo "node=$N playwright=$P npmtest=$U e2e=$E"
[ $N -eq 0 ] && [ $P -eq 0 ] && [ $U -eq 0 ] && [ $E -eq 0 ]
