# MetAgent code map

Load order: `manifest.json` is the source of truth (`content_scripts[0]` scanner, `content_scripts[1]` Quick Fill, `background.scripts`). Don't copy the lists here.

Data flow: URL change (`content.js`) → `MetAgent.extractAddressesFromURL` → `FETCH_POOLS` → `bg.servePools` / `bg.getPools` (`src/bg/pools.js`) → the final payload (or a cached one, then the fresh one as `POOLS_ENRICHED`) → `MetAgent.normalizePair` → `MetAgent.applyPoolsResult` → `state.cachedAllPools` → `MetAgent.getFilteredAndSortedPools` → `MetAgent.renderPoolsView`.

## Feature → file → function

| Feature | File | Functions / selectors |
| :--- | :--- | :--- |
| Message names, storage keys, payload typedef, messaging the background | `src/shared/protocol.js` | `MetAgent.MSG`, `KEYS`, `extApi`, `ask` / `tell`, `readTelegramSettings`, `isContextAlive`, `PoolsPayload` |
| Shadow root, own-element lookups | `src/ui/shadow.js` | `MetAgent.shadowHost`, `shadowReady`, `$`, `$$`, `activeElement`, `eventTarget`, `removeStaleHosts`, `UI_STYLES` |
| Stored values | `src/shared/store.js` | `MetAgent.createStore` → `load`, `update`, `set`, `watch`; `MetAgent.extStorage` (`get`/`set`/`remove`, promise form: the only direct storage.local calls in the pages) |
| Safe markup, DOM builder, constants | `src/config.js` | `MetAgent.html`, `rawHtml`, `setHtml`, `escapeHtml`, `h`, `SOL_ADDR_RE`, `IGNORE_ADDRESSES`, `PRICE_GAP_WARN_PCT` (10), `PRICE_GAP_CRITICAL_PCT` (20), `priceGapLevel` |
| Pool helpers (content + background) | `src/shared/pools.js` | `MINTS` (WSOL, USDC), the quote token list (`TRUSTED_QUOTE_MINTS`, `SOL_MINTS_LOWER`, `STABLE_USD_MINTS_LOWER`), `classifyPoolType`, `isShownPool`, `isDammV1`, `isTrustedQuotePool`, `poolDisplayName`, `tokenUsdPrice`, `meteoraPoolUrl`, `meteoraCreatePoolUrl`, `getMissingPoolTypes`, `isAddressLike` |
| Rug check | `src/shared/rugcheck.js`, `src/bg/pools.js`, `src/cards/token-bar.js`, `src/cards/pool-card.js` | `evaluateTokenRugRisk`, `parseMintAccountRpc`, `fetchMintSecurity`, `bg.rugSignals`, `MetAgent.isRugGateBlocking` (`src/state.js`) |
| Solana keys, token accounts | `src/shared/solana.js` | `solana.PROGRAMS` (token, Token-2022, ATA program ids), `solana.isPublicKey`, `deriveTokenAccounts`, `percentOfRaw` |
| Hotkey helpers | `src/shared/hotkey.js` | `MetAgent.hotkey.matches`, `label`, `fromEvent`, `fromStored`, `findConflicts` |
| Colour presets | `src/theme.js`, `icons/logos/<preset>.png` | `themePresets`, `themeVars`, `paintTheme`, `applyTheme`, `saveTheme`, `startTheme`, `themeLogo`, `themeLogoGlow` |
| Icons | `src/ui/icons.js` | `MetAgent.iconHtml`, `icon` (close, gear, bell, check, copy, tick; Settings nav: sliders, keyboard, bars, droplet, plusSquare, plusCircle, more; `className` option, no inline styles) |
| Feedback label, clipboard | `src/ui/helpers.js` | `MetAgent.flashLabel`, `copyText` |
| Centred windows | `src/ui/window.js` | `MetAgent.overlayWindow` (one open at a time, dialog semantics, focus trap/restore, keys kept from the page, Escape + backdrop close, short exit animation) |
| Motion | `styles/base.css` | Timing tokens `--metagent-motion-*`, keyframes `metagent-rise-in`, class `.metagent-stagger` (children enter one after another), reduced-motion rule for the centred windows |
| State, filter defaults | `src/state.js` | `MetAgent.state`, `defaultFilterState`, `defaultHotkeys`, `isFilterActive`, `resetFilterState`, `cloneFilterState`, `poolWaitsForDexListing` |
| Formatters | `src/formatters.js` | `formatUSD`, `formatFeeRate`, `formatPctChange`, `truncateAddr` |
| URL → token address | `src/url.js` | `extractAddressesFromURL` (site rules first), `addressInURLFallback` (any URL shape the rules miss; skips wallet pages and other chains), `detectAddressKindFromURL`, `detectOtherChain` |
| Scan reply → pool objects | `src/scan/payload.js` | `fetchAllMeteoraPools`, `fetchPoolsViaBackground`, `normalizePoolsPayload`, `normalizePair` |
| Filter + sort | `src/filter/apply.js` | `visiblePools` (the one "Verified quotes only" filter), `getFilteredAndSortedPools` |
| Pool list, no-pools and error views | `src/cards/render.js` | `renderPoolsView`, `renderNoPools`, `renderError` |
| One pool card, rug gate | `src/cards/pool-card.js` | `poolCardHtml`, `rugGateHtml` |
| Token bar, rug pill, drawer and banner | `src/cards/token-bar.js` | `renderTokenBarHtml`, `renderTokenRugBannerHtml`, `renderRugPillHtml`, `renderRugDrawerHtml`, `bindTokenBarEvents`, `onClickOnce`, `formatPoolAge` |
| Notify card, missing-pool card and bar | `src/cards/notify.js` | `notifyTargetsFor`, `notifyCardHtml`, `bindNotifyCard`, `missingPoolCardHtml`, `missingPoolBarHtml`, `syncNotifyButtonState` |
| Filter window: lifecycle, control events | `src/filter/events.js` | `createFilterModal`, `close/toggleFilterModal`, `MetAgent.filterWindow` |
| Filter window: state to screen | `src/filter/sync.js` | `updateFilterModalUI` |
| Filter window: fixed layout | `src/filter/markup.js` | `filterWindowCard` (MetAgent.h) |
| Filter window: chips, multi-select values | `src/filter/chips.js` | `renderChipGrid`, `poolsForFilterType`, `toggleMultiSelectValue`, `pruneMultiSelect`, `paintRatioSliderBg` |
| Settings window | `src/settings/` | `openSettingsModal(tab)`, `settingsUi`; `window.js` → `GROUPS`/`TABS` (segmented General / Quick Fill switch, icon nav, header shows the open section), `sw.refreshNavDirty`; `strategies.js` → slot rows with a ••• menu (Delete, two-step) and form; `strategy-fields.js` → `sw.switchRow`, `sw.strategyFieldRenderers`; `damm-pane.js`; `backup.js` → `MetAgent.backup.build` / `parse` |
| Alerts window, Telegram settings, watchlist | `src/notifications/` | `createNotificationsModal`, `loadNotificationsData`, `switchNotifTab`; `storage.js` → `getNotificationSettings`, `saveNotificationSettings`, `MetAgent.watchlist`; `watchlist.js` → `renderWatchlist`; `markup.js` → `notificationsWindowCard` (fixed layout, MetAgent.h) |
| Widget frame | `src/widget/shell.js` | `createWidget`, `updateHeaderTooltips`, `paintCollapsed` |
| Widget position (corner) | `src/widget/position.js` | `loadWidgetCorner`, `getWidgetCorner`, `applyWidgetCorner`, `saveWidgetCorner`, `restoreWidgetPosition` (drops the old drag spot); corners in `src/config.js` (`WIDGET_CORNERS`); picker in `src/settings/general.js` |
| Status pill, skeleton, filter dot, title blink | `src/widget/status.js` | `setStatus`, `flashStatusError`, `showLoading`, `syncFilterDot`, `startTitleBlink` |
| Scan, live poll, collapse | `src/scan/controller.js` | `scan`, `applyPoolsResult`, `receivePoolsPush`, `applyDeferredResult`, `refreshLive`, `startAutoPoll`, `stopAutoPoll`, `onWindowFocus`, `setCollapsed`, `toggleCollapse` |
| Main window hotkeys | `src/widget/hotkeys.js`, `src/widget/hotkey-store.js` | `handleHotkey`; `hotkeyStore`, `sanitizeHotkeys`, `loadSavedHotkeys`, `saveHotkeys` |
| Background messages, storage changes (content side) | `src/runtime/listeners.js` | `listenToExtension` |
| Bootstrap, URL watching | `content.js` | injection guard, `init`, `watchUrl` |
| Router, toolbar click, alarm | `background.js` | message `Map`, `action.onClicked`, `pool_notifier` alarm |
| Requests, 429 pause, RPC | `src/bg/http.js` | `bg.fetchJson`, `postJson`, `rpc`, `hedgedFirst`, `TIMEOUTS` |
| Caches | `src/bg/cache.js` | `bg.createCache`, `sessionMirror` |
| Messages to tabs | `src/bg/tabs.js` | `bg.sendToTab`, `broadcast`, `sendToWatchTab` (alert and alert failure: one MetAgent tab that confirms it) |
| Reading API answers (pure; `repairQuotePrices` edits the pairs it gets) | `src/bg/parse.js` | `bg.meteoraData`, `searchPairs`, `estimateMeteoraData`, `repairQuotePrices`, `benchmark`, `rugSignals`, `tokenNames`, `targetMintOfPair` |
| Token scan | `src/bg/pools.js` | `resolveAndFetchPools`, `enrichMeteoraPools`, `bg.getPools`, `servePools`, `datapiPool`, `onFreshPools` |
| Watchlist alerts, Telegram | `src/bg/alerts.js` | `bg.alertFromPools`, `checkWatchlist`, `findAlertPool`, `buildPoolAlertMessage`, `escapeTgMarkdown`, `sendTelegram`, `sendTestAlert` |
| Quick Fill wallet balance, pool tokens | `src/bg/quickfill.js` | `bg.walletBalance`, `quickFillPoolInfo` |
| Quick Fill rules, validation, amounts | `src/quickfill/validate.js` | `qf.validateStrategy`, `strategyFields`, `dammInitialFees`, `parseRoute`, `marketPriceOf`, `isForbiddenControl`, `checkWallet`, `checkHotkey`, `isPlainHotkey`, `hotkeyNote`, `applyOffset` |
| Quick Fill defaults, stored settings, backup files | `src/quickfill/defaults.js` | `qf.defaultSettings`, `newStrategy`, `addStrategy`, `removeStrategy`, `sanitizeSettings`, `parseImport`, `checkImportedSettings` |
| Quick Fill settings | `src/quickfill/store.js` | `qf.store` (`metagent_quickfill`) |
| Meteora DOM lookups, the only click path | `src/quickfill/selectors.js` | `qf.dom.safeClick`, `fieldButton`, `tokenField`, `dropdownOptions`, `qf.isOwnUi` |
| Form fill runner | `src/quickfill/fill.js` | `qf.fillStrategy`, `fillDamm` |
| Strategy window, Quick Fill hotkeys | `src/quickfill/widget.js`, `hotkeys.js`, `content-quickfill.js` | `qf.widget` (`mount`, `triggerSlot`, `onRouteChange`), `qf.setupHotkeys` |

