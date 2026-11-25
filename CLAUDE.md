# CLAUDE.md

MetAgent is a Manifest V3 browser extension (Chromium + Firefox 121+). It detects tokens and wallets across **6 chains** — **Solana** (Meteora **DLMM** and **DAMM v2**) and 5 **Delta Liquidity** EVM chains (**Robinhood** `4663`, **Base** `8453`, **BNB Chain** `56`, **Arc** `5042`, **Elysium** `99901` — Uniswap **V4** and **V3**) — from trading terminals, DEXes, and explorers, surfacing top liquidity pools, safety checks, wallet LP history, Quick Fill, and Telegram/Discord/browser alerts in one floating widget. DAMM v1 and Uniswap V2 are excluded on purpose (`classifyPoolType`).

[CODEMAP.md](CODEMAP.md) is the index: feature → file → function, per-area gotchas, and schemas. Read it before searching; update it when you add a file, filter, chain, or layer.

## Develop and test

- **ES modules + esbuild** (`"type": "module"`, zero runtime dependencies). `scripts/build.js` bundles all **4 entrypoints** (`src/background.js`, `src/content.js`, `src/content-quickfill.js`, `src/content-quickfill-delta.js`) into unminified IIFE files in `dist/`, validates manifest assets and `host_permissions`, and copies `src/manifest.json` (as `dist/manifest.json`), `styles/`, `icons/`, and docs. `package.json` holds `esbuild`, Playwright (with axe), and `typescript` (`checkJs` on `src/shared/` and `src/bg/`) as dev dependencies. End users install the pre-built release `.zip` with zero Node/build requirement.
- `npm run build` builds `dist/` (~20ms); `npm run watch` rebuilds on edits; `npm run typecheck` runs `tsc --noEmit` (`tsconfig.json`, `checkJs` on `src/shared/` and `src/bg/`).
- `npm test` (Node 22+, `node:test`; `tests/load.js` bundles requested ESM modules with `esbuild.buildSync` into isolated `vm` sandboxes). One file: `node --test tests/api.test.js`. One test: `node --test --test-name-pattern="normalizePair" tests/`.
- E2E (`tests/e2e/`, Playwright loads the built `dist/` extension into Chromium): `npm run test:e2e` (builds `dist/`, runs mocked APIs on desktop + 375px + per-preset computed-style baseline assertions across all 8 colour presets in `tests/e2e/preset-styles.baseline.json`), `npm run test:e2e:live` (real APIs + live `app.meteora.ag` Quick Fill selector checks, Telegram/Discord mocked), `npm run test:e2e:perf` (numbers in `test-results/perf.json`). First run: `npx playwright install chromium`. Known bugs are `test.fail(...)` with a reason: remove it with the fix.
- CI: `.github/workflows/ci.yml` runs typecheck, unit tests, build, `web-ext lint`, deterministic packaging, and mocked E2E on push/PR; `.github/workflows/live-canary.yml` runs `test:e2e:live` nightly.
- Still verify UI changes in the browser, and verify Quick Fill changes live on `app.meteora.ag` and `deltaliquidity.app`.
- Chromium: run `npm run build`, then `chrome://extensions` → Developer mode → Load unpacked → `dist/`. After a change, rebuild, reload the extension card, and refresh the tab.
- Firefox: run `npm run build`, then `about:debugging#/runtime/this-firefox` → Load Temporary Add-on → `dist/manifest.json`.
- Logs: background → service worker inspector (Chromium) / add-on debugger (Firefox); content scripts → the page's console.

## Architecture

- **Chain & venue registry (`src/shared/chains.js`):** single source of truth for all 6 chains (`solana`, `robinhood`, `base`, `bsc`, `arc`, `elysium`), their venues (`meteora` vs `delta`), badges (`SOL`, `RH`, `BASE`, `BNB`, `ARC`, `ELY`), public RPCs, contracts, trusted quotes, explorers, and URL builders. Chain-specific behaviour sits behind the registry; the UI exists once and takes `chain` as a parameter.
- **Chain allowlist (`metagent_enabled_chains`):** all 6 chains are enabled by default and can be toggled individually in Settings → General (`Chains` card). `detectPageTarget`, the background message router, the watchlist alert loop, and the wallet view treat disabled chains like unsupported ones; watchlist entries for disabled chains stay stored and pause until re-enabled.
- **Background (`src/background.js` + `src/bg/` → `dist/background.js`):** makes every cross-origin request (DexScreener, Meteora data APIs, Solana RPC, public EVM RPCs + Multicall3, GoPlus, Telegram, Discord), so page CSPs never block it. Content scripts never `fetch` external APIs; they send messages.
- **Content scripts (4 bundles total):**
  - `content_scripts[0]` (`src/content.js` → `dist/content.js`, **must stay index 0** for toolbar-click injection): scanner widget, wallet view, Filter, Settings, and Alerts across trading terminals, DEXes, and explorers.
  - `content_scripts[1]` (`src/content-quickfill.js` → `dist/content-quickfill.js`): Meteora Quick Fill on `meteora.ag` (`app.`, `www.`, and bare).
  - `content_scripts[2]` (`src/content-quickfill-delta.js` → `dist/content-quickfill-delta.js`): Delta Liquidity Quick Fill on `deltaliquidity.app`.
