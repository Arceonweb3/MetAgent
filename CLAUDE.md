# CLAUDE.md

MetAgent is a Manifest V3 browser extension (Chromium + Firefox 121+). It reads a Solana token mint from the URL of trading sites (DexScreener, GMGN, Birdeye, pump.fun, …) and shows that token's Meteora **DLMM** and **DAMM v2** pools in a floating widget, with Telegram/Discord/browser alerts for watched tokens. DAMM v1 is excluded on purpose (`isDammV1`, `classifyPoolType`).

[CODEMAP.md](CODEMAP.md) is the index: feature → file → function, per-area gotchas, the pool object schema. Read it before searching; update it when you add a file, filter or layer.

## Develop and test

- **ES modules + esbuild** (`"type": "module"`, zero runtime dependencies). `scripts/build.js` bundles the 3 entrypoints (`src/background.js`, `src/content.js`, `src/content-quickfill.js`) into unminified IIFE files in `dist/` and copies `src/manifest.json` (as `dist/manifest.json`), `styles/`, `icons/` and docs. `package.json` holds `esbuild`, Playwright (with axe) and `typescript` (`checkJs` across `src/**/*.js`) as dev dependencies. End users install the pre-built release `.zip` with zero Node/build requirement.
- `npm run build` builds `dist/` (~20ms); `npm run watch` rebuilds `src/` and re-copies `styles/`, `icons/`, and `src/manifest.json` on edits; `npm run typecheck` runs `tsc --noEmit` across all of `src/**/*.js` (`tsconfig.json`).
- `npm test` (Node 22+, `node:test`; `tests/load.js` bundles requested ESM modules with `esbuild.buildSync` into isolated `vm` sandboxes). One file: `node --test tests/api.test.js`. One test: `node --test --test-name-pattern="normalizePair" tests/`.
- E2E (`tests/e2e/`, Playwright loads the built `dist/` extension into Chromium): `npm run test:e2e` (builds `dist/`, runs mocked APIs on desktop + 375px + per-preset computed-style baseline assertions in `tests/e2e/preset-styles.baseline.json`), `npm run test:e2e:live` (real APIs + live `app.meteora.ag` Quick Fill selector checks across DLMM/DAMM v2 pool and create pages, Telegram/Discord mocked), `npm run test:e2e:perf` (numbers in `test-results/perf.json`). First run: `npx playwright install chromium`. Known bugs are `test.fail(...)` with a reason: remove it with the fix.
- CI: `.github/workflows/ci.yml` runs typecheck, unit tests, build, `web-ext lint`, deterministic packaging, and mocked E2E on push/PR; `.github/workflows/live-canary.yml` runs `test:e2e:live` nightly.
- The E2E tests cover the main window, windows, keyboard, accessibility (axe) and a Quick Fill run on a stub of Meteora's form. Still verify UI changes in the browser, and Quick Fill on the live site.
- Chromium: run `npm run build`, then `chrome://extensions` → Developer mode → Load unpacked → `dist/`. After a change, rebuild, reload the extension card and refresh the tab.
- Firefox: run `npm run build`, then `about:debugging#/runtime/this-firefox` → Load Temporary Add-on → `dist/manifest.json`.
- Logs: background → service worker inspector (Chromium) / add-on debugger (Firefox); content scripts → the page's console.

## Architecture