## Stylesheets

`styles/base.css` loads first: UI tokens (`--metagent-ui-*` on `.metagent-root`), root reset, parts several windows share. Then per window: `widget.css` + `cards/` (main window: `token-bar`, `pool-card`, `states`, `rug`, `emphasis`), `filter.css`, `settings/` (`shell` incl. footer, `forms`, `hotkeys`, then `narrow`: the phone layout, last so it overrides), `notifications/` (alerts: `frame`, `telegram`, `watchlist`), `quickfill.css` (strategy window; base.css loads on Meteora too).

The order in `MetAgent.UI_STYLES` is the cascade order. Files in a folder were cut from one stylesheet, so keep them in that order; a later one can override an earlier one.

## Gotchas by area

**Background**
- `background.js` only wires up. `src/bg/` files attach to `MetAgent.bg` and register no browser listeners. `pools.js` starts reading its saved caches from `storage.session` while it loads.
- Router messages: `FETCH_POOLS`, `PING`, `GET_TAB_ID`, `CHECK_NOW`, `TEST_TELEGRAM`, `WALLET_BALANCE`, `POOL_INFO`. Pushes to tabs: `POOLS_ENRICHED`, `POOL_CREATED`, `TG_SUCCESS`, `TG_ERROR`.
- `http.js` holds the only `fetch`. A host that answers 429 is paused for `Retry-After` (or 30s); `postJson` (Telegram) is not paused. `bg.rpc` asks PublicNode first, mainnet-beta too after 350ms or on failure.
- Caches (`bg.createCache`): `justSettled` 1.2s, `recentResults` 60s stale-while-revalidate, `mintSecurity` 5 min (30s after an RPC failure), `datapiPools` 4s (a miss 15s), `searchAnswers` 5s (Meteora search, failures not kept), `knownMints` / `pairMints` 500 each. `sessionMirror` keeps mints, mint security and the newest 10 results in `storage.session` (1s debounce), because Chrome stops the idle worker. Content scripts ping at most every 20s while the user is active.
- Scan: Round 1 = DexScreener, Meteora search per type and the RPC mint check, in parallel. Phase 2 = Data API details for the top 6 pools by volume; the rest are estimated. An unlabelled pool unknown to the Data API is rejected. `partial: true` when a request that can drop pools failed.
- Every payload has an increasing `seq` and holds only `MetAgent.isShownPool` pools.
- `servePools` with `fast: true`: a just-settled result, else a recent one marked `stale` (the fresh one is pushed as `POOLS_ENRICHED`), else the final result, so the window fills in all at once behind the skeleton. `fast: false` (silent polls): the final result.
- `bg.datapiPool` is shared by scans, alerts and Quick Fill. `retryMiss` (Quick Fill) asks again for a missing pool.

