# CLAUDE.md

MetAgent is a Manifest V3 browser extension (Chromium + Firefox). It reads a Solana token mint from the URL of trading sites (DexScreener, GMGN, Birdeye, pump.fun, …) and shows that token's Meteora **DLMM** and **DAMM v2** pools in a floating widget, with Telegram/Discord/browser alerts for watched tokens. DAMM v1 is excluded on purpose (`MetAgent.isDammV1`, `MetAgent.classifyPoolType`).

[CODEMAP.md](CODEMAP.md) is the index: feature → file → function, per-area gotchas, the pool object schema. Read it before searching; update it when you add a file, filter or layer.

## Develop and test

- No build step, linter or runtime dependency: plain JavaScript loaded straight from the repo. `package.json` holds the test scripts and one dev dependency, Playwright (with axe), for the E2E tests.
- `npm test` (Node 22+, `node:test`). One file: `node --test tests/api.test.js`. One test: `node --test --test-name-pattern="normalizePair" tests/`.
- E2E (`tests/e2e/`, Playwright loads the unpacked extension into Chromium): `npm run test:e2e` (mocked APIs, desktop + 375px), `npm run test:e2e:live` (real APIs, Telegram mocked), `npm run test:e2e:perf` (numbers in `test-results/perf.json`). First run: `npx playwright install chromium`. Known bugs are `test.fail(...)` with a reason: remove it with the fix.
- The E2E tests cover the main window, windows, keyboard, accessibility (axe) and a Quick Fill run on a stub of Meteora's form. Still verify UI changes in the browser, and Quick Fill on the live site.
- Chromium: `chrome://extensions` → Developer mode → Load unpacked → repo root. After a change, reload the extension card and refresh the tab.
- Firefox: `about:debugging#/runtime/this-firefox` → Load Temporary Add-on → `manifest.json`.
- Logs: background → service worker inspector (Chromium) / add-on debugger (Firefox); content scripts → the page's console.

## Architecture

