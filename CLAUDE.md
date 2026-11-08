# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Project

MetAgent is a Manifest V3 browser extension (Chromium + Firefox) that detects a Solana token mint from the URL of trading sites (DexScreener, GMGN, Birdeye, pump.fun, …) and shows that token's Meteora **DLMM** and **DAMM v2** pools in a floating widget. It also sends Telegram/browser alerts when a pool appears for a watched token. DAMM v1 pools are excluded on purpose (`MetAgent.isDammV1` and `MetAgent.classifyPoolType` in `src/shared/pools.js`).

[CODEMAP.md](CODEMAP.md) is the detailed index (feature → file → function, stylesheet map, normalized pool object schema). Read it before searching, and update it when you add files, filters, or architecture layers.

## Development

There is no build step, linter, or runtime dependency. All code is plain JavaScript loaded straight from the repo. `package.json` exists only for the test script.

- **Tests**: `npm test` (Node's built-in `node:test`, Node 22+, no packages). Run one file with `node --test tests/api.test.js`, or one test with `node --test --test-name-pattern="normalizePair" tests/`. `tests/load.js` runs the content scripts in a `vm` sandbox with a fake `window`/`location`/`chrome.storage`. Arrays returned from the sandbox come from another realm, so wrap them in `Array.from()` before `assert.deepEqual`. `tests/structure.test.js` loads every manifest entry (and the background via `importScripts`) in a fake browser and checks that the script lists match and that every `MetAgent.x` / `qf.x` the code uses is defined somewhere; it fails on a load-order mistake or a typo in a namespace call. `background.js` logic and DOM rendering are not covered.

- **Chromium**: `chrome://extensions` → Developer mode → Load unpacked → select the repo root. After a code change, click the reload icon on the extension card and refresh the target tab.
- **Firefox**: `about:debugging#/runtime/this-firefox` → Load Temporary Add-on → pick `manifest.json`.
- Background logs go to the service worker inspector (Chromium) or the add-on debugger (Firefox). Content-script logs go to the page's DevTools console.
- Releasing: bump `version` and `version_name` in `manifest.json`, update the version in `README.md`, and add an entry to `RELEASE_NOTES.md`. `*.zip`/`*.xpi`/`*.crx` packages are gitignored. Leave `design/` (source artwork, e.g. the preset logos in `design/logos/`), `tests/` and `node_modules/` out of a package. Strip metadata (EXIF/XMP/C2PA) from images before committing them.

## Architecture

**Two execution contexts:**
- `background.js` (service worker; also loaded as `background.scripts` for Firefox) makes **every** cross-origin request: DexScreener, the Meteora data APIs (`dlmm.datapi.meteora.ag`, `damm-v2.datapi.meteora.ag`), the Solana RPCs, and Telegram. This avoids the page's CSP, for example on pump.fun. Content scripts never `fetch` external APIs directly. They send messages instead.
- Content scripts (`src/**` + `content.js`) render the widget on the page.

**Protocol** (`src/shared/protocol.js`, loaded first by the background and both content-script entries): every message name (`MetAgent.MSG`), every extension storage key (`MetAgent.KEYS`), the Telegram settings merge (`mergeTelegramSettings`) and a JSDoc typedef of the pools payload. Never write a message name or `metagent_*` key as a string literal; add it there. Messages carry their name in `type`.

**Message router** (`api.runtime.onMessage` in `background.js`) dispatches on `msg.type` (`msg.action` is still accepted from older content scripts): `FETCH_POOLS` (returns enriched pairs for an address), `PING`, `GET_TAB_ID`, `CHECK_NOW` (runs a notification check right away), `TEST_TELEGRAM`, and Quick Fill's `WALLET_BALANCE` / `POOL_INFO`. The background pushes `POOLS_ENRICHED`, `POOL_CREATED`, `TG_SUCCESS` and `TG_ERROR` to tabs. A new host to fetch from also needs an entry in `manifest.json` `host_permissions`.

**Shared namespace, no modules:** every content file starts with `var MetAgent = window.MetAgent = window.MetAgent || {};` and attaches functions and state to it. Load order matters and is defined only in `manifest.json` → `content_scripts[0].js` / `.css`. The toolbar-click injection in `background.js` reads that list through `runtime.getManifest()`. Top-level `const`/`let` in content scripts share one global scope across files, so put shared values on `MetAgent`, not in top-level bindings.

`src/shared/protocol.js`, `src/shared/pools.js`, `src/shared/rugcheck.js` and `src/shared/solana.js` are also loaded by the background (`importScripts` in Chrome, `background.scripts` in Firefox; the two lists must match, which the structure test checks), so keep them free of DOM and `window`-only code.

`content.js` loads last and is guarded by `window.__METAGENT_INJECTED__` so a second injection does nothing.

**Data flow:** `content.js` notices URL changes (`window.navigation` destination URL, `popstate`, plus a 150ms polling fallback, because these sites are SPAs) → `MetAgent.extractAddressesFromURL` → background `resolveAndFetchPools` (progressive updates: first pools from DexScreener or the Meteora search, then Round 1, each Phase 2 pool and the RPC safety result; each payload has an increasing `seq`) + `enrichMeteoraPools` → `MetAgent.normalizePair` (fee/TVL, APR, live active-bin price gap vs weighted-median benchmark, trusted-quote check) → `MetAgent.state.cachedAllPools` → `MetAgent.getFilteredAndSortedPools` → `MetAgent.renderPoolsView` (`src/cards.js`). A new token's scan replaces one still in flight. Filters reset when the token changes. A 1.5s self-scheduling auto-poll refreshes the active token (backoff on errors, paused while collapsed or the tab is hidden); background.js deduplicates pool responses for 1.2s (plus a 60s SWR cache for instant token switching) and pauses a host after HTTP 429.

**State & persistence:**
- In-memory state lives in `src/state.js` (`MetAgent.state`, `defaultFilterState`, `defaultHotkeys`). The filter modal edits `draftFilterState` and copies it into `filterState` on Apply.
- Extension storage keys start with `metagent_` (for example `metagent_pending_notifs` for the watchlist, `metagent_tg_*` for Telegram settings). Telegram settings are written to both `storage.sync` and `storage.local` (`src/notifications/storage.js`). The watchlist is in `storage.local` only.
- In content scripts, every watchlist write goes through `MetAgent.updateWatchlist(mutate, callback)` (`src/notifications/storage.js`), which queues read-modify-writes. Don't `get`/`set` `metagent_pending_notifs` directly. The background check re-reads the list before removing alerted mints.
- Widget position (`metagent_widget_pos`) and the collapsed state (`metagent_widget_collapsed`, synced live across tabs) are in `storage.local`.
- The colour preset (`metagent_theme`, `storage.local`, synced live) lives in `src/theme.js`, loaded by both content-script entries. Stylesheets write accent/background colours as `var(--metagent-<token>, <default>)` so Default needs no variables; a preset's variables are set inline on each root window. A new top-level window must call `MetAgent.paintTheme(el)` before it's appended. Translucent borders, glows and washes use `--metagent-glow` (the secondary, or a tint of the primary when the secondary is near-white, so white presets don't light the window grey; those presets also build the secondary's shades from the glow); solid accents use `--metagent-secondary`. Amethyst, Blaze, Candy and Midnight also set `--metagent-ring`/`-btn-ring`/`-lift` (`EMPHASIS`), read in a "Preset emphasis" block at the end of each stylesheet; Default, Jungle and Crimson leave them unset and must stay pixel-identical. Pool cards have no hover effect on any preset: they always show the lit look (surface, glow outline, shadow), and the top pool's outline uses the tertiary. Status colours (ok/warn/danger) keep their meaning but get a per-preset shade from the `STATUS` table in `theme.js` (`--metagent-<role>`, `-text`, `-deep`), chosen to stand out from that preset's colours. Type colours follow the preset to keep the hue count low: DLMM = glow, DAMM v2 = a lighter (or, on pale glows, darker) shade of it, Top Pool = tertiary. `tests/theme.test.js` checks hue band, contrast and distinctness. Write a new status colour as `var(--metagent-<role>, <Default literal>)`, never a bare hex.

**Notifications:** two paths share `alertWatchlistEntry()` in `background.js`. (1) A `pool_notifier` alarm runs every minute → `checkNotifications()` checks each pending watchlist token against the DLMM/DAMM v2 APIs and DexScreener, filtered by the token's chosen target (`DLMM`, `DAMM v2`, or both). (2) `alertFromLiveData()` checks every fresh Phase 2 pool result from `getPoolsCached`, so a watched token open in a tab alerts within one poll. An entry leaves `metagent_pending_notifs` only after Telegram confirms delivery (or right away when Telegram is off); a failed send is kept and retried after ~55s (or Telegram's `retry_after`). An in-flight lock per mint plus a watchlist re-read prevent duplicate alerts.

