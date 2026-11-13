// @ts-check
/* Shared Playwright fixtures for the MetAgent E2E tests.
   - Loads the unpacked extension (repo root) into a fresh Chromium profile per test.
   - Host pages (dexscreener.com, meteora.ag, ...) are stubbed, so the content scripts inject
     without bot walls or the real sites' JS.
   - Mocked mode answers DexScreener, the Meteora Data API, the Solana RPC and Telegram from a
     scenario object (see `scenario()` below). Live mode only stubs the host pages and Telegram. */

const path = require("node:path");
const crypto = require("node:crypto");
const { test: base, chromium, expect } = require("@playwright/test");

// The unpacked extension: the repo root, or a release package unzipped elsewhere (METAGENT_EXTENSION_PATH)
const EXTENSION_PATH = process.env.METAGENT_EXTENSION_PATH ? path.resolve(process.env.METAGENT_EXTENSION_PATH) : path.resolve(__dirname, "../..");
const WSOL = "So11111111111111111111111111111111111111112";
const USDC = "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v";
const SPL_TOKEN = "TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA";

// ── Addresses ──
const ALPHABET = "123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz";
function base58(bytes) {
  let n = BigInt("0x" + Buffer.from(bytes).toString("hex"));
  let out = "";
  while (n > 0n) { out = ALPHABET[Number(n % 58n)] + out; n /= 58n; }
  for (const b of bytes) { if (b === 0) out = "1" + out; else break; }
  return out;
}
// A valid 32-byte address, the same for the same seed (stable fixtures)
function address(seed) {
  const bytes = crypto.createHash("sha256").update(String(seed)).digest();
  bytes[0] = bytes[0] || 1;
  return base58(bytes);
}

// ── Scenario: what the mocked APIs know about tokens ──
/**
 * pools: [{ type: "DLMM"|"DAMM v2", quote: "SOL"|"USDC"|mint, tvl, volume, fee24h, baseFee, binStep,
 *           onDex (listed on DexScreener, default true), symbolX/Y overrides }]
 */
function token({ seed, symbol = "TEST", name = "Test Token", pools = [], freezeAuthority = null,
  holders = 5000, marketCap = 2_000_000, createdHoursAgo = 72, price = 0.01 }) {
  const mint = address(`mint:${seed}`);
  const built = pools.map((p, i) => {
    const quoteMint = p.quote === "USDC" ? USDC : p.quote && p.quote !== "SOL" ? p.quote : WSOL;
    const quoteSymbol = p.quote === "USDC" ? "USDC" : p.quote && p.quote !== "SOL" ? (p.quoteSymbol || "ODD") : "SOL";
    const quoteUsd = quoteMint === USDC ? 1 : quoteMint === WSOL ? 150 : (p.quoteUsd ?? 2);
    return {
      ...p,
      address: address(`pool:${seed}:${i}`),
      quoteMint, quoteSymbol, quoteUsd,
      onDex: p.onDex !== false,
      tvl: p.tvl ?? 50_000 / (i + 1),
      volume: p.volume ?? 200_000 / (i + 1),
      fee24h: p.fee24h === undefined ? 500 / (i + 1) : p.fee24h,
      baseFee: p.baseFee === undefined ? 0.25 : p.baseFee,
      binStep: p.type === "DLMM" ? ("binStep" in p ? p.binStep : 80) : null,
      price: p.price ?? price,
    };
  });
  return { seed, mint, symbol, name, pools: built, freezeAuthority, holders, marketCap, createdHoursAgo, price };
}

function datapiPool(t, p) {
  const tokenSide = { address: t.mint, symbol: t.symbol, name: t.name, decimals: 6, price: p.price,
    holders: t.holders, market_cap: t.marketCap, freeze_authority_disabled: !t.freezeAuthority, is_verified: true };
  const quoteSide = { address: p.quoteMint, symbol: p.quoteSymbol, name: p.quoteSymbol, decimals: p.quoteMint === USDC ? 6 : 9,
    price: p.quoteUsd, is_verified: true };
  const ratio = p.tvl > 0 && p.fee24h != null ? (p.fee24h / p.tvl) * 100 : 0;
  return {
    address: p.address,
    name: `${t.symbol}-${p.quoteSymbol}`,
    token_x: tokenSide,
    token_y: quoteSide,
    created_at: Math.floor(Date.now() / 1000 - t.createdHoursAgo * 3600),
    pool_config: p.type === "DLMM"
      ? { bin_step: p.binStep, base_fee_pct: p.baseFee }
      : { base_fee_pct: p.baseFee },
    tvl: p.tvl,
    current_price: p.price / p.quoteUsd,
    apr: ratio,
    fee_tvl_ratio: { "24h": ratio },
    fees: { "24h": p.fee24h },
    volume: { "24h": p.volume },
    is_blacklisted: false,
  };
}

