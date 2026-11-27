/* ──────────────────────────────────────────────────────────────
   MetAgent — URL → token address (or wallet)
   Reads the Solana mint or pair address from a trading site's URL,
   says whether it is a mint or a pair, and spots non-Solana pages.
   On a wallet or profile page it reads the wallet instead.
   ────────────────────────────────────────────────────────────── */

import { IGNORE_ADDRESSES, IGNORE_ADDRESSES_LOWER } from "./config.js";
import { TRUSTED_QUOTE_MINTS } from "./shared/pools.js";
import { isPublicKey } from "./shared/solana.js";

function parseUrl(href) {
  try {
    return new URL(href);
  } catch {
    return null;
  }
}

function onHost(host, domain) {
  return host === domain || host.endsWith(`.${domain}`);
}

export function isValidSolanaAddress(addr) {
  if (!addr || addr.length < 32 || addr.length > 44) return false;
  if (IGNORE_ADDRESSES.has(addr)) return false;
  if (!/^[1-9A-HJ-NP-Za-km-z]+$/.test(addr)) return false;
  if (!/[a-zA-Z]/.test(addr)) return false;
  return isPublicKey(addr);
}

// On DexScreener, /<chain>/<address> for a non-Solana chain: returns the chain id (e.g. "bsc"), else null.
// `href` defaults to the current page; scan() passes the Navigation API destination before the URL changes
export function detectOtherChain(href = window.location.href) {
  const loc = parseUrl(href);
  if (!loc || !onHost(loc.hostname, "dexscreener.com")) return null;
  const m = loc.pathname.match(/^\/([a-z0-9-]+)\/[A-Za-z0-9]{20,}/);
  return m && m[1] !== "solana" ? m[1] : null;
}

// Path segments of wallet, account and profile pages (the address there is a wallet, not a token)
const NOT_TOKEN_SEGMENT = /^(address|addresses|account|accounts|portfolio|profile|profiles|wallet|wallets|tracker|user|users|holder|holders|trader|traders|maker|makers)$/i;

/**
 * The wallet a supported site's wallet or profile page shows, or null. Only URL shapes checked on
 * the live sites (15 Nov 2026) count; on these pages the main window shows the wallet's LP history.
 */
export function extractWalletFromURL(href = window.location.href) {
  const loc = parseUrl(href);
  if (!loc) return null;
  const host = loc.hostname;
  const path = loc.pathname;
  /** @type {string | undefined} */
  let wallet;
  if (onHost(host, "gmgn.ai")) wallet = path.match(/^\/sol\/address\/(?:[A-Za-z0-9]+_)?([1-9A-HJ-NP-Za-km-z]{32,44})(?:\/|$)/)?.[1];
  else if (onHost(host, "pump.fun")) wallet = path.match(/^\/profile\/([1-9A-HJ-NP-Za-km-z]{32,44})(?:\/|$)/)?.[1];
  else if (onHost(host, "solscan.io")) wallet = path.match(/^\/account\/([1-9A-HJ-NP-Za-km-z]{32,44})(?:\/|$)/)?.[1];
  else if (host === "jup.ag" || host === "www.jup.ag") wallet = path.match(/^\/portfolio\/([1-9A-HJ-NP-Za-km-z]{32,44})(?:\/|$)/)?.[1];
  // Axiom's portfolio and wallet tracker, and FOMO's profiles, keep the wallet out of the URL and the page: not supported
  return wallet && isPublicKey(wallet) && !IGNORE_ADDRESSES.has(wallet) ? wallet : null;
}

/**
 * The username of a pump.fun profile page addressed by name (/profile/<username>), or null.
 * /profile/<wallet> is extractWalletFromURL's; the wallet behind a name is only in the page.
 */
export function pumpProfileName(href = window.location.href) {
  const loc = parseUrl(href);
  if (!loc || !onHost(loc.hostname, "pump.fun")) return null;
  const segment = loc.pathname.match(/^\/profile\/([^/]+)\/?$/)?.[1];
  if (!segment) return null;
  let name;
  try { name = decodeURIComponent(segment); } catch { return null; }
  return isPublicKey(name) ? null : name;
}

// The profile header, newest layout first: pump.fun renames it, and the old name may still be served
// during a rollout. Both hold the same avatar button and <h1>.
const PUMP_PROFILE_HEADERS = [
  '[data-testid="profile-identity-column"]', // three-column layout (checked live, 21 Nov 2026)
  '[data-testid="profile-identity-band"]', // layout before 21 Nov 2026
];

