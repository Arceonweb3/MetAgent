// URL -> Solana token / pair / wallet extraction & site-specific classification
import { IGNORE_ADDRESSES, IGNORE_ADDRESSES_LOWER } from "./config.js";
import { TRUSTED_QUOTE_MINTS } from "./shared/pools.js";
import { isPublicKey } from "./shared/solana.js";

function parseUrl(href) { try { return new URL(href); } catch { return null; } }
const onHost = (host, domain) => host === domain || host.endsWith(`.${domain}`);

export const isValidSolanaAddress = (addr) =>
  !!addr && addr.length >= 32 && addr.length <= 44 && !IGNORE_ADDRESSES.has(addr) &&
  /^[1-9A-HJ-NP-Za-km-z]+$/.test(addr) && /[a-zA-Z]/.test(addr) && isPublicKey(addr);

export function detectOtherChain(href = window.location.href) {
  const loc = parseUrl(href);
  if (!loc || !onHost(loc.hostname, "dexscreener.com")) return null;
  const m = loc.pathname.match(/^\/([a-z0-9-]+)\/[A-Za-z0-9]{20,}/);
  return m && m[1] !== "solana" ? m[1] : null;
}

const NOT_TOKEN_SEGMENT = /^(address|addresses|account|accounts|portfolio|profile|profiles|wallet|wallets|tracker|user|users|holder|holders|trader|traders|maker|makers)$/i;
const WALLET_RULES = [
  ["gmgn.ai", /^\/sol\/address\/(?:[A-Za-z0-9]+_)?([1-9A-HJ-NP-Za-km-z]{32,44})(?:\/|$)/],
  ["pump.fun", /^\/profile\/([1-9A-HJ-NP-Za-km-z]{32,44})(?:\/|$)/],
  ["solscan.io", /^\/account\/([1-9A-HJ-NP-Za-km-z]{32,44})(?:\/|$)/],
];

export function extractWalletFromURL(href = window.location.href) {
  const loc = parseUrl(href);
  if (!loc) return null;
  let wallet;
  if (loc.hostname === "jup.ag" || loc.hostname === "www.jup.ag") wallet = loc.pathname.match(/^\/portfolio\/([1-9A-HJ-NP-Za-km-z]{32,44})(?:\/|$)/)?.[1];
  else for (const [domain, re] of WALLET_RULES) if (onHost(loc.hostname, domain)) { wallet = loc.pathname.match(re)?.[1]; break; }
  return wallet && isPublicKey(wallet) && !IGNORE_ADDRESSES.has(wallet) ? wallet : null;
}

export function pumpProfileName(href = window.location.href) {
  const loc = parseUrl(href);
  if (!loc || !onHost(loc.hostname, "pump.fun")) return null;
  const segment = loc.pathname.match(/^\/profile\/([^/]+)\/?$/)?.[1];
  if (!segment) return null;
  try { const name = decodeURIComponent(segment); return isPublicKey(name) ? null : name; } catch { return null; }
}

const PUMP_PROFILE_HEADERS = ['[data-testid="profile-identity-column"]', '[data-testid="profile-identity-band"]'];

export function walletFromPumpProfile(doc, name) {
  const band = PUMP_PROFILE_HEADERS.map((s) => doc.querySelector(s)).find(Boolean);
  if (!band || band.querySelector("h1")?.textContent.trim() !== name) return null;
  const alt = band.querySelector('[data-testid="profile-avatar-lightbox-trigger"] img[alt]')?.getAttribute("alt") || "";
  const matches = alt.match(/[1-9A-HJ-NP-Za-km-z]{32,44}/g) || [];
  const wallet = matches.length === 1 ? matches[0] : null;
  return wallet && isPublicKey(wallet) && !IGNORE_ADDRESSES.has(wallet) ? wallet : null;
}

