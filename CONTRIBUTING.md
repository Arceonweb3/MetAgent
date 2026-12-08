# Contributing to MetAgent

MetAgent is a Manifest V3 browser extension (Chromium + Firefox 121+) that reads a Solana token mint from trading sites (DexScreener, GMGN, Birdeye, pump.fun, Axiom, BullX, Photon, Jupiter, Raydium, Solscan, FOMO, Titan, DEXTools) and shows its Meteora **DLMM** and **DAMM v2** pools in a floating widget, with wallet LP history, Quick Fill on `meteora.ag`, and Telegram/Discord/browser alerts for watched tokens. DAMM v1 is excluded on purpose (`isDammV1`, `classifyPoolType`).

Start with [CODEMAP.md](CODEMAP.md) to see where features live (feature → file → function, area gotchas, and the pool object schema). Please update `CODEMAP.md` if your PR adds a file, filter, or architectural layer.

## Prerequisites & Local Setup

Requires **Node.js 22+**.

```bash
npm install
npm run build
```

- **ES modules + esbuild** (`"type": "module"`, zero runtime dependencies): `scripts/build.js` bundles the 3 entrypoints (`src/background.js`, `src/content.js`, `src/content-quickfill.js`) into unminified IIFE files in `dist/` and copies `src/manifest.json` (as `dist/manifest.json`), `styles/`, `assets/icons/`, `assets/fonts/`, and docs. Dev dependencies (`esbuild`, Playwright + axe, `typescript`) live in `package.json`. End users install the pre-built release `.zip` with zero Node/build requirement.
- `npm run build` builds `dist/` (~20ms).
- `npm run watch` rebuilds `src/` and re-copies `styles/`, `assets/icons/`, `assets/fonts/`, and `src/manifest.json` on edits.
- `npm run typecheck` runs `tsc --noEmit` across all of `src/**/*.js` (`tsconfig.json`).
- `npm test` runs unit & structural tests (`node:test`; `tests/load.js` bundles requested ESM modules with `esbuild.buildSync` into isolated `vm` sandboxes).
  - One file: `node --test tests/api.test.js`
  - One test: `node --test --test-name-pattern="normalizePair" tests/`
- **E2E (`tests/e2e/`, Playwright loads `dist/` into Chromium):**
  - First run: `npx playwright install chromium`
  - `npm run test:e2e` — builds `dist/` and runs mocked desktop + 375px mobile suites plus per-preset computed-style assertions (`tests/e2e/preset-styles.baseline.json`).
  - `npm run test:e2e:live` — hits real APIs and live `app.meteora.ag` Quick Fill selector checks across DLMM/DAMM v2 pool and create pages (Telegram/Discord stay mocked).
  - `npm run test:e2e:perf` — records timing/DOM/memory metrics to `test-results/perf.json`.
- **CI:** `.github/workflows/ci.yml` runs typecheck, unit tests, build, `web-ext lint`, deterministic packaging, and mocked E2E on push/PR; `.github/workflows/live-canary.yml` runs `test:e2e:live` nightly.

### Loading Unpacked in a Browser

E2E covers the main window, modals, keyboard navigation, accessibility (axe), and stubbed Quick Fill forms. Still verify UI changes manually in a browser, and verify Quick Fill changes on live `app.meteora.ag`.

- **Chromium (Chrome / Brave / Edge):** run `npm run build`, open `chrome://extensions` → Developer mode → **Load unpacked** → select `dist/`. After edits, rebuild, reload the extension card, and refresh the tab.
- **Firefox (121+):** run `npm run build`, open `about:debugging#/runtime/this-firefox` → **Load Temporary Add-on** → select `dist/manifest.json`.
- **Logs:** background logs live in the service worker inspector (Chromium) / add-on debugger (Firefox); content script logs appear in the host page's console.

## Architecture

- **Background** (`src/background.js` + `src/bg/` → `dist/background.js`) makes every cross-origin request (DexScreener, Meteora Data APIs, Solana RPC, Telegram, Discord) so page CSPs never block requests. Content scripts never call `fetch` on external APIs; they message the background.
- **Content scripts** render the UI. `content_scripts[0]` (`src/content.js` → `dist/content.js`) is the scanner/wallet widget on trading sites; `content_scripts[1]` (`src/content-quickfill.js` → `dist/content-quickfill.js`) is Quick Fill on `meteora.ag` (`app.`, `www.`, and bare).
- **Shadow root:** Every MetAgent element mounts inside one shadow root per page (`shadowHost`, `src/ui/shadow.js`). Stylesheets load inside it from `UI_STYLES`; nothing is injected into the host page, so `src/manifest.json` has no `content_scripts[].css`. Look up MetAgent's own elements with `$(id)` / `$$(sel)`, the focused element with `activeElement()`, and the real target on a `window`/`document` listener with `eventTarget(e)`. Look up host-page DOM (Quick Fill reading Meteora's forms) on `document`.
- **Standard ES modules:** Use explicit `import` / `export` in every file under `src/`. No `var MetAgent` globals (`tests/structure.test.js` enforces this). Cross-bundle singletons shared when both `content.js` and `content-quickfill.js` run on `meteora.ag` live on `globalThis.__METAGENT_*__` (`shadow.js`, `theme.js`, `quickfill/store.js`, `state.js`).
- `src/shared/` also bundles into `dist/background.js`: keep it free of DOM or `window`-only code. Background-only code belongs in `src/bg/`.

