# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Project

MetAgent is a Manifest V3 browser extension (Chromium + Firefox) that detects a Solana token mint from the URL of trading sites (DexScreener, GMGN, Birdeye, pump.fun, …) and shows that token's Meteora **DLMM** and **DAMM v2** pools in a floating widget. It also sends Telegram/browser alerts when a pool appears for a watched token. DAMM v1 pools are excluded on purpose (`MetAgent.isDammV1` and `MetAgent.classifyPoolType` in `src/shared/pools.js`).

[CODEMAP.md](CODEMAP.md) is the detailed index (feature → file → function, stylesheet map, normalized pool object schema). Read it before searching, and update it when you add files, filters, or architecture layers.

## Development

There is no build step, linter, or runtime dependency. All code is plain JavaScript loaded straight from the repo. `package.json` exists only for the test script.

- **Tests**: `npm test` (Node's built-in `node:test`, Node 22+, no packages). Run one file with `node --test tests/api.test.js`, or one test with `node --test --test-name-pattern="normalizePair" tests/`. `tests/load.js` runs the content scripts in a `vm` sandbox with a fake `window`/`location`/`chrome.storage`. Arrays returned from the sandbox come from another realm, so wrap them in `Array.from()` before `assert.deepEqual`. `background.js` and DOM rendering are not covered.

- **Chromium**: `chrome://extensions` → Developer mode → Load unpacked → select the repo root. After a code change, click the reload icon on the extension card and refresh the target tab.
- **Firefox**: `about:debugging#/runtime/this-firefox` → Load Temporary Add-on → pick `manifest.json`.
- Background logs go to the service worker inspector (Chromium) or the add-on debugger (Firefox). Content-script logs go to the page's DevTools console.
- Releasing: bump `version` and `version_name` in `manifest.json`, update the version in `README.md`, and add an entry to `RELEASE_NOTES.md`. `*.zip`/`*.xpi`/`*.crx` packages are gitignored.

## Architecture

**Two execution contexts:**
- `background.js` (service worker; also loaded as `background.scripts` for Firefox) makes **every** cross-origin request: DexScreener, the Meteora data APIs (`dlmm.datapi.meteora.ag`, `damm-v2.datapi.meteora.ag`), the Solana RPCs, and Telegram. This avoids the page's CSP, for example on pump.fun. Content scripts never `fetch` external APIs directly. They send messages instead.
- Content scripts (`src/**` + `content.js`) render the widget on the page.

**Message router** (`api.runtime.onMessage` in `background.js`) dispatches on `msg.type || msg.action`: `METAGENT_FETCH_POOLS` (returns enriched pairs for an address), `METAGENT_PING`, `get_tab_id`, and `check_now` (runs a notification check right away). A new host to fetch from also needs an entry in `manifest.json` `host_permissions`.

**Shared namespace, no modules:** every content file starts with `var MetAgent = window.MetAgent = window.MetAgent || {};` and attaches functions and state to it. Load order matters and is defined only in `manifest.json` → `content_scripts[0].js` / `.css`. The toolbar-click injection in `background.js` reads that list through `runtime.getManifest()`. Top-level `const`/`let` in content scripts share one global scope across files, so put shared values on `MetAgent`, not in top-level bindings.

`src/shared/pools.js` and `src/shared/rugcheck.js` are also loaded by the background (`importScripts` in Chrome, `background.scripts` in Firefox), so keep them free of DOM and `window`-only code.

`content.js` loads last and is guarded by `window.__METAGENT_INJECTED__` so a second injection does nothing.

**Data flow:** `content.js` notices URL changes (`window.navigation`, patched `pushState`/`replaceState`, `popstate`, plus a 400ms polling fallback, because these sites are SPAs) → `MetAgent.extractAddressesFromURL` → background `resolveAndFetchPools` (early Phase 1 from DexScreener alone, safety check pending) + `enrichMeteoraPools` → `MetAgent.normalizePair` (fee/TVL, APR, live active-bin price gap vs weighted-median benchmark, trusted-quote check) → `MetAgent.state.cachedAllPools` → `MetAgent.getFilteredAndSortedPools` → `MetAgent.renderPoolsView` (`src/cards.js`). Scans are single-flight. Filters reset when the token changes. A 1.5s self-scheduling auto-poll refreshes the active token (backoff on errors, paused while collapsed or the tab is hidden); background.js deduplicates pool responses for 1.2s (plus a 60s SWR cache for instant token switching) and pauses a host after HTTP 429.

**State & persistence:**
- In-memory state lives in `src/state.js` (`MetAgent.state`, `defaultFilterState`, `defaultHotkeys`). The filter modal edits `draftFilterState` and copies it into `filterState` on Apply.
- Extension storage keys start with `metagent_` (for example `metagent_pending_notifs` for the watchlist, `metagent_tg_*` for Telegram settings). Telegram settings are written to both `storage.sync` and `storage.local` (`src/notifications/storage.js`). The watchlist is in `storage.local` only.
- In content scripts, every watchlist write goes through `MetAgent.updateWatchlist(mutate, callback)` (`src/notifications/storage.js`), which queues read-modify-writes. Don't `get`/`set` `metagent_pending_notifs` directly. The background check re-reads the list before removing alerted mints.
- Widget position (`metagent_widget_pos`) and the collapsed state (`metagent_widget_collapsed`, synced live across tabs) are in `storage.local`.

**Notifications:** two paths share `alertWatchlistEntry()` in `background.js`. (1) A `pool_notifier` alarm runs every minute → `checkNotifications()` checks each pending watchlist token against the DLMM/DAMM v2 APIs and DexScreener, filtered by the token's chosen target (`DLMM`, `DAMM v2`, or both). (2) `alertFromLiveData()` checks every fresh Phase 2 pool result from `getPoolsCached`, so a watched token open in a tab alerts within one poll. An entry leaves `metagent_pending_notifs` only after Telegram confirms delivery (or right away when Telegram is off); a failed send is kept and retried after ~55s (or Telegram's `retry_after`). An in-flight lock per mint plus a watchlist re-read prevent duplicate alerts.

## Conventions

- Templates are built with `innerHTML`. Wrap **every** API-sourced or stored value (token symbol/name, addresses, URLs, error text) in `MetAgent.escapeHtml()`, because token creators choose those strings. Telegram messages use legacy Markdown, so pass names through `escapeTgMarkdown()` in `background.js`.

- All DOM ids and CSS classes start with `metagent-` so they don't clash with host pages. The widget uses `z-index: 2147483647`.
- Use `MetAgent.extApi` (content) or `api` (background) for the `browser || chrome` adapter. Don't call `chrome.*` directly.
- Licensing (`.agents/rules/licensing.md`): never put a personal real name in LICENSE, copyright headers, metadata, or docs. Use `MetAgent Contributors` (or `Arceonweb3`).
- Keep the "not affiliated with Meteora" disclaimer in user-facing docs.