**Markup and styling**
- `MetAgent.setHtml` is the only `innerHTML` write. A value that needs markup is built with `html```; a nested plain template string gets escaped, so nest `html``` results instead. `outerHTML` is only read (`patchContent` compares blocks).
- `flashLabel` restores content, class and inline style, so a `show` function can add a class such as `is-copied`.
- The stylesheets use `!important` only where a rule must beat a more specific one (5 left, listed in `tests/structure.test.js`). Don't add new ones: raise the selector's specificity instead.

**Splitting a file**
- A helper one file needs from another goes on `MetAgent` as a flat name (`MetAgent.poolCardHtml`), so `tests/structure.test.js` can see it and check the load order. It can't see names under `MetAgent.settingsUi` (`sw.*`).
- A file that assigns to `MetAgent` runs again on a toolbar re-injection. Anything that must exist once needs a guard like `if (sw.panes.damm) return;`.

**Shadow root**
- A new stylesheet goes in `MetAgent.UI_STYLES` and `web_accessible_resources`, nowhere else. The host stays hidden until every listed sheet has loaded. Windows inherit nothing from the page (`all: initial` on the host), so a root window sets its own font.
- Inside the root `document.contains(el)` is false: use `el.isConnected`. `document.body.innerText` and lookups on `document` no longer see MetAgent's text.
- Anything measured right after mounting waits for `MetAgent.shadowReady()`: the sheets load asynchronously (Quick Fill's dock).
- `shadow.js` keeps its first copy when the toolbar re-runs the scanner's files, so Quick Fill and the scanner share one root on Meteora. A page re-render can remove the host: `shadowHost()` puts it back with its windows (`overlayWindow.element`, `qf.widget.keepAttached`, the scanner's 150ms URL poll in `content.js`; skipped by an orphaned script).