- **Quick Fill core + adapters:** shared core (`src/quickfill/{validate,defaults,store,hotkeys,widget}.js`) + thin site adapters in `src/quickfill/meteora/` and `src/quickfill/delta/`. Dual stores (`metagent_quickfill` for Meteora, `metagent_quickfill_delta` for Delta), one shared strategy hotkey set (`Alt+1`–`Alt+5`).
- **Shared multi-chain wallet view (`src/shared/wallet-model.js`):** one canonical `WalletView { chain, address, positions[], totals, coverage }` model populated by two background adapters — `src/bg/wallet/solana-lp.js` (Meteora datapi LP history, 1-year coverage) and `src/bg/wallet/evm-positions.js` (on-chain V3/V4/Delta Ladder open & recently closed positions, `last N blocks` coverage) — rendered by one unified UI (`src/cards/wallet/`). View preferences (unit, hide dust/empty, hidden tokens) are strictly **session-only** and never persisted.
- **Shadow root:** every MetAgent element mounts inside one shadow root per page (`shadowHost`, `src/ui/shadow.js`). Stylesheets are linked inside it from `UI_STYLES`; nothing is injected into the host page, so no `content_scripts[].css`. Look up MetAgent's own elements with `$(id)` / `$$(sel)`, the focused one with `activeElement()`, and on a `window`/`document` listener read the real target with `eventTarget(e)` (`e.target` is only the host there). Look up the host page's DOM (Quick Fill reading Meteora/Delta forms) on `document`.
- **Standard ES modules:** use explicit `import` / `export` in every file under `src/`. No `var MetAgent` globals (`tests/structure.test.js` enforces this). Cross-bundle singletons shared across content scripts live on `globalThis.__METAGENT_*__` (`shadow.js`, `theme.js`, `quickfill/store.js`, `state.js`).
- `src/shared/` files also bundle into `dist/background.js`: no DOM or `window`-only code there. Background-only code goes in `src/bg/`.

## Rules

**Data, ToS, referrals, and markup**
- **Delta Liquidity ToS:** NEVER call Delta's private `/ix/*` or `/api/*` endpoints (`tests/structure.test.js` enforces this). EVM data comes exclusively from public DexScreener, GoPlus Security, and public EVM RPCs (`eth_call`, Multicall3 `aggregate3`, `eth_getLogs`, `eth_getBalance`).
- **Referral parameters (both rules side by side — enforced by `tests/structure.test.js`):**
  - **Meteora DLMM:** `meteoraPoolUrl("DLMM", ...)` appends `?referral_code=9AY32DUVFD` (disclosed in `README.md`). DAMM v2 and create-pool URLs carry no referral code.
  - **Delta Liquidity:** `deltaPoolUrl(...)` and `deltaCreatePoolUrl(...)` carry **zero** referral parameters (Delta has no referral system). Never append a referral query param to any `deltaliquidity.app` link.
- Token creators control symbols, names, and URLs. Never let page or stored data become markup: build markup with ``html`…` `` (escapes every value) and windows with `h` (DOM calls + `textContent`). Only `rawHtml()`, `iconHtml()`, and nested `html` results go in as markup. Markup is written only with `setHtml(el, html`…`)`, which throws on a plain string; `tests/structure.test.js` fails on any other `innerHTML` write. Fixed styling goes in the window's stylesheet as classes (`var(--metagent-<token>, <Default literal>)`, `:hover` in CSS); inline styles only for values computed at runtime.
- Telegram messages use legacy Markdown: pass names through `escapeTgMarkdown()`. Discord messages: `escapeDiscordMarkdown()`, and every message keeps `allowed_mentions: { parse: [] }` (`discordMessagePayload`).
- Validate every address and chain at the router boundary before any outbound request: `isPublicKey` (`src/shared/solana.js`) for Solana, `isEvmAddress` / `isV4PoolId` (`src/shared/evm.js`) for EVM, and `isAddressLike(addr, chain)` (`src/shared/pools.js`) for URL/chain-aware input.
- Show an unknown fee tier, bin step, tick spacing, or unavailable metric (e.g., PnL on EVM) as "—", never a guessed value. Estimate fees from volume only when the fee tier is known.