const GMGN_TOKEN_PATH = /\/sol\/token\/(?:[A-Za-z0-9]+_)?([A-Za-z0-9]{32,44})(?:[/?#]|$)/;
const BIRDEYE_TOKEN_PATH = /^\/(?:solana\/)?token\/([A-Za-z0-9]{32,44})(?:\/|$)/;
const WHOLE_ADDRESS = /(?<![A-Za-z0-9])[1-9A-HJ-NP-Za-km-z]{32,44}(?![A-Za-z0-9])/g;
const NOT_TOKEN_PARAM = /^(wallet|wallets|owner|account|user|maker|trader|holder|ref|referral|r)$/i;
const OTHER_CHAINS = new Set([
  "eth", "ether", "ethereum", "bsc", "bnb", "base", "arbitrum", "arb", "polygon", "matic",
  "avax", "avalanche", "optimism", "blast", "tron", "trx", "sui", "ton", "aptos", "linea", "zksync", "scroll",
  "mantle", "sonic", "hype", "hyperliquid", "robinhood", "ink", "abstract", "unichain", "berachain", "monad",
  "cronos", "fantom", "celo", "near", "bitcoin", "btc",
]);
const SOLANA_CHAIN = /^(sol|solana|1399811149)$/i;

function addressInURLFallback(loc) {
  const decode = (s) => { try { return decodeURIComponent(s); } catch { return s; } };
  const segments = loc.pathname.split("/").filter(Boolean).map(decode);
  if (segments.some((s) => NOT_TOKEN_SEGMENT.test(s)) || segments.slice(0, 3).some((s) => OTHER_CHAINS.has(s.toLowerCase()))) return null;
  const params = [...new URLSearchParams(loc.search)];
  if (params.some(([k, v]) => /^(chain|chainid|chain_id|network)$/i.test(k) && v && !SOLANA_CHAIN.test(v))) return null;
  for (const place of [...segments, ...params.filter(([k]) => !NOT_TOKEN_PARAM.test(k)).map(([, v]) => v), loc.hash]) {
    for (const [m] of place.matchAll(WHOLE_ADDRESS)) if (isValidSolanaAddress(m)) return m;
  }
  return null;
}

export function extractAddressesFromURL(href = window.location.href) {
  const loc = parseUrl(href);
  if (!loc) return [];
  const { hostname, pathname } = loc, addresses = new Set(), params = new URLSearchParams(loc.search);
  const walletPath = pathname.split("/").some((s) => NOT_TOKEN_SEGMENT.test(s));
  const tokensFirst = (list) => list.filter(isValidSolanaAddress).sort((a, b) => (TRUSTED_QUOTE_MINTS.has(a) ? 1 : 0) - (TRUSTED_QUOTE_MINTS.has(b) ? 1 : 0));
  const addMatch = (re) => { const m = pathname.match(re); if (m) addresses.add(m[1]); };

  if (onHost(hostname, "dexscreener.com")) {
    const m = pathname.match(/\/solana\/([A-Za-z0-9]{32,44})(?![A-Za-z0-9])/);
    return m && !IGNORE_ADDRESSES_LOWER.has(m[1].toLowerCase()) ? [m[1]] : [];
  } else if (onHost(hostname, "birdeye.so") || onHost(hostname, "birdeyeterminal.com")) {
    const chain = params.get("chain");
    if (!chain || chain === "solana") addMatch(BIRDEYE_TOKEN_PATH);
  } else if (onHost(hostname, "gmgn.ai")) {
    addMatch(GMGN_TOKEN_PATH);
  } else if (onHost(hostname, "axiom.trade")) {
    const chain = params.get("chain");
    if (!chain || chain === "sol") addMatch(/\/(?:t|token)\/([A-Za-z0-9]{32,44})(?![A-Za-z0-9])/);
  } else if (onHost(hostname, "bullx.io")) {
    const chain = params.get("chainId");
    if (!walletPath && (!chain || chain === "1399811149")) addMatch(/\/([A-Za-z0-9]{32,44})(?![A-Za-z0-9])/);
  } else if (onHost(hostname, "photon-sol.tinyastro.io")) {
    if (!walletPath) addMatch(/\/([A-Za-z0-9]{32,44})(?![A-Za-z0-9])/);
  } else if (onHost(hostname, "pump.fun")) {
    const m = pathname.match(/^\/(?:coins?\/)?([A-Za-z0-9]{32,44})(?:\/|$)/);
    return m && isValidSolanaAddress(m[1]) ? [m[1]] : [];
  } else if (onHost(hostname, "solscan.io")) {
    addMatch(/\/token\/([A-Za-z0-9]{32,44})(?![A-Za-z0-9])/);
  } else if (onHost(hostname, "defined.fi")) {
    if (!walletPath) addMatch(/\/sol\/.*?(?<![A-Za-z0-9])([A-Za-z0-9]{32,44})(?![A-Za-z0-9])/);
  } else if (onHost(hostname, "raydium.io")) {
    const swap = tokensFirst(["outputMint", "inputMint"].map((k) => params.get(k) || ""));
    if (swap.length) return swap;
    if (!walletPath) addMatch(/\/([A-Za-z0-9]{32,44})(?![A-Za-z0-9])/);
  } else if (onHost(hostname, "fomo.family")) {
    const m = pathname.match(/^\/tokens\/solana\/([A-Za-z0-9]{32,44})(?:\/|$)/);
    return m && isValidSolanaAddress(m[1]) ? [m[1]] : [];
  } else if (onHost(hostname, "titan.exchange")) {
    for (const [k, v] of params) for (const part of `${k}-${v}`.split("-")) if (isValidSolanaAddress(part)) addresses.add(part);
    return tokensFirst([...addresses]);
  } else if (onHost(hostname, "jup.ag")) {
    if (hostname === "jup.ag" || hostname === "www.jup.ag") {
      for (const k of ["buy", "outputMint", "sell", "inputMint"]) { const v = params.get(k); if (isValidSolanaAddress(v)) addresses.add(v); }
      const swap = pathname.match(/^\/swap\/([^/-]+)-([^/-]+)/);
      if (swap) [swap[1], swap[2]].forEach((v) => { if (isValidSolanaAddress(v)) addresses.add(v); });
      const tok = pathname.match(/^\/tokens\/([A-Za-z0-9]{32,44})(?![A-Za-z0-9])/);
      if (tok && isValidSolanaAddress(tok[1])) addresses.add(tok[1]);
    }
    return tokensFirst([...addresses]);
  } else if (onHost(hostname, "dextools.io")) {
    const m = pathname.match(/\/solana\/pair-explorer\/([A-Za-z0-9]{32,44})(?:\/|$)/);
    if (m) addresses.add(m[1]);
    else if (!/\/solana(?:\/|$)/i.test(pathname)) return [];
  }

  const valid = [...addresses].filter(isValidSolanaAddress);
  if (valid.length) return valid;
  const fallback = addressInURLFallback(loc);
  return fallback ? [fallback] : [];
}

export function detectAddressKindFromURL(addr, href = window.location.href) {
  const loc = parseUrl(href);
  if (!loc) return "unknown";
  const { hostname, pathname } = loc;
  if (onHost(hostname, "dexscreener.com")) {
    return /\/solana\/[A-Za-z0-9]{32,44}(?![A-Za-z0-9])/.test(pathname) && addr && !isPublicKey(addr) ? "pair" : "unknown";
  }
  if (onHost(hostname, "dextools.io") && /\/solana\/pair-explorer\/[A-Za-z0-9]{32,44}(?:\/|$)/.test(pathname)) return "pair";
  if (onHost(hostname, "raydium.io")) {
    const p = new URLSearchParams(loc.search);
    if (addr && (p.get("outputMint") === addr || p.get("inputMint") === addr)) return "mint";
  }
  if ((onHost(hostname, "birdeye.so") || onHost(hostname, "birdeyeterminal.com")) && BIRDEYE_TOKEN_PATH.test(pathname)) return "mint";
  if (onHost(hostname, "gmgn.ai") && GMGN_TOKEN_PATH.test(pathname)) return "mint";
  if (onHost(hostname, "pump.fun") || onHost(hostname, "jup.ag") || onHost(hostname, "fomo.family") || onHost(hostname, "titan.exchange")) return "mint";
  if (onHost(hostname, "solscan.io") && /\/token\/[A-Za-z0-9]{32,44}(?![A-Za-z0-9])/.test(pathname)) return "mint";
  return "unknown";
}
