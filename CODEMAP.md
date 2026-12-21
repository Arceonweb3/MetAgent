# MetAgent Code Map

`scripts/build.js` bundles four ES-module entrypoints (`src/background.js`, `src/content.js`, `src/content-quickfill.js`, `src/popup/popup.js`) into unminified IIFEs in `dist/` and copies `src/manifest.json`, `src/popup/popup.html`, `styles/`, `assets/icons/`, `assets/fonts/`, and docs.

## Architecture Overview

| Layer | Files | Key Exports / Responsibilities |
| :--- | :--- | :--- |
| Protocol & storage | `src/shared/protocol.js`, `src/shared/store.js`, `src/config.js` | `MSG`, `KEYS`, `extApi`, `ask`/`tell`, `createStore`, `html`, `rawHtml`, `setHtml`, `h` |
| Solana, pools & rug checks | `src/shared/{solana,pools,rugcheck,logos,hotkey}.js` | `isPublicKey`, `deriveTokenAccounts`, `classifyPoolType`, `evaluateTokenRugRisk`, `lpRangeFromEntry`, `matches` |
| UI & shadow root | `src/ui/{shadow,window,icons,helpers,style-list,style-bundles}.js` | `shadowHost` (`adoptedStyleSheets` + `<link>` fallback), `$`/`$$`, `overlayWindow`, `iconHtml`/`icon`, `copyText` |
| Widget & runtime | `src/widget/{shell,controls,hotkeys}.js`, `src/runtime/listeners.js`, `src/content.js` | Floating scanner/wallet shell, corner store, hotkeys, status/blink, SPA URL poll, lifecycle teardown |
| Scanner & filter | `src/state.js`, `src/formatters.js`, `src/url.js`, `src/scan/{payload,controller,wallet}.js`, `src/filter/{apply,markup,events,sync}.js` | State stores, URL mint/wallet extraction, scan orchestration, filter modal & accordion controls |
| Cards & wallet view | `src/cards/{render,pool-card,token-bar,notify,wallet}.js`, `src/cards/wallet/{format,bins,render}.js` | Keyed `patchBlocks`, pool cards, rug banner/gate, notify flow, paginated LP history + bin charts |
| Quick Fill | `src/content-quickfill.js`, `src/quickfill/{defaults,validate,selectors,fill,widget,hotkeys}.js` | Route detection on `meteora.ag`, strategy validation, safe DOM lookup/click gating (`safeClick`/`startPosition`), pill dock |
| Toolbar popup | `src/popup/{popup,menus,account-view,stats-view,discovery-view,portfolio-view,portfolio-store,portfolio-bins,wallet-drawer}.js`, `src/popup/portfolio/{loader,cards,charts}.js` | Portfolio + canvas bin charts, wallet drawer, Discovery feed, Settings/Alerts navigation, Account + stats + encrypted sync |
| Settings & Alerts UI | `src/settings/{window,general,damm-pane,strategies,strategy-fields,hotkeys}.js`, `src/notifications/{markup,modal,storage,watchlist}.js` | Persistent Settings frame & Quick Fill panes, Telegram/Discord credential forms (local storage only), Watchlist management |
| Background worker | `src/background.js`, `src/bg/{http,cache,parse,pools,alerts,newpools,discord,coingecko,discovery,logos,account,vault,settings-sync,stats,misc,bins,strategy,wallet}.js`, `src/bg/pools/{cache,enrich}.js`, `src/bg/wallet/{request,mappers,streams,summary}.js` | Message router, rate-limit-aware HTTP/RPC, LRU caches, DexScreener, Meteora, CoinGecko, and Jupiter clients, Telegram and Discord alerts, anonymous account, PBKDF2/AES-GCM vault, and HKDF/AES-GCM sync, LP history/bins/strategy decoder |
| Proxy & scripts | `proxy/src/{index,routes,launch}.js`, `scripts/{build,package}.js` | Cloudflare Worker CoinGecko/Jupiter allowlist proxy, `/v1/token/:mint/launch` (Helius first transaction → launch-tool fingerprints, KV `LAUNCH_CACHE`); esbuild bundler & deterministic ZIP packager |

## Key Invariants

- **Security & XSS:** Every HTML write uses `setHtml` with `html`\`\` or `rawHtml()`; user-visible strings from tokens/APIs are escaped automatically (`h` uses `textContent`). Telegram messages use `escapeTgHtml`; Discord messages use `escapeDiscordMarkdown` with `allowed_mentions: { parse: [] }`. Privileged account messages (`ACCOUNT_*`, `SETTINGS_SYNC_*`) require `fromExtensionPage(sender)`. Bot tokens remain local (`storage.local` only).
- **Quick Fill Safety:** All clicks on `meteora.ag` go through `dom.safeClick` (`isForbiddenControl`) or `dom.startPosition` (`isStartControl`). `src/quickfill/selectors.js` holds the only `.click()` calls in `src/quickfill/`.
- **Launch-origin check (Proxima):** `fetchLaunchOrigin` (`src/bg/pools/enrich.js`, cache `launchOrigins`) → `tokenLaunch` (`src/bg/coingecko.js`, one proxy GET, `parseLaunch` keeps `launchpad`/`matches`/`createdAt`) → `rugTelemetry.launch` → caution flag `proxima_launch` in `evaluateTokenRugRisk`. Fingerprints live only in `proxy/src/launch.js` (`FINGERPRINTS`; bump `FINGERPRINT_VERSION` when they change). Research and call counts: `docs/proxima-detection.md`.
- **Quick Fill text matching:** match Meteora controls with `textOf`/`rawTextOf`, never raw `textContent`. Both drop `<style>`/`<script>`/SVG `<title>` text, which Meteora puts inside buttons (the Spot/Curve/Bid Ask animated icons broke exact matches in Dec 2026).
- **Bundle & CSS Isolation:** `src/ui/helpers.js` and `src/widget/controls.js` stay isolated from heavy scanner modules (`popup.js` <= 305 KB, `content-quickfill.js` <= 139 KB). `styles/base.css` loads first, and computed styles of the main widget must match `tests/e2e/preset-styles.baseline.json`.