function dexPair(t, p) {
  return {
    chainId: "solana",
    dexId: p.type === "DLMM" ? "meteora" : "meteora",
    labels: p.type === "DLMM" ? ["DLMM"] : p.type === "DAMM v1" ? ["DYN"] : ["DYN2"],
    pairAddress: p.address,
    baseToken: { address: t.mint, name: t.name, symbol: t.symbol },
    quoteToken: { address: p.quoteMint, name: p.quoteSymbol, symbol: p.quoteSymbol },
    priceNative: String(p.price / p.quoteUsd),
    priceUsd: String(p.price),
    volume: { h24: p.volume },
    priceChange: { h24: p.change ?? 4.2 },
    liquidity: { usd: p.tvl },
    marketCap: t.marketCap,
    fdv: t.marketCap,
    pairCreatedAt: Date.now() - t.createdHoursAgo * 3600e3,
  };
}

function mintAccount(t) {
  return {
    owner: SPL_TOKEN,
    data: { parsed: { type: "mint", info: { freezeAuthority: t.freezeAuthority, mintAuthority: null, decimals: 6, supply: "1000000000" } } },
  };
}

/**
 * Installs the mocked APIs on a browser context. Returns a recorder with every API request made.
 *   tokens: token() results
 *   opts.fail: { dexscreener?: number (status), meteora?: number, rpc?: boolean }
 *   opts.delayMs: added to every API answer
 */
async function mockApis(context, tokens, opts = {}) {
  const calls = [];
  const byMint = new Map(tokens.map((t) => [t.mint, t]));
  const byPool = new Map();
  for (const t of tokens) for (const p of t.pools) byPool.set(p.address, { t, p });
  const delay = () => (opts.delayMs ? new Promise((r) => setTimeout(r, opts.delayMs)) : null);
  const json = (route, body, status = 200, headers = {}) =>
    route.fulfill({ status, contentType: "application/json", headers: { "access-control-allow-origin": "*", ...headers }, body: JSON.stringify(body) });

  await context.route("https://api.dexscreener.com/**", async (route) => {
    const url = new URL(route.request().url());
    calls.push({ api: "dexscreener", path: url.pathname, at: Date.now() });
    await delay();
    if (opts.fail?.dexscreener) return json(route, { error: "fail" }, opts.fail.dexscreener, opts.fail.retryAfter ? { "retry-after": String(opts.fail.retryAfter) } : {});
    const tokenMatch = url.pathname.match(/\/tokens\/([^/]+)$/);
    if (tokenMatch) {
      const t = byMint.get(tokenMatch[1]);
      return json(route, { schemaVersion: "1.0.0", pairs: t ? t.pools.filter((p) => p.onDex).map((p) => dexPair(t, p)) : null });
    }
    const pairMatch = url.pathname.match(/\/pairs\/solana\/([^/]+)$/);
    if (pairMatch) {
      const hit = byPool.get(pairMatch[1]);
      return json(route, { pairs: hit ? [dexPair(hit.t, hit.p)] : null, pair: hit ? dexPair(hit.t, hit.p) : null });
    }
    return json(route, { pairs: null });
  });

  for (const [host, type] of [["dlmm.datapi.meteora.ag", "DLMM"], ["damm-v2.datapi.meteora.ag", "DAMM v2"]]) {
    await context.route(`https://${host}/**`, async (route) => {
      const url = new URL(route.request().url());
      calls.push({ api: type, path: url.pathname + url.search, at: Date.now() });
      await delay();
      if (opts.fail?.meteora) return json(route, { error: "fail" }, opts.fail.meteora);
      if (url.pathname === "/pools") {
        const t = byMint.get(url.searchParams.get("query"));
        const data = t ? t.pools.filter((p) => p.type === type).map((p) => datapiPool(t, p)) : [];
        return json(route, { total: data.length, pages: 1, current_page: 1, page_size: 100, data });
      }
      const m = url.pathname.match(/^\/pools\/([^/]+)$/);
      const hit = m && byPool.get(m[1]);
      if (hit && hit.p.type === type) return json(route, datapiPool(hit.t, hit.p));
      return json(route, { error: "not found" }, 404);
    });
  }

  for (const rpcHost of ["https://solana-rpc.publicnode.com/**", "https://api.mainnet-beta.solana.com/**"]) {
    await context.route(rpcHost, async (route) => {
      const body = route.request().postDataJSON();
      calls.push({ api: "rpc", path: body?.method, at: Date.now() });
      await delay();
      if (opts.fail?.rpc) return json(route, { error: "fail" }, 503);
      if (body?.method === "getAccountInfo") {
        const t = byMint.get(body.params[0]);
        return json(route, { jsonrpc: "2.0", id: body.id, result: { context: { slot: 1 }, value: t ? mintAccount(t) : null } });
      }
      if (body?.method === "getMultipleAccounts") {
        return json(route, { jsonrpc: "2.0", id: body.id, result: { context: { slot: 1 }, value: body.params[0].map(() => null) } });
      }
      return json(route, { jsonrpc: "2.0", id: body?.id, error: { code: -32601, message: "not mocked" } });
    });
  }

  await mockTelegram(context, calls, opts);
  return { calls };
}

