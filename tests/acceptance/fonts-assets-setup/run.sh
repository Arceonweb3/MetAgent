#!/usr/bin/env bash
# fonts-assets-setup hidden benchmark: build, node checks, browser checks
set -u
B="$(cd "$(dirname "$0")" && pwd)"
REPO="${METAGENT_REPO:-$HOME/MetAgent-hackathon/MetAgent}"
cd "$REPO" || exit 1
npm run build --silent || { echo "BUILD FAILED"; exit 1; }
if [ ! -f "$B/baseline-fonts.json" ]; then
  BENCH_CAPTURE=1 METAGENT_EXTENSION_PATH="$B/baseline-dist" npx playwright test --config "$B/playwright.config.js" "$B/capture.bench.js" || exit 1
fi
node --test "$B"/*.test.js; N=$?
npx playwright test --config "$B/playwright.config.js" "$B/fonts.bench.js"; P=$?
echo "node=$N playwright=$P"
[ $N -eq 0 ] && [ $P -eq 0 ]
