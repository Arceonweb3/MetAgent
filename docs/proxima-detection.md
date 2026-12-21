# Proxima launch detection: findings and implementation plan

Status: implemented, not yet deployed (proxy route, background check and flag; see section 8). Last checked: 2026-12-21.

Goal: show a warning in the token risk check when a pump.fun token was probably launched with the Proxima bundler (proxima.tools).

## 1. What Proxima is

Proxima is a paid token launch and bundling tool. It supports pump.fun, Bonk.fun, Meteora DBC, Meteora DLMM, Raydium LaunchLab and about 25 other launchpads. Its main mode, "Block-0", creates the token and buys it from many wallets in the same block. Those wallets are funded from exchanges (Binance, MEXC and others) so they look unrelated.

Proxima publishes no fee wallet, program ID, tip account or memo, so there is no official on-chain signature. The marker below was found by comparing on-chain data.

## 2. Ground truth

The labels come from the Rick Telegram bot, which marks some tokens as "Proxima". We do not know how Rick decides.

- Marked as Proxima: 16 tokens (13 pump.fun, 2 Meteora DBC, 1 Raydium LaunchLab)
- Not marked: 8 tokens (7 pump.fun, 1 Raydium LaunchLab)

## 3. Findings

### 3.1 The pump.fun marker: one lookup table

Every create transaction of a Proxima-marked pump.fun token loads the same address lookup table:

| Field | Value |
|---|---|
| Lookup table | `Hyif6eWb8x88RVrvjPfabsgRYnwkVnyByEXTVTXbUcyP` |
| Table authority | `92gWFZMpGhWzVq5tjBnJxF9VnFwE3ydB2idJp9z2D9Nr` |
| Table contents | 184 addresses, including pump.fun, PumpSwap and Raydium LaunchLab programs |

Results:

| Group | Uses the table in its create transaction |
|---|---|
| Marked as Proxima (pump.fun) | **13 / 13** |
| Not marked (pump.fun) | **1 / 7** (`6MZh4Wfz7UmCKdvKJ2XFXgkyn4JdKxiLoHwsTkrtpump`) |
| Random sample of 120 recent pump.fun creates | 21 / 120 (17.5%) |

The one unmarked match had no bundled buys right after its create. It may be a non-bundled Proxima launch that Rick does not flag, or another tool.

### 3.2 Markers that do not work

| Marker | Marked | Not marked | Verdict |
|---|---|---|---|
| Many buys in the creation block ("Block-0") | 16 / 16 | 4 / 8 | Useless. Snipers fill the creation block of normal launches too (13 to 22 buys seen). |
| 0.003 SOL Jito tip plus 0.003 SOL Astralane tip in the bundle | 3 / 16 | 0 / 8 | Too rare. |
| Same compute settings on the create | varies | varies | Not consistent. |

### 3.3 Meteora DBC and Raydium LaunchLab (not usable yet)

All 3 marked tokens share a template:
- The create sets a compute unit price of 500 micro-lamports.
- 2 to 4 follow-up transactions each buy from 2 wallets, at the same price.
- Both DBC creates paid exactly 10,603 lamports in fees.

With only 3 samples and no unmarked DBC tokens to compare, this is not reliable. It is out of scope for the first version.

### 3.4 Ways to find the create transaction that failed

