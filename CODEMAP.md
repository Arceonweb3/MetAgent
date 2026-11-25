# MetAgent code map

Build & modules: `src/` uses standard ES modules. `scripts/build.js` bundles the **4 entrypoints** (`src/background.js`, `src/content.js`, `src/content-quickfill.js`, `src/content-quickfill-delta.js`) with `esbuild` into unminified IIFE files in `dist/`, validates manifest assets and `host_permissions`, and copies `src/manifest.json` (as `dist/manifest.json`), `styles/`, `icons/`, and docs. `tests/structure.test.js` verifies all four bundles load cleanly and enforces architectural invariants.

Data flow: URL change (`src/content.js`) → `detectPageTarget` (`src/url.js`, respecting `metagent_enabled_chains`) → wallet page (`walletScan`) or token page (`FETCH_POOLS` with `chain` → `servePools` in `src/bg/pools.js` → `bg/pools/meteora.js` or `bg/pools/delta.js`) → `normalizePair` (`src/scan/payload.js`) → `applyPoolsResult` → `state.cachedAllPools` → `getFilteredAndSortedPools` (per-chain `metagent_filters`) → `renderPoolsView`.

## Feature → file → function

| Feature | File | Functions / selectors |
| :--- | :--- | :--- |
| Message names, storage keys, payload constants, messaging | `src/shared/protocol.js` | `MSG`, `KEYS`, `URL_PARAMS`, `extApi`, `ask` / `tell`, `isSameAddress`, `isSameTokenEntry`, `readTelegramSettings`, `readDiscordSettings`, `isTelegramBotToken` / `isTelegramChatId`, `isDiscordBotToken` / `isDiscordSnowflake`, `isContextAlive`, `toFiniteNumber`, `sleep`, `LP_BINS_MAX_WIDTH`, `LP_BINS_MAX_ID` |
| Unified chain & venue registry (6 chains) | `src/shared/chains.js` | `CHAINS` (`solana`, `robinhood`, `base`, `bsc`, `arc`, `elysium`; each EVM entry's `logsConfig` carries that chain's measured `eth_getLogs` limits: `maxRange`, `chunks`, `concurrency`, `delayMs`, `blockTimeSec`, optional log-only `rpcs`), `SUPPORTED_CHAIN_SLUGS`, `EVM_CHAIN_SLUGS`, `EVM_HOST_PERMISSIONS`, `DEFAULT_ENABLED_CHAINS`, `sanitizeEnabledChains`, `isChainEnabled`, `getChain`, `normalizeChainSlug`, `isEvmChain`, `isSolanaChain`, `isInstitutionalToken` (keyed by `(chain, address)`), `isTrustedQuoteAddress`, `isNativeQuoteAddress`, `isStableUsdAddress`, `meteoraPoolUrl`, `meteoraCreatePoolUrl`, `deltaPoolUrl`, `deltaCreatePoolUrl`, `poolUrlFor`, `createPoolUrlFor`, `explorerTokenUrl`, `explorerAddressUrl` |
| EVM ABI, Keccak-256, Multicall3, Uniswap V3/V4 math | `src/shared/evm.js` | `ZERO_ADDRESS`, `isEvmAddress`, `isV4PoolId`, `isPoolIdentifier`, `SELECTORS`, `PROXY_SLOTS`, `TOPICS` (incl. `V4_INITIALIZE`), `keccak256Bytes`, `computeV4PoolId`, `resolveV4TickSpacing`, `decodeV4InitializeLog`, `v4HookPermissions`, `hookTakesFees`, `encodeAggregate3`, `decodeAggregate3`, `decodeV3Position`, `decodeV4PoolAndPositionInfo`, `amountsForLiquidity`, `computeV3FeeGrowthInside`, `unclaimedFeesFromGrowth`, `analyzeEvmBytecode`, `mergeBytecodeAudit` |
| Gated public-EVM `eth_getLogs` | `src/bg/evm/logs.js` | `fetchLogsWindowed`, `fetchLogsRange` (adaptive halving + 429 back-off), `logHead`, `blockTimestamps`, `historyChunkCount`; one burst gate per chain |
| Uniswap V4 PoolKey resolution | `src/bg/evm/poolkeys.js` | `v4PoolKeys` (exact `fee`/`tickSpacing`/`hooks` from the PoolManager `Initialize` log), `v4PoolsForToken` (a token's V4 pools by indexed currency — the only way hooked pools are discoverable), `cachedV4PoolKey`, `hooksForChain` (registry + hooks learned this session) |
| Solana keys, token accounts | `src/shared/solana.js` | `PROGRAMS`, `isPublicKey`, `deriveTokenAccounts`, `percentOfRaw`, `base58Encode` / `base58Decode`, `findProgramAddress` |
| Pool helpers (venue-aware, content + background) | `src/shared/pools.js` | `MINTS`, `TRUSTED_QUOTE_MINTS`, `baseTokenOf`, `classifyPoolType` (excludes DAMM v1 & Uni V2), `isShownPool`, `isDammV1`, `isTrustedQuotePool`, `poolDisplayName`, `tokenUsdPrice`, `getMissingPoolTypes`, `normalizeAlertTarget`, `isAddressLike`, `lpRangeFromEntry`, `lpEntryBinFromDeposits`, `lpBinOfPrice` |
| Multi-chain Anti-Rug evaluator | `src/shared/rugcheck.js`, `src/shared/rugcheck/{thresholds,solana,goplus}.js` | `evaluateTokenRugRisk` (dispatches Solana vs EVM), `parseMintAccountRpc`, `needsTransferFeeEpoch`, `parseGoPlusSecurity`, `buildOnChainFallbackSecurity`, `NO_SECURITY_DATA` |
| Shared WalletView model & EVM client filters | `src/shared/wallet-model.js` | `CHAIN_LOG_WINDOW_LABELS` (derived from each chain's `logsConfig`, never hard-coded), `solanaCoverageNote`, `evmCoverageNote(target, chainsScanned, windows)` (states the span actually scanned; `"all-time"` only when a scan reached the chain's first Delta block with no refused chunk), `normalizeSolanaPosition`, `normalizeEvmPosition`, `buildWalletView`, `filterEvmWalletPositions` |
| Stored values | `src/shared/store.js` | `createStore` → `load`, `update`, `set`, `watch`; `extStorage` (`get`/`set`/`remove`, promise form) |
| Hotkey helpers | `src/shared/hotkey.js` | `hotkey.matches`, `label`, `fromEvent`, `fromStored`, `findConflicts` |
| Shadow root, own-element lookups | `src/ui/shadow.js` | `shadowHost`, `shadowReady`, `$`, `$$`, `activeElement`, `eventTarget`, `removeStaleHosts`, `UI_STYLES` |
| Safe markup, DOM builder, constants | `src/config.js` | `html`, `rawHtml`, `setHtml`, `escapeHtml`, `h`, `IGNORE_ADDRESSES`, `IGNORE_EVM_ADDRESSES_LOWER`, `PRICE_GAP_WARN_PCT`, `PRICE_GAP_CRITICAL_PCT`, `priceGapLevel` |
| Colour presets (8 incl. Delta) | `src/theme.js`, `icons/logos/<preset>.png` | `themePresets`, `themeVars`, `paintTheme`, `applyTheme`, `saveTheme`, `startTheme`, `stopTheme`, `themeLogo`, `themeLogoGlow` |
| Icons, feedback, centred windows | `src/ui/{icons,helpers,window}.js` | `iconHtml`, `icon`, `flashLabel`, `copyText`, `overlayWindow`, `stopOverlayWindows` |
| State, per-chain filter defaults | `src/state.js` | `state`, `defaultFilterState`, `defaultHotkeys`, `sanitizeFilterState`, `sanitizeFiltersByChain`, `setActiveChainFilter`, `resetFilterState`, `newWalletView`, `rugGateKey`, `isRugGateBlocking`, `poolWaitsForDexListing` |
| Chain allowlist & per-chain filter stores | `src/widget/{chains-store,filters-store}.js` | `loadEnabledChains`, `getEnabledChains`, `setChainEnabled`, `saveEnabledChains`; `loadSavedFilters`, `saveActiveChainFilter`, `saveAllFilters` |
| Formatters | `src/formatters.js` | `formatUSD`, `formatFeeRate(pct, { allowZero })`, `formatPctChange`, `truncateAddr` (Solana 4…4 & EVM 6…4) |
| URL → token / wallet / unsupported target | `src/url.js` | `detectPageTarget` (respects `enabledChains`), `extractWalletFromURL`, `pumpProfileName`, `walletFromPumpProfile`, `extractTokenFromURL`, `extractAddressesFromURL`, `detectAddressKindFromURL`, `detectOtherChain` |
| Scan reply → normalized pool objects | `src/scan/payload.js` | `fetchAllPools`, `fetchPoolsViaBackground`, `normalizePoolsPayload` (carries `otherChains`), `normalizePair` |
| Filter + sort (Meteora + Delta) | `src/filter/{apply,chips,events,markup,sync}.js` | `visiblePools`, `getFilteredAndSortedPools` (binSteps / tickSpacings / onlyWithTvl), `updateFilterModalUI` (switches labels/chips by venue), `createFilterModal` |
| Pool cards, token bar, notify, empty states | `src/cards/{render,pool-card,token-bar,notify}.js` | `renderPoolsView`, `renderNoPools` (both Explore buttons, hiding disabled venues), `poolCardHtml` (DLMM/DAMM v2/Uni V4/Uni V3, `HOOK` badge on hooked V4 pools), `renderTokenBarHtml` (`.metagent-chain-badge` on every chain + Solana/EVM rug drawers), `notifyCardHtml` |
| Shared multi-chain Wallet View UI | `src/cards/wallet.js`, `src/cards/wallet/{format,bins,render}.js` | `renderWalletView`, `paintWalletView`, `paintWalletProgress`, `clearWalletFrameTimers`, `formatMoneyValue`, `walletBinBars`, `walletPageNumbers`, `evmPageNumbers` |
| Unified Wallet View controller | `src/scan/wallet.js` | `walletScan(wallet, { chain, chainKind })`, `leaveWalletMode`, `walletRequestFilter`, `receiveWalletProgress` |
| Settings window & Backup v3 | `src/settings/{window,general,strategies,strategy-fields,damm-pane,hotkeys,backup}.js` | `openSettingsModal`, `Chains` allowlist card, dual Solana + EVM wallet fields, Quick Fill Meteora + Delta sub-headers, parameterized strategy pane factory, `backup.build` / `backup.parse` (v3, imports v2 & QF v1) |
| Alerts window & multi-chain watchlist | `src/notifications/{modal,markup,storage,watchlist}.js` | Telegram + Discord panes, `(chain, address)` watchlist with legacy normalization on read, chain badge & per-venue target cycling (`all→dlmm→damm` / `all→v4→v3`), `stopChannelWatchers` |
| Widget frame, corner, status, hotkeys | `src/widget/{shell,position,status,hotkeys,hotkey-store}.js` | `createWidget`, `saveWidgetCorner`, `stopWidgetCornerWatch`, `setStatus`, `showLoading`, `handleHotkey`, `hotkeyStore` |
| Scan controller, listeners, bootstrap | `src/scan/controller.js`, `src/runtime/listeners.js`, `src/content.js` | `scan` (loads per-chain persisted filter on chain switch), `applyPoolsResult`, `listenToExtension` (returns teardown), `init` + teardown hook |
| Background router, alarm, toolbar click | `src/background.js` | Chain + allowlist validation on every message, `action.onClicked`, `pool_notifier` alarm |
| Background HTTP, Solana RPC, EVM RPC & Multicall3 | `src/bg/http.js` | `fetchJson`, `postJson`, `rpc`, `rpcResult`, `hedgedFirst`, `dropRpcOrigin`, `evmRpc(chain, method, params, { rpcs })`, `evmCall`, `evmMulticall`, `pausedMs`, `TIMEOUTS` |
| Background pool dispatcher & venue pipelines | `src/bg/pools.js`, `src/bg/pools/{meteora,delta}.js`, `src/bg/parse.js` | `servePools` → `meteora.js` (DLMM/DAMM v2 + Solana RPC mint security) or `delta.js` (DexScreener + Multicall3 V3/V4 fees + GoPlus + on-chain pool discovery & fallback security); `buildDeltaData`, `pickBestSupportedChain` |
| Background alerts & Discord DMs | `src/bg/{alerts,discord,tabs}.js` | `onFreshPools` on both venues, `checkWatchlist` (round-robin per chain, skips disabled chains), `[Chain]` prefixed alerts with `Trade on Meteora` / `Open on Delta`, `sendDiscord` |
| Background Quick Fill helpers | `src/bg/quickfill.js` | `walletBalance` (Solana ATA), `quickFillPoolInfo`, `evmWalletBalance` (ETH/ERC-20 via RPC/Multicall3), `evmTokenMeta` |
| Background wallet adapters | `src/bg/wallet.js`, `src/bg/wallet/{solana-lp,evm-positions,request,mappers,streams,summary}.js`, `src/bg/{bins,strategy}.js` | `walletLpHistory` (Solana datapi → `WalletView`), `walletOpenPositions` & `classifyLadderShape` (EVM RPC + Multicall3 → `WalletView`), `lpBins`, `lpStrategies` |
| Shared Quick Fill core | `src/quickfill/{validate,defaults,store,hotkeys,widget}.js` | Strategy-kind union (`dlmm`, `createDlmm`, `createDamm`, `ladder`, `createPool`), dual stores (`qfStore`, `qfDeltaStore`), `checkWallet` / `checkEvmWallet`, shared `Alt+1…5` hotkeys, venue-aware `isForbiddenControl` |
| Meteora & Delta Quick Fill adapters | `src/quickfill/meteora/{selectors,fill,adapter}.js`, `src/quickfill/delta/{selectors,fill,adapter}.js`, `src/content-quickfill.js`, `src/content-quickfill-delta.js` | Thin DOM selectors & fill runners (`dom.safeClick`, `dom.startPosition`), docked pill on `meteora.ag`, floating pill on `deltaliquidity.app` |

## Stylesheets

`styles/base.css` loads first: UI tokens (`--metagent-ui-*` + optional low-saturation background tokens for the Delta preset), root reset, and shared classes. Then per window: `widget.css` + `cards/` (`token-bar`, `pool-card`, `states`, `rug`, `emphasis`, `wallet`), `filter.css`, `settings/` (`shell`, `forms`, `hotkeys`, `narrow`), `notifications/` (`frame`, `channels`, `watchlist`), and `quickfill.css`.

The order in `UI_STYLES` (`src/ui/shadow.js`) is the cascade order. Every listed stylesheet must be in `web_accessible_resources`.

## Gotchas by area

**EVM logs, V4 PoolKeys & hooks**
- Every `eth_getLogs` goes through `src/bg/evm/logs.js`, which owns one burst gate per chain. The windows in `logsConfig` are each RPC's *measured* limit, not a guess: Robinhood takes 10M-block spans but only 1 query in flight, Base caps at 50k, BNB Chain at 10k (a 45k window used to make every BSC log query fail), Arc serves 99k spans only on its blockdaemon endpoint, Elysium has no range limit. A refused chunk backs off, then halves, up to `LOG_SPLIT_DEPTH`.
- A V4 pool's `tickSpacing` and `hooks` exist in no getter — only in the PoolManager's `Initialize` log (`src/bg/evm/poolkeys.js`). Chains whose RPC reaches the first Delta block within `MAX_HISTORY_CHUNKS` queries get an exact per-pool lookup; the rest get a rolling index of recent pools, which also teaches `hooksForChain` the hook addresses that let the local keccak check prove the rest.
- Discovery finds hooked V4 pools through `Initialize`'s indexed currencies (`v4PoolsForToken`), looking back about 8h of blocks per chain; hashing candidate PoolKeys only ever finds hookless ones. A pool whose other side is not a trusted quote is still skipped — it can't be priced and the default filter hides it.
- Only one chain's pools are listed. `otherSupportedChains` (`src/bg/parse.js`) reports the other enabled chains that also have pools, and the token bar marks them (`+RH`) instead of dropping them silently.
- Delta's pool list lives only at `/pools`: a chain-prefixed `/base/pools` 302s there and loses the chain, and `?chain=` is ignored, so `deltaCreatePoolUrl` without a token links straight to `/pools`. The per-token forms do keep their chain prefix.
- A V4 pool can hand its fee to its hook (dynamic `0x800000` fee, or a 0% PoolKey behind a fee-taking hook). Those report `feeUnknowable`, so fee tier and 24h fees show "—": a "0.00% Fees/TVL" on a pool doing real volume is a wrong number, not a cautious one. No fallback (GoPlus `pool_fee`, cached tier) may fill it back in.

**Background & Chain Allowlist**
- `src/background.js` only wires up the router, alarm, toolbar click, and minimal E2E hooks (`globalThis.MetAgent`). Every handler validates chain + address synchronously before doing async work or outbound fetches, then checks `metagent_enabled_chains`.
- Router messages: `FETCH_POOLS`, `PING`, `GET_TAB_ID`, `CHECK_NOW`, `TEST_TELEGRAM`, `TEST_DISCORD`, `WALLET_BALANCE`, `POOL_INFO`, `TOKEN_META`, `FETCH_WALLET_LP`, `FETCH_WALLET_POSITIONS`, `FETCH_LP_STRATEGIES`, `FETCH_LP_BINS`. Pushes to tabs: `WALLET_LP_PROGRESS`, `POOLS_ENRICHED`, `POOL_CREATED`, `TG_SUCCESS`, `TG_ERROR`, `DC_SUCCESS`, `DC_ERROR`.
- `host_permissions` in `src/manifest.json` covers Solana, DexScreener, GoPlus, all 9 public EVM RPC origins, Telegram, and Discord (zero `wss://` entries), and `dropRpcOrigin()` removes `Origin` on MetAgent's own background requests (`tabIds: [-1]`) to `api.mainnet-beta.solana.com` and the EVM RPC domains.
- EVM pool pipeline (`src/bg/pools/delta.js`): NEVER calls Delta `/ix/*` or `/api/*`. Resolves V3/V4 fee tiers & tick spacings via Multicall3, falls back to on-chain V3/V4 pool discovery for pre-DexScreener tokens, and falls back to on-chain bytecode + storage security audit when GoPlus returns code `2022` (e.g. Arc/Elysium) or empty.

**Per-chain Filters & Scan**
- Pool filters persist per chain in `metagent_filters` (`src/widget/filters-store.js`). Switching tokens loads the target chain's saved filter state instead of resetting; "Reset filters" resets only the active chain.
- `updateFilterModalUI()` switches between Meteora (`DLMM` / `DAMM v2`, Bin Step 10–400, Meteora fee ladder) and Delta (`Uni V4` / `Uni V3`, Tick Spacing 1/10/60/200, Uniswap fee ladder).
- No-token state shows "Explore Meteora ↗" and "Explore Delta ↗" side by side, hiding either button if all its chains are disabled.

**Wallet View (Multi-Chain Shared Model)**
- `detectPageTarget` routes both Solana wallet pages (`pump.fun/profile/`, `solscan.io/account/`, `jup.ag/portfolio/`, `gmgn.ai/sol/address/`) and EVM wallet pages (`basescan.org/address/`, `base.blockscout.com/address/`, `bscscan.com/address/`, `robinhoodchain.blockscout.com/address/`, `explorer.arc.io/address/`, `elysium.kinetiq.xyz/address/`, `gmgn.ai/<evm>/address/`, `app.uniswap.org/portfolio/`, `debank.com/profile/`) into `walletScan`.
- Both `src/bg/wallet/solana-lp.js` and `src/bg/wallet/evm-positions.js` emit the canonical `WalletView { chain, address, positions[], totals, coverage }` model.
- A burned V4 position is gone from PosM, so its pair is resolved from the pool id the LadderManager indexed on its `ManagedOpened*V4` event (`topics[2]`) plus that pool's `Initialize` log. Without it every closed ladder on a fully exited wallet was dropped.
- Direct V4 NFTs are found through any PosM `Transfer` **into** the wallet, not only mints from the zero address, so a position that was bought or moved between a user's wallets still shows.
- Rows are dated from the block their open/close event sits in (`blockTimestamps`); `pnl` stays null because state reads cannot reconstruct a cost basis.
- A token DexScreener does not price is valued from the pool's own `sqrtPriceX96` against a priced counter-token, so a position is never left with no value at all.
- One renderer (`src/cards/wallet/`) renders both venues with the same 320×680 fixed frame, Open/Closed tabs, 3-tile summary, Hidden ▾ popover, 30px liquidity chart (DLMM bins on Solana; ladder rungs or range bar on EVM), coverage note in the Closed tab (`"1 year"` on Solana; `"last N blocks"` on EVM), and sticky numbered pager. Missing fields (e.g. PnL on EVM) display `"—"`.
- View preferences (`unit`, `hideDust`/`showEmpty`, `hide`) live strictly in `state.walletView` in memory and are **never persisted**.

**Quick Fill & Backup**
- Two entrypoints (`content-quickfill.js` on `meteora.ag`, `content-quickfill-delta.js` on `deltaliquidity.app`) share one core (`src/quickfill/`) and one strategy hotkey set (`Alt+1`–`Alt+5`, reserving Meteora `Ctrl+E`/`Alt+T` and Delta `Ctrl+K`).
- Settings → Quick Fill groups panes under **Meteora** (DLMM, DAMM v2, Create DLMM, Create DAMM v2) and **Delta** (Ladder, Create Pool).
- Backup v3 (`src/settings/backup.js`) exports/imports both Quick Fill stores, both public wallets, `enabledChains`, per-chain `filters`, hotkeys, Telegram, Discord, colour preset, and widget corner. Imports older MetAgent v2 and Quick Fill v1 backups; rejects non-MetAgent formats.

**Theme & Presets**
- 8 presets (`default`, `amethyst`, `blaze`, `candy`, `jungle`, `crimson`, `midnight`, `delta`) in a 4×2 grid.
- `delta` uses `#18181B` / `#2F7D5C` / `#36B985`, outline + lift emphasis, low-saturation background variables (with exact existing fallbacks in `styles/base.css`), mint `ok` status, and `icons/logos/delta.png`.
- All 8 presets are verified against `tests/e2e/preset-styles.baseline.json`.

## Normalized pool object (`normalizePair`, `src/scan/payload.js`)

```typescript
{
  address: string,               // pair address or 66-char V4 PoolId
  chain: string,                 // "solana" | "robinhood" | "base" | "bsc" | "arc" | "elysium"
  venue: "meteora" | "delta",
  name: string,                  // "X / Y"
  type: "DLMM" | "DAMM v2" | "Uniswap V4" | "Uniswap V3",
  price: number | null,          // USD
  priceGapPct: number | null,    // vs liquidity-weighted median benchmark
  priceWarning: "none" | "mild" | "severe",
  binStep: number | null,        // Meteora DLMM only
  tickSpacing: number | null,    // Uniswap V3/V4 only (V4: proven from the Initialize log)
  hooks: string | null,          // Uniswap V4 hook address, null when hookless
  dynamicFee: boolean,           // V4 PoolKey fee is the 0x800000 dynamic flag
  feeUnknowable: boolean,        // the hook sets or keeps the fee: feeTierPct / fee24h stay null
  priceChange24h: number | null,
  volume24h: number,
  tvl: number,
  fee24h: number | null,         // USD; estimated only from a known fee tier
  fee24hPct: number | null,      // 24h fees / TVL
  feeTierPct: number | null,     // base fee / fee tier %
  apr: number | null,
  poolUrl: string,               // Meteora DLMM (with referral), DAMM v2, or Delta (zero referral)
  meteoraUrl: string,            // alias kept for Solana compatibility
  baseToken: object,
  isTrustedQuote: boolean,
  onChainLiquidity: boolean,     // EVM pre-DexScreener on-chain liquidity flag
  awaitingDexListing: boolean,
  _tokenAddress: string,
}
```

## Shared WalletView model (`src/shared/wallet-model.js`)

```typescript
WalletView = {
  chain: string,                 // "solana" | "all" | "robinhood" | "base" | "bsc" | "arc" | "elysium"
  address: string,
  positions: WalletPosition[],   // { status, pool, poolUrl, venue, chain, type, tokens, value, pnl?, range (bins | rungs), openedAt?, closedAt?, holdSec?, eventKind?, txHash? }
  totals: object | null,
  coverage: { kind: "time" | "blocks", label: string, text: string, blocks?: number | null } | null,
}
```