**Scan and main window**
- A new token's scan replaces one in flight (`scanGeneration`). Filters reset when the token changes. `applyPoolsResult` drops a payload whose `seq` isn't newer than the one on screen.
- A `POOLS_ENRICHED` push applies only to the token on screen. An incomplete one never replaces more pools. While the filter window is open it waits in `state.deferredResult` until the window closes.
- Auto-poll: 1.5s (3s without pools), 4× slower while the window isn't focused (`document.hasFocus()`, true with focus in a page iframe; `onWindowFocus` catches up), no overlap, backoff doubling up to 24s / 48s. Paused while collapsed or the tab is hidden; skipped while the filter window is open. A `partial` result with fewer pools keeps the last good data.
- The widget sits flush in the corner chosen in Settings → General (`metagent_widget_corner`, a `createStore`, other tabs follow; in the backup). It is only a `data-corner` attribute: `styles/widget.css` anchors the widget to that edge, so collapsing folds up in a top corner and down in a bottom one. Never place the widget with inline pixel offsets.
- Collapsing is by the `toggleWidget` hotkey only (no button; the gear works while collapsed). It writes `metagent_widget_collapsed` (other tabs follow) and closes the filter and alerts windows, not Settings. Switching to another token inside the page opens it again (`scan({ navigated })`, saved); a page load keeps the saved state. While Settings is open, the other shortcuts pause.
- `state.js` has no DOM code: whoever changes state updates the view. The filter window edits `draftFilterState` and copies it into `filterState` on Apply.
- Rug gate: a `danger` result hides the pool cards behind "Show Pools Anyway" and blocks Alt+1/2/3/C until dismissed for that token.
- `renderPoolsView` skips the DOM write when markup is unchanged, otherwise patches only changed top-level blocks and keeps the scroll position. Wire listeners once per element (`onClickOnce`).
- The notify card offers all types when there are no pools, otherwise only the missing type. The unsaved choice lives in `state.notifyDraft`.
- A new token shows the full skeleton until the final result. After that, 24H CHANGE / price gap shimmer instead of "—" for up to 30s on a pool DexScreener hasn't listed (`MetAgent.poolWaitsForDexListing`). Polls re-render, which ends the wait.
- Pool names follow Meteora's on-chain token order; base/quote stay watched-token-first for price math. A trusted quote is checked by contract address, so a fake "USDC" doesn't pass.