- **Background** (`background.js` + `src/bg/`) makes every cross-origin request (DexScreener, Meteora data APIs, Solana RPC, Telegram, Discord), so page CSPs never block it. Content scripts never `fetch` external APIs; they send messages.
- **Content scripts** render the UI. Entry `content_scripts[0]` is the scanner widget on trading sites; `content_scripts[1]` is Quick Fill on `meteora.ag` (`app.`, `www.` and bare).
- **Shadow root:** every MetAgent element mounts inside one shadow root per page (`MetAgent.shadowHost`, `src/ui/shadow.js`). Stylesheets are linked inside it from `MetAgent.UI_STYLES`; nothing is injected into the host page, so no `content_scripts[].css`. Look up MetAgent's own elements with `MetAgent.$(id)` / `MetAgent.$$(sel)`, the focused one with `MetAgent.activeElement()`, and on a `window`/`document` listener read the real target with `MetAgent.eventTarget(e)` (`e.target` is only the host there). Look up the host page's DOM (Quick Fill reading Meteora's forms) on `document`.
- **No modules.** Every content file starts with `var MetAgent = window.MetAgent = window.MetAgent || {};`. Top-level `const`/`let` share one scope across files, so put shared values on `MetAgent`.
- **Load order matters** and lives only in `manifest.json` (`content_scripts[].js`, `background.scripts`, mirrored by `importScripts` in `background.js`). A file may only call what it or an earlier file defines; a later file that must hear from an earlier one registers a listener or passes a callback. `tests/structure.test.js` enforces this.
- `src/shared/` files also load in the background: no DOM or `window`-only code there. Background-only code goes in `src/bg/`.

## Rules

**Data and markup**
- Token creators control symbols, names and URLs. Never let page or stored data become markup: build markup with ``MetAgent.html`…` `` (escapes every value) and windows with `MetAgent.h` (DOM calls + `textContent`). Only `MetAgent.rawHtml()`, `MetAgent.iconHtml()` and nested `html` results go in as markup. Markup is written only with `MetAgent.setHtml(el, html`…`)`, which throws on a plain string; `tests/structure.test.js` fails on any other `innerHTML` write. Fixed styling goes in the window's stylesheet as classes (`var(--metagent-<token>, <Default literal>)`, `:hover` in CSS); inline styles only for values computed at runtime.
- Telegram messages use legacy Markdown: pass names through `bg.escapeTgMarkdown()`. Discord messages: `bg.escapeDiscordMarkdown()`, and every message keeps `allowed_mentions: { parse: [] }` (`bg.discordMessagePayload`).
- Check every address before any request: `MetAgent.solana.isPublicKey` for real addresses, `MetAgent.isAddressLike` only for URL input.
- Show an unknown fee tier or bin step as "—", never a guessed value. Estimate fees from volume only when the fee tier is known.

**Protocol and storage**
- Message names (`MetAgent.MSG`) and storage keys (`MetAgent.KEYS`) live in `src/shared/protocol.js`. Never write one as a string literal. Messages carry their name in `type`. Content scripts send them only with `MetAgent.ask` (needs the reply) or `MetAgent.tell` (fire and forget), never `runtime.sendMessage`.
- Use `MetAgent.extApi`, never `chrome.*` directly. Content scripts reach `storage.local` only through `MetAgent.extStorage` (promise form) or `MetAgent.createStore`, never with callbacks.
- A new host to fetch from needs an entry in `manifest.json` `host_permissions`.
- Storage keys start with `metagent_`.
- Stored values the pages read and write go through `MetAgent.createStore(key, { sanitize })` (`src/shared/store.js`). Never `get`/`set` a store's key directly. Exceptions: Telegram and Discord settings (plain `storage.local` keys, `src/notifications/storage.js`; never `storage.sync`, they move between browsers only through the backup file), widget position and collapsed state (plain keys).
- Every watchlist change in the pages goes through `MetAgent.watchlist`.

**Quick Fill**
- It only fills, except for auto-start: an opt-in (off by default) per DLMM pool strategy (`autoStart`) and for the DAMM v2 pool page (`dammAutoStart`). Only after a hotkey or click (never on the DAMM page-load fill), never on create pages, it clicks the position form's own submit button, and the user's wallet still has to approve.
- Every page click goes through `dom.safeClick`, which refuses submit, wallet, swap and lock controls via `qf.isForbiddenControl`, or through `dom.startPosition` (auto-start only, called only by `startPosition` in `fill.js`), which clicks only `dom.startButton()` with an exact `qf.isStartControl` label. Don't weaken any of them; `tests/structure.test.js` enforces the two click paths.
- The wallet field holds a public address only. `qf.checkWallet` refuses anything shaped like a private key and never echoes it.
- Keep the scanner widget in `content_scripts[0]`: the toolbar-click injection reads that list.
- Its tests cover pure logic only. After changing `selectors.js` or `fill.js`, test on the live site.

**UI**
- All DOM ids, CSS classes and custom elements start with `metagent-`.
- Centred windows over the page use `MetAgent.overlayWindow` (`src/ui/window.js`).
- CSS changes that aren't meant to change the look (refactors, cleanups, theming) must leave the Default preset pixel-identical: compare computed styles before and after on every preset. A deliberate visual change may change Default: name it in the commit message and check it in the browser on every preset.

**Release, privacy, licensing**
- Release: bump `version` and `version_name` in `manifest.json`, the version in `README.md`, and add a `RELEASE_NOTES.md` entry. `npm run package` builds `MetAgent-v<version>.zip` from the last commit, without `design/`, `tests/` and `node_modules/` (`*.zip`/`*.xpi`/`*.crx` are gitignored).
- Strip metadata (EXIF/XMP/C2PA) from images before committing them.
- Never put a personal real name in LICENSE, copyright headers, metadata or docs: use `MetAgent Contributors` (or `Arceonweb3`). See `.agents/rules/licensing.md`.
- Keep the "not affiliated with Meteora" disclaimer in user-facing docs.