// Telegram is always mocked: no real message ever leaves the test.
// opts.telegramError (read per request): answer like Telegram does for a failed send, e.g. "Bad Request: chat not found"
async function mockTelegram(context, calls = [], opts = {}) {
  await context.route("https://api.telegram.org/**", async (route) => {
    const req = route.request();
    calls.push({ api: "telegram", path: "sendMessage", body: req.postDataJSON(), at: Date.now() });
    const body = opts.telegramError
      ? { ok: false, error_code: 400, description: opts.telegramError }
      : { ok: true, result: { message_id: 1 } };
    await route.fulfill({ status: opts.telegramError ? 400 : 200, contentType: "application/json", body: JSON.stringify(body) });
  });
  return calls;
}

// ── Host pages ──
// A small SPA: links change the URL with pushState, like the real trading sites
function hostPageHtml(title) {
  return `<!doctype html><html><head><meta charset="utf-8"><title>${title}</title>
<style>body{font:14px system-ui;margin:0;padding:24px;min-height:200vh;background:#fff;color:#111}</style></head>
<body><h1 id="page-title">${title}</h1><nav id="links"></nav>
<script>
  window.go = (p) => { history.pushState({}, "", p); document.getElementById("page-title").textContent = p; };
</script></body></html>`;
}

async function stubHostPages(context) {
  const hosts = /^https?:\/\/(?:[a-z0-9-]+\.)*(dexscreener\.com|birdeye\.so|gmgn\.ai|pump\.fun|jup\.ag|solscan\.io|axiom\.trade)\//;
  await context.route(hosts, (route) => {
    if (route.request().resourceType() !== "document") return route.fulfill({ status: 204, body: "" });
    return route.fulfill({ status: 200, contentType: "text/html", body: hostPageHtml(new URL(route.request().url()).hostname) });
  });
}

// ── Fixtures ──
const test = base.extend({
  // eslint-disable-next-line no-empty-pattern
  context: async ({}, use, testInfo) => {
    process.env.PW_EXPERIMENTAL_SERVICE_WORKER_NETWORK_EVENTS = "1";
    const viewport = testInfo.project.use.viewport || { width: 1280, height: 800 };
    const context = await chromium.launchPersistentContext("", {
      channel: "chromium",
      headless: true,
      viewport,
      colorScheme: testInfo.project.use.colorScheme || "light",
      args: [`--disable-extensions-except=${EXTENSION_PATH}`, `--load-extension=${EXTENSION_PATH}`],
    });
    await stubHostPages(context);
    await use(context);
    await context.close();
  },
  serviceWorker: async ({ context }, use) => {
    let [sw] = context.serviceWorkers();
    if (!sw) sw = await context.waitForEvent("serviceworker");
    await use(sw);
  },
  extensionId: async ({ serviceWorker }, use) => {
    await use(serviceWorker.url().split("/")[2]);
  },
  page: async ({ context }, use) => {
    const page = context.pages()[0] || (await context.newPage());
    const errors = [];
    page.on("pageerror", (e) => errors.push(`pageerror: ${e.message}`));
    page.on("console", (m) => { if (m.type() === "error") errors.push(`console: ${m.text()}`); });
    page.metagentErrors = errors;
    await use(page);
  },
});

// ── Helpers working inside the shadow root ──
const HOST = "metagent-host";

// [actual, expected] computed values of `prop` on the element: expected is `cssValue` (e.g. a var() with
// its fallback) resolved by a probe placed next to the element, so it follows the active preset
const computedVsExpected = (locator, prop, cssValue) => locator.evaluate((el, [prop, cssValue]) => {
  const probe = document.createElement("span");
  probe.style.setProperty(prop, cssValue);
  el.parentNode.append(probe);
  const expected = getComputedStyle(probe).getPropertyValue(prop);
  probe.remove();
  return [getComputedStyle(el).getPropertyValue(prop), expected];
}, [prop, cssValue]);
const inShadow = (page, selector) => page.locator(`${HOST} ${selector}`); // Playwright CSS pierces open shadow roots

// Ready means usable, not just present: the widget slides in, and while the host's visibility flips
// to visible after its stylesheets load, the header buttons (transition: all) are still visibility:
// hidden for a moment, so focus() on one silently does nothing. Wait until both have settled.
async function waitForWidget(page) {
  await expect(inShadow(page, "#metagent-widget")).toBeVisible({ timeout: 15000 });
  await page.waitForFunction(() => {
    const root = document.querySelector("metagent-host")?.shadowRoot;
    const widget = root?.getElementById("metagent-widget");
    if (!widget) return false;
    const settled = widget.getAnimations().every((a) => a.playState !== "running");
    return settled && [...root.querySelectorAll("#metagent-header button")].every((b) => getComputedStyle(b).visibility === "visible");
  }, null, { timeout: 15000 });
}

async function storageGet(serviceWorker, keys) {
  return serviceWorker.evaluate((k) => chrome.storage.local.get(k), keys);
}
async function storageSet(serviceWorker, values) {
  return serviceWorker.evaluate((v) => chrome.storage.local.set(v), values);
}

module.exports = {
  test, expect, token, mockApis, mockTelegram, address, inShadow, computedVsExpected, waitForWidget, storageGet, storageSet,
  datapiPool, dexPair, WSOL, USDC,
};