/**
 * The wallet of the pump.fun profile `name` as its page shows it (checked live, 21 Nov 2026), or null.
 * The profile header (PUMP_PROFILE_HEADERS) holds the owner's picture, whose alt text names the
 * wallet in the page's language ("Profilbild von <wallet>"), next to follower avatars that also
 * link wallets: only the picture inside the avatar button counts. The header's <h1> must be `name`
 * (pump.fun redirects to the username's exact spelling), so the previous profile's header, still on
 * screen after an in-page navigation, is never read.
 */
export function walletFromPumpProfile(doc, name) {
  /** @type {Element | null} */
  let band = null;
  for (const sel of PUMP_PROFILE_HEADERS) {
    band = doc.querySelector(sel);
    if (band) break;
  }
  if (!band || band.querySelector("h1")?.textContent.trim() !== name) return null;
  const alt = band.querySelector('[data-testid="profile-avatar-lightbox-trigger"] img[alt]')?.getAttribute("alt") || "";
  const matches = alt.match(/[1-9A-HJ-NP-Za-km-z]{32,44}/g) || [];
  const wallet = matches.length === 1 ? matches[0] : null;
  return wallet && isPublicKey(wallet) && !IGNORE_ADDRESSES.has(wallet) ? wallet : null;
}

// GMGN's token page: /sol/token/<mint>, also with a referral prefix: /sol/token/solscan_<mint>.
// One pattern for finding the mint and for telling the scan it is one.
const GMGN_TOKEN_PATH = /\/sol\/token\/(?:[A-Za-z0-9]+_)?([A-Za-z0-9]{32,44})(?:[/?#]|$)/;

const BIRDEYE_TOKEN_PATH = /^\/(?:solana\/)?token\/([A-Za-z0-9]{32,44})(?:\/|$)/;

const WHOLE_ADDRESS = /(?<![A-Za-z0-9])[1-9A-HJ-NP-Za-km-z]{32,44}(?![A-Za-z0-9])/g;
// Query parameters that hold a wallet or a referral, never the token
const NOT_TOKEN_PARAM = /^(wallet|wallets|owner|account|user|maker|trader|holder|ref|referral|r)$/i;
// Chain names in a path (near its start) or a chain= parameter that mean "not Solana"
const OTHER_CHAINS = new Set([
  "eth", "ethereum", "bsc", "bnb", "base", "arbitrum", "arb", "polygon", "matic",
  "avax", "avalanche", "optimism", "blast", "tron", "trx", "sui", "ton", "aptos", "linea", "zksync", "scroll",
  "mantle", "sonic", "hype", "hyperliquid", "robinhood", "ink", "abstract", "unichain", "berachain", "monad",
  "cronos", "fantom", "celo", "near", "bitcoin", "btc",
]);
const SOLANA_CHAIN = /^(sol|solana|1399811149)$/i;

/**
 * The first whole Solana address in a URL's path, query values or hash, or null when the URL is
 * clearly not a Solana token page: a wallet / profile page, or another chain. "Whole" means not glued
 * to other letters or digits, so the "x…" part of an EVM address (0x…) never counts, while a referral
 * prefix like "code_<mint>" still does.
 */
function addressInURLFallback(loc) {
  const decode = (s) => { try { return decodeURIComponent(s); } catch { return s; } };
  const segments = loc.pathname.split("/").filter(Boolean).map(decode);
  if (segments.some((s) => NOT_TOKEN_SEGMENT.test(s))) return null;
  if (segments.slice(0, 3).some((s) => OTHER_CHAINS.has(s.toLowerCase()))) return null;
  const params = [...new URLSearchParams(loc.search)];
  if (params.some(([k, v]) => /^(chain|chainid|chain_id|network)$/i.test(k) && v && !SOLANA_CHAIN.test(v))) return null;

  const places = [...segments, ...params.filter(([k]) => !NOT_TOKEN_PARAM.test(k)).map(([, v]) => v), loc.hash];
  for (const place of places) {
    for (const [m] of place.matchAll(WHOLE_ADDRESS)) if (isValidSolanaAddress(m)) return m;
  }
  return null;
}

export function extractAddressesFromURL(href = window.location.href) {
  const loc = parseUrl(href);
  if (!loc) return [];
  const hostname = loc.hostname;
  const pathname = loc.pathname;
  const addresses = new Set();
  const params = new URLSearchParams(loc.search);
  // A wallet or profile path: the rules that take any address in the path must not read the wallet as a token
  const walletPath = pathname.split("/").some((s) => NOT_TOKEN_SEGMENT.test(s));
  // Swap pages name two tokens: the real token first, quote assets (USDC, …) last, so [0] is what gets scanned
  const tokensFirst = (list) => list.filter(isValidSolanaAddress)
    .sort((a, b) => (TRUSTED_QUOTE_MINTS.has(a) ? 1 : 0) - (TRUSTED_QUOTE_MINTS.has(b) ? 1 : 0));

  if (onHost(hostname, "dexscreener.com")) {
    const match = pathname.match(/\/solana\/([A-Za-z0-9]{32,44})(?![A-Za-z0-9])/);
    // DexScreener lowercases pair addresses in URLs, so the result can contain
    // characters outside base58 (l, o, i, 0). The background resolves the real address.
    if (match && !IGNORE_ADDRESSES_LOWER.has(match[1].toLowerCase())) return [match[1]];
    // Only /solana/<address> counts; skip the URL fallback so other chains (/bsc/0x…) aren't scanned.
    return [];
  } else if (onHost(hostname, "birdeye.so") || onHost(hostname, "birdeyeterminal.com")) {
    // birdeye.so redirects to birdeyeterminal.com: /solana/token/<mint> (older: /token/<mint>?chain=solana).
    // Anchor at root so non-Solana paths like /tron/token/... do not match.
    const match = pathname.match(BIRDEYE_TOKEN_PATH);
    const chain = params.get("chain");
    if (match && (!chain || chain === "solana")) addresses.add(match[1]);
  } else if (onHost(hostname, "gmgn.ai")) {
    const match = pathname.match(GMGN_TOKEN_PATH);
    if (match) addresses.add(match[1]);
  } else if (onHost(hostname, "axiom.trade")) {
    // /t/<mint> and /token/<mint>?chain=sol (other URL shapes go through the fallback below)
    const match = pathname.match(/\/(?:t|token)\/([A-Za-z0-9]{32,44})(?![A-Za-z0-9])/);
    const chain = params.get("chain");
    if (match && (!chain || chain === "sol")) addresses.add(match[1]);
  } else if (onHost(hostname, "bullx.io")) {
    const match = !walletPath && pathname.match(/\/([A-Za-z0-9]{32,44})(?![A-Za-z0-9])/);
    const chain = params.get("chainId");
    if (match && (!chain || chain === "1399811149")) addresses.add(match[1]);
  } else if (onHost(hostname, "photon-sol.tinyastro.io")) {
    const match = !walletPath && pathname.match(/\/([A-Za-z0-9]{32,44})(?![A-Za-z0-9])/);
    if (match) addresses.add(match[1]);
  } else if (onHost(hostname, "pump.fun")) {
    // Only /<mint> or /coin(s)/<mint> are token pages. /profile/<wallet>, /board etc. are not,
    // and the generic URL scan below must not pick up the wallet address, so return early.
    const match = pathname.match(/^\/(?:coins?\/)?([A-Za-z0-9]{32,44})(?:\/|$)/);
    return match && isValidSolanaAddress(match[1]) ? [match[1]] : [];
  } else if (onHost(hostname, "solscan.io")) {
    const match = pathname.match(/\/token\/([A-Za-z0-9]{32,44})(?![A-Za-z0-9])/);
    if (match) addresses.add(match[1]);
  } else if (onHost(hostname, "defined.fi")) {
    const match = !walletPath && pathname.match(/\/sol\/.*?(?<![A-Za-z0-9])([A-Za-z0-9]{32,44})(?![A-Za-z0-9])/);
    if (match) addresses.add(match[1]);
  } else if (onHost(hostname, "raydium.io")) {
    // /swap/?inputMint=sol&outputMint=<mint> (checked 12 Nov 2026); other pages: an address in the path
    const swap = tokensFirst(["outputMint", "inputMint"].map((k) => params.get(k) || ""));
    if (swap.length) return swap;
    const match = !walletPath && pathname.match(/\/([A-Za-z0-9]{32,44})(?![A-Za-z0-9])/);
    if (match) addresses.add(match[1]);
  } else if (onHost(hostname, "fomo.family")) {
    // /tokens/solana/<mint>; the referral (?r=...) is ignored. Return early so the
    // generic URL scan can't pick up anything else.
    const match = pathname.match(/^\/tokens\/solana\/([A-Za-z0-9]{32,44})(?:\/|$)/);
    return match && isValidSolanaAddress(match[1]) ? [match[1]] : [];
  } else if (onHost(hostname, "titan.exchange")) {
    // /pro?type=1&<inputMint>-<outputMint>: the pair is a bare query key (no "=value"),
    // joined by "-" (base58 has no "-"). Take every valid address among keys, values and
    // their "-" parts. SOL is dropped by the ignore list; other quote assets (USDC, …) are sorted last below.
    for (const [k, v] of params) {
      for (const part of `${k}-${v}`.split("-")) if (isValidSolanaAddress(part)) addresses.add(part);
    }
    // Titan keeps a quote asset (USDC) on one side, so [0] must be the other
    return tokensFirst([...addresses]);
  } else if (onHost(hostname, "jup.ag")) {
    // Only the trading app (jup.ag, www.jup.ag) shows tokens. Other subdomains
    // (community., station., ...) have nothing to do with a token and must not
    // fall through to the generic URL scan below.
    if (hostname === "jup.ag" || hostname === "www.jup.ag") {
      // ?sell=<mint>&buy=<mint> (the swap page, checked 12 Nov 2026) and the older ?inputMint=&outputMint=
      for (const key of ["buy", "outputMint", "sell", "inputMint"]) {
        const val = params.get(key);
        if (val && isValidSolanaAddress(val)) addresses.add(val);
      }
      // /swap/SOL-<mint> and /tokens/<mint>
      const swap = pathname.match(/^\/swap\/([^/-]+)-([^/-]+)/);
      if (swap) [swap[1], swap[2]].forEach((v) => { if (isValidSolanaAddress(v)) addresses.add(v); });
      const tok = pathname.match(/^\/tokens\/([A-Za-z0-9]{32,44})/);
      if (tok && isValidSolanaAddress(tok[1])) addresses.add(tok[1]);
    }
    return tokensFirst([...addresses]);
  } else if (onHost(hostname, "dextools.io")) {
    // /app/(<lang>/)solana/pair-explorer/<pair>; other chains have no Meteora pools
    const match = pathname.match(/\/solana\/pair-explorer\/([A-Za-z0-9]{32,44})(?:\/|$)/);
    if (match) addresses.add(match[1]);
  }

  // No site rule matched: a URL shape the rules above don't know (sites change them, and add
  // referral prefixes or query forms), or any other site opened with the toolbar icon.
  const valid = [...addresses].filter(isValidSolanaAddress);
  if (valid.length) return valid;
  const fallback = addressInURLFallback(loc);
  return fallback ? [fallback] : [];
}

/**
 * Infers whether the extracted URL address is guaranteed to be a token mint ("mint"),
 * guaranteed to be a DEX pair ("pair"), or ambiguous ("unknown").
 * Used to skip redundant Round-1 lookups and start Solana RPC mint checks at t=0ms.
 */
export function detectAddressKindFromURL(addr, href = window.location.href) {
  const loc = parseUrl(href);
  if (!loc) return "unknown";
  const hostname = loc.hostname;
  const pathname = loc.pathname;

  if (onHost(hostname, "dexscreener.com")) {
    if (/\/solana\/[A-Za-z0-9]{32,44}/.test(pathname)) {
      if (addr && !isPublicKey(addr)) {
        return "pair";
      }
    }
    return "unknown";
  }
  if (onHost(hostname, "dextools.io") && /\/solana\/pair-explorer\/[A-Za-z0-9]{32,44}(?:\/|$)/.test(pathname)) return "pair";
  if (onHost(hostname, "raydium.io")) {
    const params = new URLSearchParams(loc.search);
    if (addr && (params.get("outputMint") === addr || params.get("inputMint") === addr)) return "mint";
  }
  if ((onHost(hostname, "birdeye.so") || onHost(hostname, "birdeyeterminal.com")) && BIRDEYE_TOKEN_PATH.test(pathname)) return "mint";
  if (onHost(hostname, "gmgn.ai") && GMGN_TOKEN_PATH.test(pathname)) return "mint";
  if (onHost(hostname, "pump.fun")) return "mint";
  if (onHost(hostname, "solscan.io") && /\/token\/[A-Za-z0-9]{32,44}/.test(pathname)) return "mint";
  if (onHost(hostname, "jup.ag")) return "mint";
  if (onHost(hostname, "fomo.family") || onHost(hostname, "titan.exchange")) return "mint";
  return "unknown";
}