**Protocol and storage**
- Message names (`MSG`) and storage keys (`KEYS`) live exclusively in `src/shared/protocol.js`. Never write a `metagent_` name as a string literal elsewhere (`tests/structure.test.js` enforces this). Messages carry their name in `type`. Content scripts send them only with `ask` (needs the reply) or `tell` (fire and forget), never `runtime.sendMessage`.
- Use `extApi`, never `chrome.*` directly. Content scripts reach `storage.local` only through `extStorage` (promise form) or `createStore`, never with callbacks.
- Required `host_permissions` in `src/manifest.json` cover Solana sources, DexScreener, Telegram, and Discord; EVM hosts (GoPlus + 9 EVM RPC origins) live in `optional_host_permissions` and are requested when EVM chains are enabled. Never put `wss://` or non-HTTP(S) schemes in `host_permissions` (`scripts/build.js` validates this).
- Existing storage keys stay unchanged; legacy Solana watchlist entries (`{ mint }`) are normalized on read to `{ chain: "solana", address }`. Per-chain pool filters persist in `metagent_filters`. Wallet view preferences (unit, dust/empty toggle, hidden tokens) are **never** persisted.
- Stored values the pages read and write go through `createStore(key, { sanitize })` (`src/shared/store.js`). Never `get`/`set` a store's key directly. Exceptions: Telegram and Discord settings (`src/notifications/storage.js`; never `storage.sync`), widget corner, and collapsed state.
- Every watchlist change in the pages goes through `watchlist` (`src/notifications/storage.js`), keyed by `(chain, address)`.

**Quick Fill**
- It only fills, except for opt-in auto-start (off by default) on pool/ladder pages (`autoStart` per DLMM/Ladder strategy, `dammAutoStart` on DAMM v2). Only after a hotkey or click (never on DAMM page-load fill), never on create pages, it clicks the position form's own submit button, and the user's wallet still has to approve.
- Every page click goes through `dom.safeClick` (which refuses submit, wallet, swap, approve, and lock controls via venue-aware `isForbiddenControl`) or through `dom.startPosition` (auto-start only, called only by `startPosition` in `meteora/fill.js` and `delta/fill.js`), which clicks only `dom.startButton()` with an exact `isStartControl` label. Don't weaken either guard; `tests/structure.test.js` enforces both click paths.
- Both persisted wallet fields in Settings → General (Solana public address + EVM `0x` public address) hold public addresses only. `checkWallet` and `checkEvmWallet` refuse anything shaped like a Solana secret key, 64-hex EVM private key, or seed phrase, and never echo or store rejected input.
- Keep the scanner widget in `content_scripts[0]`: the toolbar-click injection reads that entry.
- Its unit tests cover pure logic only. After changing `selectors.js` or `fill.js`, test live on `app.meteora.ag` or `deltaliquidity.app`.

**UI**
- All DOM ids, CSS classes, and custom elements start with `metagent-`.
- Centred windows over the page use `overlayWindow` (`src/ui/window.js`).
- CSS changes that aren't meant to change the look (refactors, cleanups, theming) must leave all presets pixel-identical: compare computed styles before and after on all 8 presets (`tests/e2e/windows.spec.js` enforces `tests/e2e/preset-styles.baseline.json` automatically). A deliberate visual change may update the baseline: name it in the commit message, check it in the browser on every preset, and refresh with `UPDATE_PRESET_BASELINE=1`.

**Release, privacy, licensing**
- Release: bump `version` and `version_name` in `src/manifest.json`, the version in `README.md`, and add a `RELEASE_NOTES.md` entry. `npm run package` verifies clean tracked inputs, runs `scripts/build.js` into a clean staging directory, and writes a deterministic `MetAgent-v<version>.zip` + `MetAgent-v<version>.zip.sha256` ready for end users to verify, unzip, and Load Unpacked (`*.zip`/`*.zip.sha256`/`*.xpi`/`*.crx`/`dist/` are gitignored).
- Strip metadata (EXIF/XMP/C2PA) from images before committing them.
- Never put a personal real name in LICENSE, copyright headers, metadata, or docs: use `MetAgent Contributors` (or `Arceonweb3`). See `.agents/rules/licensing.md`.
- Keep the "not affiliated with Meteora" and "not affiliated with Delta Liquidity" disclaimers, and the Meteora DLMM referral disclosure (noting zero referral on Delta URLs), in user-facing docs.
