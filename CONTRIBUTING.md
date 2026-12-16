# Contributing to MetAgent

MetAgent is a Manifest V3 browser extension (Chromium + Firefox 121+) for discovering and managing Meteora DLMM and DAMM v2 pools, tracking wallet LP history, filling Meteora forms via Quick Fill, and receiving Telegram/Discord/browser pool alerts. See [CODEMAP.md](CODEMAP.md) for architecture and key invariants.

## Local Setup & Commands

Requires **Node.js 22+**.

```bash
npm install
npm run build
```

- `npm run build` / `npm run watch` — bundle `src/` into unminified IIFEs in `dist/` and copy static assets.
- `npm run typecheck` — run `tsc --noEmit` across `src/**/*.js`.
- `npm test` — run unit and structural invariant tests (`node --test "tests/*.test.js"`).
- `npm --prefix proxy test` — run Cloudflare Worker proxy unit tests.
- `npm run test:e2e` — run mocked desktop, 375px mobile, accessibility (`axe-core`), and computed-style baseline Playwright tests against `dist/` (requires `npx playwright install chromium` once).
- `npm run test:e2e:live` — run live API and `app.meteora.ag` canary checks.
- `npm run package` — build deterministic `MetAgent-v<version>.zip` + `.sha256` from a clean git tree.

Load `dist/` via `chrome://extensions` (Developer mode → **Load unpacked**) or `about:debugging#/runtime/this-firefox` (**Load Temporary Add-on** → `dist/manifest.json`).

## Coding & Contribution Rules

- **Safe DOM & Messaging:** Build HTML only via `html`\`\` + `setHtml` or `h` (`src/config.js`). Route extension messages/storage keys through `src/shared/protocol.js` (`ask`, `tell`, `extApi`, `createStore`, `extStorage`). Never place raw `innerHTML` writes, `chrome.*` calls, or background API fetches in content scripts.
- **Quick Fill:** Keep all `meteora.ag` clicks gated through `dom.safeClick` and `dom.startPosition`. Verify `selectors.js`/`fill.js` changes on live `app.meteora.ag`.
- **Visual Parity & Privacy:** Keep UI classes prefixed with `metagent-`, avoid unnecessary `!important` rules, and preserve `tests/e2e/preset-styles.baseline.json`. Strip image EXIF/XMP metadata, never commit `dist/` or `*.zip`, and never use personal real names in code, metadata, or docs (attribute to `MetAgent Contributors` / `Arceonweb3`).

## Release Checklist

1. Run `npm run typecheck && npm test && npm --prefix proxy test && npm run build && npm run test:e2e`.
2. Bump `version` / `version_name` in `src/manifest.json`, update `README.md` / `RELEASE_NOTES.md`, commit cleanly, then run `npm run package`.