| Approach | Result |
|---|---|
| History of the creator's token account for the mint | No signatures at all for Proxima launches |
| Creator wallet history (from the `creator` field of the bonding-curve account, offset 49) | The create sits anywhere from #2 to #978 in that history. Finding it takes up to hundreds of `getTransaction` calls. |
| `solana-rpc.publicnode.com` (the extension's primary RPC) | Keeps only recent history. Returned 0 signatures for launches a few days old. |
| Walking the mint's or bonding curve's history backwards on `api.mainnet-beta` | 10 to 250 `getSignaturesForAddress` calls of 1,000 each per token. Far too many for the extension or a Worker. |

Conclusion: finding the create transaction needs an RPC that lists an address's transactions oldest first. Helius `getTransactionsForAddress` with `sortOrder: "asc"` does that in one call. A mint's first transaction is always its create.

### 3.5 Technical note

Some of these transactions use transaction version 1. `getTransaction` and `getBlock` fail with error -32015 unless they pass `maxSupportedTransactionVersion: 1`. `src/bg/strategy.js` already does this; any new code must too.

## 4. Planned architecture

### 4.1 Flow

```
Widget (content script)
  │  MSG.FETCH_POOLS                          (unchanged)
  ▼
Background: finishScan (src/bg/pools.js)
  ├─ fetchMintSecurity / fetchTokenInfo / fetchTokenMarket   (existing)
  └─ fetchLaunchOrigin(mint)                  NEW, in parallel, 2.5 s timeout
        │  GET {PROXY_URL}/v1/token/:mint/launch
        │  (existing proxy client, X-MetAgent-Install header)
        ▼
metagent-proxy (Cloudflare Worker, proxy/)
  1. Validate :mint (base58, 32 bytes)
  2. KV get "launch:<mint>"  → hit: return it
  3. Helius getTransactionsForAddress(mint, sortOrder "asc", limit 1)
  4. Confirm it is a pump.fun create for this mint
  5. Read message.addressTableLookups[].accountKey
  6. Compare against FINGERPRINTS → matches[]
  7. KV put, return JSON
        ▼
Background: rugTelemetry.launch = response
  → evaluateTokenRugRisk (src/shared/rugcheck.js) adds the flag
        ▼
Widget: "Warn (n)" pill, a note in the risk drawer, and the line in Telegram/Discord alerts
```

### 4.2 Request counts

Extension, per token:

| Situation | Requests to the proxy | Solana RPC requests |
|---|---|---|
| First scan of a token in this browser session | 1 | 0 |
| Later scans of the same token (background cache) | 0 | 0 |
| Proxy error or timeout | 1, retried after 60 s at the earliest | 0 |

Proxy, per request:

| Situation | KV reads | Helius calls | KV writes | Total Worker subrequests |
|---|---|---|---|---|
| KV hit (any user already checked this token) | 1 | 0 | 0 | 1 |
| KV miss | 1 | 1 | 1 | 3 |
| Helius error | 1 | 1 | 0 (failures are never cached) | 2 |

The Helius call in step 3:

```json
{
  "method": "getTransactionsForAddress",
  "params": ["<mint>", {
    "sortOrder": "asc",
    "limit": 1,
    "transactionDetails": "full",
    "encoding": "json",
    "maxSupportedTransactionVersion": 1
  }]
}
```

Verified on 2026-12-21 with the project's Helius key: the method works on our plan, `transactionDetails: "full"` includes `addressTableLookups`, and for `63Y1khPxWFSZFUsDsTAMhgB896hFZqmGuf1seR5zpump` it returned the create transaction (`5oH1mBWu...`, slot 481454184). So it is one Helius call per token.

Helius cost, still to be checked against the current pricing page:
- The English docs say about 10 credits per call.
- The Chinese docs say the method needs the Developer plan (paid) and costs 100 credits per request.

Each token costs Helius credits only once across all users; after that, KV serves it.

### 4.3 Proxy: verifying the create (step 4)

A transaction counts as a pump.fun create only if all three hold:
1. `meta.err` is null.
2. A log line equals `Program log: Instruction: Create` or `Program log: Instruction: CreateV2`.
3. The account keys include both the pump.fun program `6EF8rrecthR5Dkzon8Nwu78hRvfCKubJ14M5uBEwF6P` and `<mint>`.

Otherwise `launchpad` is `"other"` and `matches` is empty.

### 4.4 Proxy: fingerprint list

It lives in the Worker, so it can change without an extension release:

```js
const FINGERPRINTS = [
  {
    id: "proxima",
    launchpad: "pump",
    lookupTables: ["Hyif6eWb8x88RVrvjPfabsgRYnwkVnyByEXTVTXbUcyP"],
  },
];
```

### 4.5 Proxy: response and caching

```json
{
  "mint": "<mint>",
  "launchpad": "pump",
  "createdAt": 1766275200,
  "createSignature": "<sig>",
  "creator": "<fee payer of the create>",
  "lookupTables": ["Hyif6eWb8x88RVrvjPfabsgRYnwkVnyByEXTVTXbUcyP"],
  "matches": ["proxima"],
  "fingerprintVersion": 1
}
```

| Result | KV time-to-live |
|---|---|
| Create found (match or not) | No expiry: a launch never changes. Recheck when `fingerprintVersion` changes. |
| `launchpad: "other"` | 30 days |
| Helius error or timeout | Not cached (HTTP 502) |

The route sits behind the existing origin allowlist, install-ID check and `RL_IP` / `RL_INSTALL` rate limits (`proxy/src/index.js`).

Secret: `HELIUS_API_KEY`, set with `wrangler secret put HELIUS_API_KEY`. It is never committed and never sent to the extension.

### 4.6 Extension: background

- New `src/bg/launch.js` with `fetchLaunchOrigin(mint)`.
  - Uses the existing proxy client in `src/bg/coingecko.js` (`getOnce`).
  - Checks `isPublicKey(mint)` first.
  - Caches with `createCache` (`src/bg/cache.js`): found results until the session ends, errors for 60 s.
  - Mirrors to the `storage.session` warm cache like `mintSecurity`.
- `src/bg/pools.js` `finishScan`: start `fetchLaunchOrigin` in parallel with `fetchMintSecurity`, with a 2.5 s timeout. A timeout means no flag on this scan; the response is still cached for the next scan.
- `src/bg/pools/enrich.js` `finalizePayload`: add `launch` to `rugTelemetry`.

### 4.7 Extension: the flag

In `evaluateTokenRugRisk` (`src/shared/rugcheck.js`):

| Field | Value |
|---|---|
| code | `proxima_launch` |
| Severity | caution (`cautionFlags`); final choice in section 6 |
| short | `Possible Proxima launch` |
| detail | `Created with a lookup table used by the Proxima bundler. Supply is often spread over many wallets at launch.` |
| metrics | `launchpad`, `launchMatches` |

Condition: `telemetry.launch?.matches?.includes("proxima")`.

Behaviour:
- The pool gate (`isRugGateBlocking`, `src/state.js`) only blocks on `danger`, so this flag warns but never blocks.
- No result, an error, or a token not launched on pump.fun adds no flag and no "unchecked" note.
- The existing renderers (`renderRugPillHtml`, `renderRugDrawerHtml` in `src/cards/token-bar.js`) and the alert line (`src/bg/alerts.js`) show the flag with no changes, and escape its text as before.

### 4.8 Tests

- `tests/rugcheck` (unit): flag on a match; no flag without one, on error, or for a token from another launchpad; status becomes `caution`, not `danger`.
- `proxy/test/proxy.test.js`: the route with a mocked Helius response built from a real sample. Cover a match (`63Y1khPxWFSZFUsDsTAMhgB896hFZqmGuf1seR5zpump`), no match (`BHsNmwy5nMFHoJ9jn4GkTDHNYDgdW5Qpacjmd4pTpump`), a non-pump launch, a Helius error (not cached) and an invalid mint (400).
- Live check: run the route against all 24 tokens in section 7 and compare with the table.
- Update `CODEMAP.md` for the new file, route and flag.

## 5. Risks

- **The fingerprint can change.** If Proxima switches lookup tables, detection silently stops. Mitigations: the fingerprint list lives in the proxy, and new tables created by the authority wallet `92gWFZ...` can be watched for.
- **False positives.** 1 of 7 unmarked pump.fun tokens matched, and 17.5% of all pump.fun launches use the table. The flag says "possible" and is a caution, not a danger.
- **Small sample.** 20 pump.fun tokens. The false-positive rate is a rough estimate.
- **Dependencies.** Helius (cost, plan, uptime) and the proxy. If either fails, the check is skipped and no flag is shown.
- **pump.fun only.** DBC and LaunchLab are not covered yet.

## 6. Open decisions

1. ~~Helius account and proxy secret~~: done. `HELIUS_API_KEY` is set on `metagent-proxy`, and the method is verified (section 4.2).
2. Severity: implemented as caution (counts in "Warn (n)"). Switching to info means moving the `pushFlag` in `src/shared/rugcheck.js` from `cautionFlags` to `infoFlags`.
3. DBC and LaunchLab: collect more marked and unmarked samples first?

## 7. Sample data

Creation slot and lookup-table result per token. Sources: Rick bot labels, plus public mainnet RPC (`getBlock`, `getTransaction`, `getSignaturesForAddress`).

| Label | Mint | Launchpad | Creation slot | Uses `Hyif6...` |
|---|---|---|---|---|
| Proxima | `EjHFefFvbHHt8Fzq4DnTtMLQeXCWCkybkVS5m6DWUKYa` | LaunchLab | 481334954 | no (not pump) |
| Proxima | `F4gebe8e9JAwkMNS9PKkVg5htRfrTvC7JHDuCgh6FDp7` | Meteora DBC | 481926028 | no (not pump) |
| Proxima | `EaxLHhkw5wvt3Uum1BbUYicGQtdbJH6RkmF9GkA4mA6Z` | Meteora DBC | 482710931 | no (not pump) |
| Proxima | `HrZxXVY6hepY5JbFDauUJHQkQ2Dy2d8mZjVAP8Txpump` | pump.fun | 483205574 | yes |
| Proxima | `8xonavGw7EMbG1EySj3VQcxNQ86SZCTCWX3DGVe7pump` | pump.fun | 483308505 | yes |
| Proxima | `J7GaFabEEZ5y6Dn4V629fvrnzcMuAdqCsHnb8XuCpump` | pump.fun | 483046033 | yes |
| Proxima | `49pemrXqNejW2M26UvCHaCyidukMfWaen4M9WAaqpump` | pump.fun | 482803304 | yes |
| Proxima | `63Y1khPxWFSZFUsDsTAMhgB896hFZqmGuf1seR5zpump` | pump.fun | 481454184 | yes |
| Proxima | `DgvJP8fBjJnH6rqEK9peQmRyDzpDL7C7VNdoVF3bpump` | pump.fun | 481597200 | yes |
| Proxima | `4amEghrEvNQdsaSzbRNLTDig2BuDjcGRsak5WgA9pump` | pump.fun | 481764996 | yes |
| Proxima | `AEsHsQEssWWjgCzdHXqGfbDcDtF56N8LzbvCKMdfpump` | pump.fun | 481885427 | yes |
| Proxima | `CRNpZsMKmf4YkgZKp2Q2XNKBt6ba6XukFRpeDKNpump` | pump.fun | 481919049 | yes |
| Proxima | `5sSpGNa534QNC7h6Tteko5uHw5EsbFmgbAamKva1pump` | pump.fun | 482288647 | yes |
| Proxima | `6FvyJT9rEy5XMQicRp8vDE7Az8r7uyq6E8qxyhVnpump` | pump.fun | 482505848 | yes |
| Proxima | `GfkjwjN1prZJ8t5GscfbtHt1w6xYxLxysdiRsmEBpump` | pump.fun | 482461337 | yes |
| Proxima | `E5zTAfCtH1LADYc8DRPADcdtEByZhka9nHCVCjXjpump` | pump.fun | 482317430 | yes |
| not marked | `CC4myThm3aWTSmbn2vuEpTSgUbBF9FJAPPfjPaRe6Dib` | pump.fun | 483961229 | no |
| not marked | `ERNjroUijM8GBfJThTzxX9Fqhe9j62EuHJXhZRiGpz3i` | pump.fun | 479124726 | no |
| not marked | `J3pn2shiyV5hAgHqTTdLGR93LwgAhg9o1VWT54PKUETH` | LaunchLab | 483938472 | no (not pump) |
| not marked | `3Hiu7EYU9wHhiH9L2FZW2qTE1KQC4RYZAqYqo3YGETCH` | pump.fun | 483629880 | no |
| not marked | `H3GCCB2XyjsHAYELxtoYuJEqxXqDQvXUEDtwdFT3pump` | pump.fun | 483124063 | no |
| not marked | `EfTC9DKzzRPbx3xjzzdTugB6zPJfSJKACL7cJsG5pump` | pump.fun | 482917263 | no |
| not marked | `BHsNmwy5nMFHoJ9jn4GkTDHNYDgdW5Qpacjmd4pTpump` | pump.fun | 483937391 | no |
| not marked | `6MZh4Wfz7UmCKdvKJ2XFXgkyn4JdKxiLoHwsTkrtpump` | pump.fun | 483930848 | **yes** (false positive) |

## 8. Implementation

| Part | Where |
|---|---|
| Proxy route `GET /v1/token/:mint/launch` | `proxy/src/routes.js` (`token_launch`), `proxy/src/index.js` (Helius branch, same origin, install-ID and rate-limit checks as the other routes) |
| Helius call, create check, fingerprints, KV caching | `proxy/src/launch.js` (`lookupLaunch`, `classifyLaunch`, `FINGERPRINTS`, `FINGERPRINT_VERSION`) |
| KV binding | `proxy/wrangler.toml` (`LAUNCH_CACHE`) |
| Proxy client and answer parsing | `src/bg/coingecko.js` (`tokenLaunch`, `parseLaunch`; 2.5 s timeout, never trips the CoinGecko breaker) |
| Background cache | `src/bg/pools/cache.js` (`launchOrigins`, mirrored to `storage.session`: pump 24 h, other 1 h, failure 60 s) |
| Scan wiring | `src/bg/pools.js` (`launchCheck` in widget scans and watchlist scans), `src/bg/pools/enrich.js` (`fetchLaunchOrigin`, `rugTelemetry.launch`) |
| Flag | `src/shared/rugcheck.js` (`proxima_launch`, metrics `launchpad`, `launchMatches`) |
| Tests | `proxy/test/proxy.test.js` (4 launch tests), `tests/rugcheck.test.js`, `tests/background.test.js` |

Deploy: `npx wrangler deploy` from `proxy/` (needs the `HELIUS_API_KEY` secret and the KV namespace). Until the Worker is deployed, the route answers 404, which the extension treats as "unknown": no flag.