- **Background** (`src/background.js` + `src/bg/` → `dist/background.js`) makes every cross-origin request (DexScreener, Meteora data APIs, Solana RPC, Telegram, Discord), so page CSPs never block it. Content scripts never `fetch` external APIs; they send messages.
- **Content scripts** render the UI. Entry `content_scripts[0]` (`src/content.js` → `dist/content.js`) is the scanner widget on trading sites; `content_scripts[1]` (`src/content-quickfill.js` → `dist/content-quickfill.js`) is Quick Fill on `meteora.ag` (`app.`, `www.` and bare).
- **Shadow root:** every MetAgent element mounts inside one shadow root per page (`shadowHost`, `src/ui/shadow.js`). Stylesheets are linked inside it from `UI_STYLES`; nothing is injected into the host page, so no `content_scripts[].css`. Look up MetAgent's own elements with `$(id)` / `$$(sel)`, the focused one with `activeElement()`, and on a `window`/`document` listener read the real target with `eventTarget(e)` (`e.target` is only the host there). Look up the host page's DOM (Quick Fill reading Meteora's forms) on `document`.
- **Standard ES modules.** Use explicit `import` / `export` in every file under `src/`. No `var MetAgent` globals (`tests/structure.test.js` enforces this). Cross-bundle singletons shared when both `content.js` and `content-quickfill.js` run on `meteora.ag` live on `globalThis.__METAGENT_*__` (`shadow.js`, `theme.js`, `quickfill/store.js`, `state.js`).
- `src/shared/` files also bundle into `dist/background.js`: no DOM or `window`-only code there. Background-only code goes in `src/bg/`.

## Rules

**Data and markup**

- Token creators control symbols, names and URLs. Never let page or stored data become markup: build markup with ``html`…` `` (escapes every value) and windows with `h` (DOM calls + `textContent`). Only `rawHtml()`, `iconHtml()` and nested `html` results go in as markup. Markup is written only with `setHtml(el, html`…`)`, which throws on a plain string; `tests/structure.test.js` fails on any other `innerHTML` write. Fixed styling goes in the window's stylesheet as classes (`var(--metagent-<token>, <Default literal>)`, `:hover` in CSS); inline styles only for values computed at runtime.
- Telegram messages use HTML parse mode: pass token-chosen text through `escapeTgHtml()` (with a plain-text retry on entity parse errors). Discord messages: `escapeDiscordMarkdown()`, and every message keeps `allowed_mentions: { parse: [] }` (`discordMessagePayload`).
- Check every address before any request: `isPublicKey` (`src/shared/solana.js`) for real addresses, `isAddressLike` only for URL input.
- Show an unknown fee tier or bin step as "—", never a guessed value. Estimate fees from volume only when the fee tier is known.

**Protocol and storage**

- Message names (`MSG`) and storage keys (`KEYS`) live in `src/shared/protocol.js`. Never write one as a string literal. Messages carry their name in `type`. Content scripts send them only with `ask` (needs the reply) or `tell` (fire and forget), never `runtime.sendMessage`.
- Use `extApi`, never `chrome.*` directly. Content scripts reach `storage.local` only through `extStorage` (promise form) or `createStore`, never with callbacks.
- A new host to fetch from needs an entry in `src/manifest.json` `host_permissions`.
- Storage keys start with `metagent_`.
- Stored values the pages read and write go through `createStore(key, { sanitize })` (`src/shared/store.js`). Never `get`/`set` a store's key directly. Exceptions: Telegram and Discord settings (plain `storage.local` keys, `src/notifications/storage.js`; never `storage.sync`, they move between browsers only through the backup file), widget position and collapsed state (plain keys).
- Every watchlist change in the pages goes through `watchlist` (`src/notifications/storage.js`), which routes writes to the background single writer (`MSG.WATCHLIST_MUTATE`).

**Quick Fill**

- It only fills, except for auto-start: an opt-in (off by default) per DLMM pool strategy (`autoStart`) and for the DAMM v2 pool page (`dammAutoStart`). Only after a hotkey or click (never on the DAMM page-load fill), never on create pages, it clicks the position form's own submit button, and the user's wallet still has to approve.
- Every page click goes through `dom.safeClick`, which refuses submit, wallet, swap and lock controls via `isForbiddenControl`, or through `dom.startPosition` (auto-start only, called only by `startPosition` in `fill.js`), which clicks only `dom.startButton()` with an exact `isStartControl` label. Don't weaken any of them; `tests/structure.test.js` enforces the two click paths.
- The wallet field holds a public address only. `checkWallet` refuses anything shaped like a private key and never echoes it.
- Keep the scanner widget in `content_scripts[0]`: the toolbar-click injection reads that list.
- Its tests cover pure logic only. After changing `selectors.js` or `fill.js`, test on the live site.

**UI**

- All DOM ids, CSS classes and custom elements start with `metagent-`.
- Centred windows over the page use `overlayWindow` (`src/ui/window.js`).
- CSS changes that aren't meant to change the look (refactors, cleanups, theming) must leave the Default preset pixel-identical: compare computed styles before and after on every preset (`tests/e2e/windows.spec.js` enforces `tests/e2e/preset-styles.baseline.json` automatically). A deliberate visual change may change Default: name it in the commit message, check it in the browser on every preset, and refresh the baseline with `UPDATE_PRESET_BASELINE=1`.

**Release, privacy, licensing**

- Release: bump `version` and `version_name` in `src/manifest.json`, the version in `README.md`, and add a `RELEASE_NOTES.md` entry. `npm run package` verifies a clean git tree, runs `scripts/build.js` into a clean staging directory, and writes a deterministic `MetAgent-v<version>.zip` + `MetAgent-v<version>.zip.sha256` ready for end users to verify, unzip, and Load Unpacked (`*.zip`/`*.zip.sha256`/`*.xpi`/`*.crx`/`dist/` are gitignored).
- Strip metadata (EXIF/XMP/C2PA) from images before committing them.
- Never put a personal real name in LICENSE, copyright headers, metadata or docs: use `MetAgent Contributors` (or `Arceonweb3`). See `.agents/rules/licensing.md`.
- Keep the "not affiliated with Meteora" disclaimer and the Meteora DLMM referral code disclosure in user-facing docs.