## Coding Rules & Invariants

### Data & Markup
- Token creators control symbols, names, and URLs. Never let API or stored data become markup: build HTML with `` html`…` `` (escapes every interpolated value) and windows with `h` (DOM calls + `textContent`). Only `rawHtml()`, `iconHtml()`, and nested `html` results are inserted as markup.
- Write markup only through `setHtml(el, html`…`)`, which throws on plain strings; `tests/structure.test.js` fails on any other `innerHTML` write.
- Put fixed styling in the window's stylesheet as classes (`var(--metagent-<token>, <Default literal>)`, `:hover` in CSS); reserve inline styles for runtime-computed values.
- Telegram messages use HTML parse mode: pass token-chosen text through `escapeTgHtml()` (with plain-text retry on entity parse errors). Discord messages use `escapeDiscordMarkdown()` and always keep `allowed_mentions: { parse: [] }` (`discordMessagePayload`).
- Validate every address before any request: `isPublicKey` (`src/shared/solana.js`) for real Solana addresses, `isAddressLike` only for URL parsing.
- Show an unknown fee tier or bin step as `"—"`, never a guessed value. Estimate 24h fees from volume only when the fee tier is known.

### Protocol & Storage
- Message names (`MSG`) and storage keys (`KEYS`) live in `src/shared/protocol.js`. Never write them as raw string literals. Messages route by `type`. Content scripts send them only with `ask` (expects reply) or `tell` (fire and forget), never raw `runtime.sendMessage`.
- Use `extApi`, never `chrome.*` directly. Content scripts access `storage.local` only through `extStorage` (Promise form) or `createStore`, never with callbacks.
- Any new external host needs an entry in `src/manifest.json` `host_permissions` (HTTP/HTTPS patterns only).
- Storage keys start with `metagent_`.
- Stored values read/written by pages go through `createStore(key, { sanitize })` (`src/shared/store.js`). Never `get`/`set` a store's key directly. Exceptions: Telegram and Discord settings (plain `storage.local` keys in `src/notifications/storage.js`; never `storage.sync` — they move across browsers only via the backup file) and widget collapsed state.
- Every watchlist mutation from pages goes through `watchlist` (`src/notifications/storage.js`), which routes writes to the background single writer (`MSG.WATCHLIST_MUTATE`).

### Quick Fill Safety
- Quick Fill only fills forms, except for opt-in auto-start (`autoStart` per DLMM strategy, `dammAutoStart` on DAMM v2 pool pages — both off by default). Auto-start runs only after an explicit hotkey or click (never on DAMM page-load fill), never on create pages, clicks only the position form's own submit button, and the user's wallet still has to approve.
- Every page click goes through `dom.safeClick` (which refuses submit, wallet, swap, and lock controls via `isForbiddenControl`) or `dom.startPosition` (auto-start only, called only by `startPosition` in `fill.js`, accepting only `dom.startButton()` with an exact `isStartControl` label). Do not weaken either guard; `tests/structure.test.js` enforces both click paths.
- The wallet field holds a public address only. `checkWallet` refuses anything shaped like a private key and never echoes it.
- Keep the scanner widget in `content_scripts[0]`: toolbar-click injection reads that entry.
- Unit tests cover pure Quick Fill logic only. After editing `selectors.js` or `fill.js`, verify on live `app.meteora.ag`.

### UI & Visual Parity
- All DOM IDs, CSS classes, and custom elements start with `metagent-`.
- Centred modals use `overlayWindow` (`src/ui/window.js`).
- CSS refactors and cleanups must keep the Default preset pixel-identical (`tests/e2e/windows.spec.js` automatically verifies computed styles across all 7 presets against `tests/e2e/preset-styles.baseline.json`). For an intentional visual change, describe it in the PR/commit message, inspect all 7 presets in the browser, and regenerate the baseline with `UPDATE_PRESET_BASELINE=1 npx playwright test tests/e2e/windows.spec.js -g "colour preset"`.

### Privacy, Assets & Disclaimers
- Strip metadata (EXIF/XMP/C2PA) from images before committing them.
- Never put personal real names in `LICENSE`, copyright headers, metadata, or documentation: attribute to `MetAgent Contributors` (or `Arceonweb3`).
- Keep the "not affiliated with Meteora" disclaimer and the Meteora DLMM referral code disclosure in user-facing documentation.

## Pull Request Checklist

For large refactors or new site/protocol additions, please open an issue first to discuss the approach.

Before opening a PR:
- Run `npm run typecheck && npm test && npm run build`.
- Run `npm run test:e2e` for any UI, CSS, modal, wallet-view, or Quick Fill change.
- Add regression tests for bug fixes.
- Keep PRs focused; do not commit `dist/`, `*.zip`, or scratch output.
- Leave `version` / `version_name` in `src/manifest.json`, the version badge in `README.md`, and `RELEASE_NOTES.md` untouched (maintainers handle version bumps on release).

By contributing, you agree that your contributions will be licensed under the project's [LICENSE](LICENSE).

---

## For Maintainers: Releasing

1. Bump `version` and `version_name` in `src/manifest.json`, update the version badge in `README.md`, and add an entry to `RELEASE_NOTES.md`.
2. Verify a clean git tree, run `npm run typecheck && npm test && npm run test:e2e`, then run `npm run package` to generate the deterministic `MetAgent-v<version>.zip` and `MetAgent-v<version>.zip.sha256` release artifacts.