**Quick Fill (`app.meteora.ag` and `www.meteora.ag` only):** a separate `content_scripts[1]` entry (`content-quickfill.js` + `src/quickfill/`) with hotkeys that fill Meteora's position and create-pool forms from saved strategies. Keep the scanner widget in entry `[0]`, because toolbar injection reads that list. Settings are in `storage.local` under `metagent_quickfill`.
- **The strategy window on Meteora only receives commands** (run by hotkey or click, status, per-tab Token CA). All settings are edited in the main window's Settings window (`src/settings/`, gear button or `openSettings` hotkey), which runs on trading sites only. Both sides go through `qf.store` (`src/quickfill/store.js`): `update(mutate)` queues read → sanitize → write, and `watch` pushes saves to open Meteora tabs. Form fields and their conditions come from `qf.strategyFields` (`validate.js`), so keep them there.
- The main window has no collapse button: collapsing is by the `toggleWidget` hotkey only. The gear sits in its place and works while collapsed.
- Settings and the strategy window are built with `MetAgent.h` (`src/config.js`, DOM calls + `textContent`), not `innerHTML`. Their look reuses the main window's classes (`.metagent-modal-*`, `.metagent-btn-fapply`, `.metagent-filter-card`, `.metagent-switch`, `.metagent-kbd`); `styles/quickfill.css` repeats that palette as variables because entry `[1]` loads no other stylesheet.
- `qf.isOwnUi` (`selectors.js`) excludes every MetAgent window from Meteora DOM lookups and hotkeys. The main window and Settings can be on a Meteora page after a toolbar click, and Settings has look-alike labels.
- **It only fills. It must never submit.** Every page click goes through `dom.safeClick` (`src/quickfill/selectors.js`), which refuses submit, wallet, swap and lock controls via `qf.isForbiddenControl` (`src/quickfill/validate.js`). "Permanently lock" and Start Time are never touched.
- All Meteora DOM lookups live in `selectors.js`. Stay inside the labelled field: the page has look-alikes ("Initial Fee 50%" vs the quick "50%" amount button, two identical "Select token" boxes). Dropdown options have zero height while opening, so check DOM presence, not size. Button groups expose no selected state and can't be read back.
- Meteora rules the code depends on: with Auto-Fill on, range and shape changes rewrite both amounts, so a fill turns it off; entering an amount resets the range a moment later, so the range is set and re-checked; Time Scheduler with a 50% initial fee removes "Quote + Compounding" (`qf.dammInitialFees`), so fees are set before the collection mode.
- Balances come from derived token accounts via `getMultipleAccounts` (`src/shared/solana.js`). Don't use `getTokenAccountsByOwner`: publicnode rejects it and mainnet-beta takes seconds. The wallet field only ever holds a public address; `qf.checkWallet` refuses anything shaped like a private key and never echoes it.
- `tests/quickfill.test.js` and `tests/solana.test.js` cover the pure logic only. After changing `selectors.js` or `fill.js`, test against the live site by loading the unpacked extension, because Meteora's page can't be mocked meaningfully.

## Conventions

- Templates are built with `innerHTML`. Wrap **every** API-sourced or stored value (token symbol/name, addresses, URLs, error text) in `MetAgent.escapeHtml()`, because token creators choose those strings. Telegram messages use legacy Markdown, so pass names through `escapeTgMarkdown()` in `background.js`.

- All DOM ids and CSS classes start with `metagent-` so they don't clash with host pages. The widget uses `z-index: 2147483647`.
- Only clickable elements get a `:hover` state; containers, cards and rows don't. Window text is not selectable (`user-select: none` on `#metagent-widget`, `.metagent-modal-overlay` and `#metagent-qf`); only inputs are. Copyable values get a click-to-copy control instead.
- Use `MetAgent.extApi` (content) or `api` (background) for the `browser || chrome` adapter. Don't call `chrome.*` directly.
- Licensing (`.agents/rules/licensing.md`): never put a personal real name in LICENSE, copyright headers, metadata, or docs. Use `MetAgent Contributors` (or `Arceonweb3`).
- Keep the "not affiliated with Meteora" disclaimer in user-facing docs.