**Alerts**
- One path: each fresh final scan result → `bg.alertFromPools` (registered with `bg.onFreshPools`), filtered by the token's target (DLMM, DAMM v2 or both).  Only pools with a trusted quote (`MetAgent.isTrustedQuotePool`) alert: the window hides the others by default and offers "Notify me" for them. Scans come from open widgets and from the 1-min `pool_notifier` alarm (`bg.checkWatchlist`, 3 watched tokens at a time).
- An entry leaves `metagent_pending_notifs` only after Telegram confirms delivery, or, with Telegram off, a MetAgent tab confirmed the browser alert (`{ shown: true }`). A failed send is kept and retried after ~55s (or Telegram's `retry_after`).
- The browser alert (title blink) and an alert failure go to one tab (`bg.sendToWatchTab`): the one that set the entry if still open, else the tab in use, else the most recent. Saved tab ids can point to another tab after a browser restart; any MetAgent tab will do.
- A per-mint in-flight lock plus a watchlist re-read prevent duplicate alerts. The background writes the watchlist directly, re-reading it right before.
- In the alerts window, watchlist changes re-render only the list, never the Telegram inputs, so typing isn't overwritten.

**Theme and styles** (details in the `src/theme.js` header)
- Write accent/background colours as `var(--metagent-<token>, <Default literal>)`. Default sets no variables.
- A window adjusts a shared base.css part only under its own scope (e.g. `#metagent-settings-overlay .metagent-btn-fapply`).
- Pool cards have no hover effect on any preset; the top pool's outline uses the tertiary. Only clickable elements get `:hover`.
- Window text is not selectable; only inputs are. Copyable values get a click-to-copy control.
- Windows use `z-index: 2147483647`.

**Quick Fill**
- Pages (`qf.parseRoute`): `/dlmm/<pool>` (up to 5 strategies), `/dammv2/<pool>` (one balance %, auto-fill on load), `/create/dlmm/standard` and `/create/dammv2/standard` (up to 3 each). Each list starts with one strategy and grows with the add button and shrinks with delete in Settings, never below one (`qf.MAX_STRATEGIES`, `qf.addStrategy`, `qf.removeStrategy`). Hotkeys go by position, so deleting moves later strategies to the previous hotkey; hotkeys only run strategies that exist. Other create modes show "not supported"; other pages hide the window.
- The strategy window only receives commands (hotkey/click, status, per-tab Token CA). All settings are edited in the main window's Settings, which runs on trading sites only. Form fields come from `qf.strategyFields`.
- Auto-start (`autoStart` per DLMM strategy, `dammAutoStart`; off by default, missing = off in old settings and backups): `qf.widget.triggerSlot` passes `{ start: true }`, the DAMM page-load fill doesn't, create pages ignore it. After the fill is read back, `startPosition` in `fill.js` refuses a mismatched connected wallet or an unticked risk box, waits up to 3s for the form's one submit button (`dom.startButton`) to be enabled with a start label, then clicks it; otherwise the status says "Not started" with the reason.
- The Token CA is per tab in `sessionStorage` (`metagent_qf_token`), set from the `?metagent_mint=` parameter added by `MetAgent.meteoraCreatePoolUrl`.
- Hotkeys: capture-phase `keydown` on `window`; active while collapsed and in Meteora inputs, not inside MetAgent windows (`qf.isOwnUi`), not while Settings is open.
- Balances come from derived token accounts via `getMultipleAccounts`. Don't use `getTokenAccountsByOwner`: PublicNode rejects it and mainnet-beta takes seconds. `WALLET_BALANCE` is never cached; `POOL_INFO` is kept 60s.
- On `/dlmm/<pool>` the pill docks in Meteora's footer, right of Swap (`updateDock` in `widget.js`, `data-dock="swap"`). Expanded, the panel runs from the screen's left edge to the pill's right edge. It stays `position: fixed`, and falls back to the CSS position if the button is missing or there's no room.
- Meteora page quirks: `selectors.js` and `fill.js` headers.

**Tests**
- `tests/load.js`: `loadMetAgent` runs content scripts in a `vm` sandbox; `loadBackground` runs the background against fake `fetch` / `chrome.*`. Arrays from the sandbox come from another realm: wrap them in `Array.from()` before `assert.deepEqual`.
- `structure.test.js`: manifest lists, load order, every `MetAgent.x` / `qf.x` / `bg.x` defined, state fields declared, CSS scoping and variables, shadow stylesheets web-accessible, no CSS injected into the page, no own-element lookups on `document`, all markup through `setHtml`. `theme.test.js`: preset colours. `background.test.js`: scans, alerts, router, caches.
- `tests/e2e/` (Playwright, not part of `npm test`): `fixtures.js` launches Chromium with the extension, stubs the host pages and mocks the APIs from `token({...})` scenarios (service-worker requests are routed via `PW_EXPERIMENTAL_SERVICE_WORKER_NETWORK_EVENTS`). Specs: `scanner`, `windows` (dialogs, focus, backup, axe, 375px), `security` (hostile token names, Telegram Markdown), `quickfill` (stub DLMM form, no forbidden clicks, private-key wallet), `perf`, `live` (`@live`). Look up MetAgent's elements with `inShadow(page, sel)`; read storage through the `serviceWorker` fixture.

## Normalized pool object (`MetAgent.normalizePair`)

```typescript
{
  address: string,           // pair address
  name: string,              // "X / Y", Meteora's on-chain token order
  type: "DLMM" | "DAMM v2",
  price: number | null,      // USD
  priceGapPct: number | null,// vs weighted-median benchmark
  priceWarning: "none" | "mild" | "severe", // > 10% / > 20%
  binStep: number | null,    // DLMM only
  priceChange24h: number | null,
  volume24h: number,
  tvl: number,
  fee24h: number | null,     // USD; estimated only from a known fee tier
  fee24hPct: number | null,  // 24h fees / TVL
  feeTierPct: number | null, // base fee %
  apr: number | null,
  meteoraUrl: string,
  baseToken: object,         // DexScreener baseToken
  isTrustedQuote: boolean,
  awaitingDexListing: boolean, // from the Meteora search only: not on DexScreener (yet)
  _tokenMint: string,
}
```
