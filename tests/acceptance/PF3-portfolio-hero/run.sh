#!/bin/sh
# Runs the PF3-portfolio-hero hidden benchmark: builds the repo into ./dist, then Playwright. Usage: sh run.sh [extra playwright args]
DIR="$(cd "$(dirname "$0")" && pwd)"
REPO="${METAGENT_REPO:-$HOME/MetAgent-hackathon/MetAgent}"
export METAGENT_REPO="$REPO"
(cd "$REPO" && node "$DIR/build.mjs") || exit 1
cd "$REPO" && METAGENT_EXTENSION_PATH="$DIR/dist" npx playwright test -c "$DIR/playwright.config.js" "$@"
