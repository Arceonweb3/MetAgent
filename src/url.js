/* ──────────────────────────────────────────────────────────────
   MetAgent — Unified URL → token / pair / wallet + chain detector
   Handles Solana (Meteora) and all 5 Delta Liquidity EVM chains
   (Robinhood, Base, BNB Chain, Arc, Elysium) across trading
   terminals, DEXes, and block explorers.
   ────────────────────────────────────────────────────────────── */

import { IGNORE_ADDRESSES, IGNORE_ADDRESSES_LOWER, IGNORE_EVM_ADDRESSES_LOWER } from "./config.js";
import { TRUSTED_QUOTE_MINTS } from "./shared/pools.js";
import { isPublicKey } from "./shared/solana.js";
import { isEvmAddress, isV4PoolId, isPoolIdentifier } from "./shared/evm.js";
import {
  EVM_CHAIN_SLUGS,
  getChain,
  normalizeChainSlug,
  isEvmChain,
  isSolanaChain,
  isChainEnabled,
  isTrustedQuoteAddress,
} from "./shared/chains.js";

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

export function isValidTargetAddress(addr) {
  if (!isPoolIdentifier(addr)) return false;
  return !IGNORE_EVM_ADDRESSES_LOWER.has(addr.toLowerCase());
}

// Path segments of wallet, account, tx, block and profile pages (never a token)
const NOT_TOKEN_SEGMENT = /^(address|addresses|account|accounts|portfolio|profile|profiles|wallet|wallets|tracker|user|users|holder|holders|trader|traders|maker|makers|tx|txs|transaction|transactions|block|blocks)$/i;
// Query parameters that hold a wallet, tx or referral, never a token
const NOT_TOKEN_PARAM = /^(wallet|wallets|owner|account|user|maker|trader|holder|ref|referral|r|tx|hash)$/i;

// Known chains outside MetAgent's 6 supported chains (Solana, Robinhood, Base, BSC, Arc, Elysium)
const UNSUPPORTED_CHAINS = new Set([
  "eth", "ether", "ethereum", "mainnet", "1",
  "arb", "arbitrum", "42161",
  "polygon", "matic", "137",
  "avax", "avalanche", "43114",
  "opt", "optimism", "10",
  "blast", "81457",
  "tron", "trx", "sui", "ton", "aptos",
  "linea", "zksync", "scroll", "mantle", "sonic",
  "hype", "hyperliquid", "hyperevm", "ink", "abstract",
  "unichain", "berachain", "monad",
  "cronos", "fantom", "celo", "near", "btc", "bitcoin",
]);

const SOLANA_CHAIN_ID_RE = /^(sol|solana|1399811149)$/i;
const SOL_WHOLE_RE = /(?<![A-Za-z0-9])[1-9A-HJ-NP-Za-km-z]{32,44}(?![A-Za-z0-9])/g;
const EVM_WHOLE_RE = /(?<![0-9a-fA-F])(0x[0-9a-fA-F]{64}|0x[0-9a-fA-F]{40})(?![0-9a-fA-F])/g;

function normalizeAnyChain(input) {
  if (input == null || input === "") return null;
  const s = String(input).trim().toLowerCase();
  if (SOLANA_CHAIN_ID_RE.test(s)) return "solana";
  return normalizeChainSlug(s);
}

// ── Wallet URL extraction (Solana + EVM) ──

/**
 * Extracts `{ wallet, chain, chainKind }` from a supported wallet/profile/explorer address page, or null.
 * Checked before token rules so wallet pages open the wallet view instead of scanning the address as a token.
 */
function extractWalletTargetFromURL(href = window.location.href) {
  const loc = parseUrl(href);
  if (!loc) return null;
  const host = loc.hostname.toLowerCase();
  const path = loc.pathname;
  const params = new URLSearchParams(loc.search);

  const okSol = (wallet) => (
    wallet && isPublicKey(wallet) && !IGNORE_ADDRESSES.has(wallet)
      ? { wallet, chain: "solana", chainKind: "sol" }
      : null
  );
  const okEvm = (wallet, chain) => {
    if (!wallet || !isEvmAddress(wallet) || IGNORE_EVM_ADDRESSES_LOWER.has(wallet.toLowerCase())) return null;
    const norm = chain === "all" || !chain ? "all" : normalizeChainSlug(chain);
    return norm && (norm === "all" || isEvmChain(norm)) ? { wallet, chain: norm, chainKind: "evm" } : null;
  };

  // Solana wallet pages
  if (onHost(host, "pump.fun")) {
    const m = path.match(/^\/profile\/([1-9A-HJ-NP-Za-km-z]{32,44})(?:\/|$)/);
    if (m) return okSol(m[1]);
  }
  if (onHost(host, "solscan.io")) {
    const m = path.match(/^\/account\/([1-9A-HJ-NP-Za-km-z]{32,44})(?:\/|$)/);
    if (m) return okSol(m[1]);
  }
  if (host === "jup.ag" || host === "www.jup.ag") {
    const m = path.match(/^\/portfolio\/([1-9A-HJ-NP-Za-km-z]{32,44})(?:\/|$)/);
    if (m) return okSol(m[1]);
  }

  // GMGN: Solana (/sol/address/<base58>) or EVM (/<evmChain>/address/<0x40>)
  if (onHost(host, "gmgn.ai")) {
    const solMatch = path.match(/^\/sol\/address\/(?:[A-Za-z0-9]+_)?([1-9A-HJ-NP-Za-km-z]{32,44})(?:\/|$)/);
    if (solMatch) return okSol(solMatch[1]);
    const evmMatch = path.match(/^\/([a-z0-9-]+)\/address\/(?:[A-Za-z0-9]+_)?(0x[0-9a-fA-F]{40})(?:\/|$)/i);
    if (evmMatch) {
      const chain = normalizeChainSlug(evmMatch[1]);
      return chain && isEvmChain(chain) ? okEvm(evmMatch[2], chain) : null;
    }
    return null;
  }

  // EVM explorers & portfolio pages
  if (host === "robinhoodchain.blockscout.com") {
    const m = path.match(/^\/address\/(0x[0-9a-fA-F]{40})(?:\/|$)/i);
    return m ? okEvm(m[1], "robinhood") : null;
  }
  if (onHost(host, "basescan.org") || host === "base.blockscout.com") {
    const m = path.match(/^\/address\/(0x[0-9a-fA-F]{40})(?:\/|$)/i);
    return m ? okEvm(m[1], "base") : null;
  }
  if (onHost(host, "bscscan.com")) {
    const m = path.match(/^\/address\/(0x[0-9a-fA-F]{40})(?:\/|$)/i);
    return m ? okEvm(m[1], "bsc") : null;
  }
  if (host === "explorer.arc.io") {
    const m = path.match(/^\/address\/(0x[0-9a-fA-F]{40})(?:\/|$)/i);
    return m ? okEvm(m[1], "arc") : null;
  }
  if (host === "elysium.kinetiq.xyz") {
    const m = path.match(/^\/address\/(0x[0-9a-fA-F]{40})(?:\/|$)/i);
    return m ? okEvm(m[1], "elysium") : null;
  }
  if (onHost(host, "uniswap.org")) {
    const m = path.match(/^\/portfolio\/(0x[0-9a-fA-F]{40})(?:\/|$)/i);
    if (!m) return null;
    const cParam = params.get("chain");
    if (cParam && (!normalizeChainSlug(cParam) || !isEvmChain(cParam))) return null;
    return okEvm(m[1], cParam || "all");
  }
  if (onHost(host, "debank.com")) {
    const m = path.match(/^\/profile\/(0x[0-9a-fA-F]{40})(?:\/|$)/i);
    return m ? okEvm(m[1], "all") : null;
  }

  return null;
}

export function extractWalletFromURL(href = window.location.href) {
  return extractWalletTargetFromURL(href)?.wallet ?? null;
}

/**
 * The username of a pump.fun profile page addressed by name (/profile/<username>), or null.
 * /profile/<wallet> is extractWalletTargetFromURL's; the wallet behind a name is only in the page.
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

const PUMP_PROFILE_HEADERS = [
  '[data-testid="profile-identity-column"]', // three-column layout (checked live, 21 Nov 2026)
  '[data-testid="profile-identity-band"]',   // layout before 21 Nov 2026
];

export function walletFromPumpProfile(doc, name) {
  if (!doc) return null;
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

// ── Unsupported chain detection ──

export function detectOtherChain(href = window.location.href, enabledChains = null) {
  const loc = parseUrl(href);
  if (!loc) return null;
  const host = loc.hostname.toLowerCase();
  const path = loc.pathname;
  const params = new URLSearchParams(loc.search);

  const checkChain = (raw) => {
    if (!raw) return null;
    const norm = normalizeAnyChain(raw);
    if (!norm) return String(raw).toLowerCase();
    if (enabledChains && !isChainEnabled(norm, enabledChains)) return norm;
    return null;
  };

  if (onHost(host, "dexscreener.com")) {
    const m = path.match(/^\/([a-z0-9-]+)\/[A-Za-z0-9]{20,}/i);
    return m ? checkChain(m[1]) : null;
  }
  if (onHost(host, "gmgn.ai") || onHost(host, "defined.fi") || onHost(host, "geckoterminal.com")) {
    const segs = path.split("/").filter(Boolean);
    const seg = (segs[0]?.toLowerCase() === "token" ? segs[1] : segs[0])?.toLowerCase();
    if (!seg) return null;
    if (UNSUPPORTED_CHAINS.has(seg)) return seg;
    const norm = normalizeAnyChain(seg);
    if (norm && enabledChains && !isChainEnabled(norm, enabledChains)) return norm;
    return null;
  }
  if (onHost(host, "fomo.family")) {
    const m = path.match(/^\/tokens\/([a-z0-9-]+)\//i);
    return m ? checkChain(m[1]) : null;
  }
  if (onHost(host, "dextools.io")) {
    const m = path.match(/\/app\/(?:[a-z]{2}\/)?([a-z0-9-]+)\/pair-explorer\//i);
    return m ? checkChain(m[1]) : null;
  }
  if (onHost(host, "axiom.trade") || onHost(host, "birdeye.so") || onHost(host, "birdeyeterminal.com") || onHost(host, "bullx.io")) {
    const firstSeg = path.split("/").filter(Boolean)[0]?.toLowerCase();
    if ((onHost(host, "birdeye.so") || onHost(host, "birdeyeterminal.com")) && firstSeg && firstSeg !== "token" && firstSeg !== "profile") {
      const fromSeg = checkChain(firstSeg);
      if (fromSeg) return fromSeg;
    }
    const c = params.get("chain") || params.get("chainId") || params.get("chain_id");
    return c ? checkChain(c) : null;
  }
  return null;
}

// ── Token extraction (all 6 chains + merged overlapping sites) ──

function solTokensFirst(list) {
  return list
    .filter(isValidSolanaAddress)
    .sort((a, b) => (TRUSTED_QUOTE_MINTS.has(a) ? 1 : 0) - (TRUSTED_QUOTE_MINTS.has(b) ? 1 : 0));
}

function evmTokensFirst(list, chainSlug) {
  return list
    .filter(isValidTargetAddress)
    .sort((a, b) => (isTrustedQuoteAddress(chainSlug, a) ? 1 : 0) - (isTrustedQuoteAddress(chainSlug, b) ? 1 : 0));
}

function addressInURLFallback(loc) {
  const decode = (s) => { try { return decodeURIComponent(s); } catch { return s; } };
  const segments = loc.pathname.split("/").filter(Boolean).map(decode);
  if (segments.some((s) => NOT_TOKEN_SEGMENT.test(s))) return null;

  let detectedChain = null;
  for (const s of segments.slice(0, 3)) {
    const low = s.toLowerCase();
    const supported = normalizeAnyChain(low);
    if (supported) {
      detectedChain = supported;
      break;
    }
    if (UNSUPPORTED_CHAINS.has(low)) return null;
  }

  const params = [...new URLSearchParams(loc.search)];
  for (const [k, v] of params) {
    if (/^(chain|chainid|chain_id|network)$/i.test(k) && v) {
      const supported = normalizeAnyChain(v);
      if (supported) detectedChain = supported;
      else if (UNSUPPORTED_CHAINS.has(v.toLowerCase()) || !/^(sol|solana)$/i.test(v)) return null;
    }
  }

  const places = [...segments, ...params.filter(([k]) => !NOT_TOKEN_PARAM.test(k)).map(([, v]) => v), loc.hash];

  if (!detectedChain || isEvmChain(detectedChain)) {
    for (const place of places) {
      for (const m of place.matchAll(EVM_WHOLE_RE)) {
        if (isValidTargetAddress(m[1])) {
          return { address: m[1], chain: detectedChain, kind: isV4PoolId(m[1]) ? "pair" : "unknown" };
        }
      }
    }
  }

  if (!detectedChain || isSolanaChain(detectedChain)) {
    for (const place of places) {
      for (const [m] of place.matchAll(SOL_WHOLE_RE)) {
        if (isValidSolanaAddress(m)) {
          return { address: m, chain: "solana", kind: "unknown" };
        }
      }
    }
  }

  return null;
}

// Internal multi-result extractor returning { addresses: string[], chain: string | null, kind: string } | null
function extractTokensFromURLInternal(href = window.location.href) {
  const loc = parseUrl(href);
  if (!loc) return null;
  const host = loc.hostname.toLowerCase();
  const path = loc.pathname;
  const params = new URLSearchParams(loc.search);
  const walletPath = path.split("/").some((s) => NOT_TOKEN_SEGMENT.test(s));

  const retSol = (addrs, kind = "unknown") => {
    const valid = [...new Set(addrs)].filter(isValidSolanaAddress);
    return valid.length ? { addresses: valid, chain: "solana", kind } : null;
  };
  const retEvm = (addrs, chain, kind = "unknown") => {
    const valid = [...new Set(addrs)].filter(isValidTargetAddress);
    if (!valid.length) return null;
    const normChain = chain ? normalizeChainSlug(chain) : null;
    if (chain && (!normChain || !isEvmChain(normChain))) return null;
    const first = valid[0];
    return { addresses: valid, chain: normChain, kind: isV4PoolId(first) ? "pair" : kind };
  };

  // 1. DexScreener: /<chain>/<addr>
  if (onHost(host, "dexscreener.com")) {
    const solMatch = path.match(/^\/solana\/([A-Za-z0-9]{32,44})(?![A-Za-z0-9])/);
    if (solMatch && !/^0x/i.test(solMatch[1]) && !IGNORE_ADDRESSES_LOWER.has(solMatch[1].toLowerCase())) {
      const addr = solMatch[1];
      return { addresses: [addr], chain: "solana", kind: isPublicKey(addr) ? "unknown" : "pair" };
    }
    const evmMatch = path.match(/^\/([a-z0-9-]+)\/(0x[0-9a-fA-F]{64}|0x[0-9a-fA-F]{40})(?:\/|$)/i);
    if (evmMatch) {
      const chain = normalizeChainSlug(evmMatch[1]);
      if (chain && isEvmChain(chain)) return retEvm([evmMatch[2]], chain, "unknown");
    }
    return null;
  }

  // 2. GMGN: /sol/token/(ref_)<sol> or /<evmChain>/token/(ref_)<0x40>
  if (onHost(host, "gmgn.ai")) {
    const solMatch = path.match(/\/sol\/token\/(?:[A-Za-z0-9]+_)?([A-Za-z0-9]{32,44})(?:[/?#]|$)/);
    if (solMatch) return retSol([solMatch[1]], "mint");
    const evmMatch = path.match(/^\/([a-z0-9-]+)\/token\/(?:[A-Za-z0-9]+_)?(0x[0-9a-fA-F]{40})(?:\/|$)/i);
    if (evmMatch) {
      const chain = normalizeChainSlug(evmMatch[1]);
      if (chain && isEvmChain(chain)) return retEvm([evmMatch[2]], chain, "token");
    }
    return null;
  }

  // 3. Axiom (multichain): /meme/<addr>, /t/<addr>, /token/<addr>?chain=...
  if (onHost(host, "axiom.trade")) {
    if (walletPath) return null;
    const cParam = params.get("chain") || params.get("chainId");
    const normChain = cParam ? normalizeAnyChain(cParam) : null;
    if (cParam && !normChain) return null;

    const evmMatch = path.match(/^\/(?:meme|t|token)\/(0x[0-9a-fA-F]{64}|0x[0-9a-fA-F]{40})(?:\/|$)/i);
    if (evmMatch && (!normChain || isEvmChain(normChain))) {
      return retEvm([evmMatch[1]], normChain, "unknown");
    }
    const solMatch = path.match(/\/(?:meme|t|token)\/([A-Za-z0-9]{32,44})(?![A-Za-z0-9])/);
    if (solMatch && (!normChain || isSolanaChain(normChain))) {
      return retSol([solMatch[1]], "unknown");
    }
    const fb = addressInURLFallback(loc);
    return fb ? { addresses: [fb.address], chain: fb.chain, kind: fb.kind } : null;
  }

  // 4. Fomo (multichain): /tokens/<chain>/<addr>
  if (onHost(host, "fomo.family")) {
    const solMatch = path.match(/^\/tokens\/solana\/([A-Za-z0-9]{32,44})(?:\/|$)/);
    if (solMatch) return retSol([solMatch[1]], "mint");
    const evmMatch = path.match(/^\/tokens\/([a-z0-9-]+)\/(0x[0-9a-fA-F]{40})(?:\/|$)/i);
    if (evmMatch) {
      const chain = normalizeChainSlug(evmMatch[1]);
      if (chain && isEvmChain(chain)) return retEvm([evmMatch[2]], chain, "token");
    }
    return null;
  }

  // 5. Pump.fun (Solana + EVM): /coins?/<addr>, /<evmChain>/coins?/<0x40>, /<solAddr>
  if (onHost(host, "pump.fun")) {
    if (walletPath) return null;
    const cParam = params.get("chain");
    const normParam = cParam ? normalizeAnyChain(cParam) : null;
    if (cParam && !normParam) return null;

    const evmMatch = path.match(/^\/(?:([a-z0-9-]+)\/)?(?:coins?\/)?(0x[0-9a-fA-F]{40})(?:\/|$)/i);
    if (evmMatch) {
      const seg = evmMatch[1] && !/^coins?$/i.test(evmMatch[1]) ? evmMatch[1] : null;
      const normSeg = seg ? normalizeChainSlug(seg) : null;
      if (seg && (!normSeg || !isEvmChain(normSeg))) return null;
      if (normParam && !isEvmChain(normParam)) return null;
      return retEvm([evmMatch[2]], normSeg || normParam, "token");
    }
    const solMatch = path.match(/^\/(?:coins?\/)?([A-Za-z0-9]{32,44})(?:\/|$)/);
    if (solMatch && (!normParam || isSolanaChain(normParam))) {
      return retSol([solMatch[1]], "mint");
    }
    return null;
  }

  // 6. Defined.fi: /sol/..., /token/sol/<sol>, /<evmChain>/...<0x>, /token/<evmChain>/<0x>
  if (onHost(host, "defined.fi")) {
    if (walletPath) return null;
    const evmMatch = path.match(/^\/(?:token\/)?([a-z0-9-]+)\/.*?(?<![0-9a-fA-F])(0x[0-9a-fA-F]{64}|0x[0-9a-fA-F]{40})(?![0-9a-fA-F])/i);
    if (evmMatch) {
      const chain = normalizeChainSlug(evmMatch[1]);
      if (chain && isEvmChain(chain)) return retEvm([evmMatch[2]], chain, "unknown");
    }
    const solMatch = path.match(/\/sol\/.*?(?<![A-Za-z0-9])([A-Za-z0-9]{32,44})(?![A-Za-z0-9])/);
    if (solMatch) return retSol([solMatch[1]], "unknown");
    return null;
  }

  // 7. Birdeye & Birdeye Terminal
  if (onHost(host, "birdeye.so") || onHost(host, "birdeyeterminal.com")) {
    if (walletPath) return null;
    const cParam = params.get("chain");
    const normParam = cParam ? normalizeAnyChain(cParam) : null;
    if (cParam && !normParam) return null;

    const evmMatch = path.match(/^\/(?:([a-z0-9-]+)\/)?token\/(?:([a-z0-9-]+)\/)?(0x[0-9a-fA-F]{40})(?:\/|$)/i);
    if (evmMatch) {
      const rawChain = evmMatch[1] || evmMatch[2] || cParam;
      const norm = rawChain ? normalizeAnyChain(rawChain) : null;
      if (rawChain && (!norm || !isEvmChain(norm))) return null;
      return retEvm([evmMatch[3]], norm, "token");
    }

    const solTokenMatch = path.match(/^\/(?:solana\/)?token\/(?:[^/]+\/)?([A-Za-z0-9]{32,44})(?:\/|$)/);
    if (solTokenMatch && (!normParam || isSolanaChain(normParam))) {
      return retSol([solTokenMatch[1]], "mint");
    }
    // e.g. birdeyeterminal.com/solana/supercharts/<mint>
    const solChartMatch = path.match(/^\/solana\/(?:supercharts|charts?)\/([A-Za-z0-9]{32,44})(?:\/|$)/);
    if (solChartMatch && (!normParam || isSolanaChain(normParam))) {
      return retSol([solChartMatch[1]], "unknown");
    }
    return null;
  }

  // 8. DEXTools: /app/(<lang>/)<chain>/pair-explorer/<pair>
  if (onHost(host, "dextools.io")) {
    const solMatch = path.match(/\/solana\/pair-explorer\/([A-Za-z0-9]{32,44})(?:\/|$)/);
    if (solMatch) return retSol([solMatch[1]], "unknown");
    const evmMatch = path.match(/\/([a-z0-9-]+)\/pair-explorer\/(0x[0-9a-fA-F]{64}|0x[0-9a-fA-F]{40})(?:\/|$)/i);
    if (evmMatch) {
      const chain = normalizeChainSlug(evmMatch[1]);
      if (chain && isEvmChain(chain)) return retEvm([evmMatch[2]], chain, "pair");
    }
    return null;
  }

  // 9. BullX (Solana 1399811149 + EVM chainIds 8453/56/4663/5042/99901)
  if (onHost(host, "bullx.io")) {
    if (walletPath) return null;
    const cParam = params.get("chainId") || params.get("chain");
    const normChain = cParam ? normalizeAnyChain(cParam) : null;
    if (cParam && !normChain) return null;

    const qAddr = params.get("address") || params.get("token");
    if (qAddr) {
      if (isValidTargetAddress(qAddr) && (!normChain || isEvmChain(normChain))) {
        return retEvm([qAddr], normChain, "unknown");
      }
      if (isValidSolanaAddress(qAddr) && (!normChain || isSolanaChain(normChain))) {
        return retSol([qAddr], "unknown");
      }
    }
    const evmMatch = path.match(/\/(0x[0-9a-fA-F]{64}|0x[0-9a-fA-F]{40})(?:\/|$)/i);
    if (evmMatch && (!normChain || isEvmChain(normChain))) {
      return retEvm([evmMatch[1]], normChain, "unknown");
    }
    const solMatch = path.match(/\/([A-Za-z0-9]{32,44})(?![A-Za-z0-9])/);
    if (solMatch && (!normChain || isSolanaChain(normChain))) {
      return retSol([solMatch[1]], "unknown");
    }
    return null;
  }

  // 10. Photon (Solana + Base + BNB subdomains & photon.trade)
  if (onHost(host, "tinyastro.io") || onHost(host, "photon.trade")) {
    if (walletPath) return null;
    if (onHost(host, "photon-sol.tinyastro.io")) {
      const solMatch = path.match(/\/([A-Za-z0-9]{32,44})(?![A-Za-z0-9])/);
      return solMatch ? retSol([solMatch[1]], "unknown") : null;
    }
    const hostChain = host.startsWith("photon-base.") ? "base"
      : (host.startsWith("photon-bnb.") || host.startsWith("photon-bsc.")) ? "bsc"
      : null;
    const pathChain = path.match(/^\/([a-z0-9-]+)\//i)?.[1];
    const chain = hostChain || (pathChain ? normalizeAnyChain(pathChain) : null);
    if (!hostChain && pathChain && UNSUPPORTED_CHAINS.has(pathChain.toLowerCase())) return null;
    const evmMatch = path.match(/\/(0x[0-9a-fA-F]{64}|0x[0-9a-fA-F]{40})(?:\/|$)/i);
    if (evmMatch && (!chain || isEvmChain(chain))) return retEvm([evmMatch[1]], chain, "unknown");
    const solMatch = path.match(/\/([A-Za-z0-9]{32,44})(?![A-Za-z0-9])/);
    if (solMatch && (!chain || isSolanaChain(chain))) return retSol([solMatch[1]], "unknown");
    return null;
  }

  // 11. Solscan (Solana)
  if (onHost(host, "solscan.io")) {
    const m = path.match(/\/token\/([A-Za-z0-9]{32,44})(?![A-Za-z0-9])/);
    return m ? retSol([m[1]], "mint") : null;
  }

  // 12. Raydium (Solana)
  if (onHost(host, "raydium.io")) {
    const swap = solTokensFirst(["outputMint", "inputMint"].map((k) => params.get(k) || ""));
    if (swap.length) return { addresses: swap, chain: "solana", kind: "unknown" };
    const m = !walletPath && path.match(/\/([A-Za-z0-9]{32,44})(?![A-Za-z0-9])/);
    return m ? retSol([m[1]], "unknown") : null;
  }

  // 13. Titan Exchange (Solana)
  if (onHost(host, "titan.exchange")) {
    const found = new Set();
    for (const [k, v] of params) {
      for (const part of `${k}-${v}`.split("-")) if (isValidSolanaAddress(part)) found.add(part);
    }
    const sorted = solTokensFirst([...found]);
    return sorted.length ? { addresses: sorted, chain: "solana", kind: "mint" } : null;
  }

  // 14. Jupiter (Solana)
  if (onHost(host, "jup.ag")) {
    const found = new Set();
    if (host === "jup.ag" || host === "www.jup.ag") {
      for (const key of ["buy", "outputMint", "sell", "inputMint"]) {
        const val = params.get(key);
        if (val && isValidSolanaAddress(val)) found.add(val);
      }
      const swap = path.match(/^\/swap\/([^/-]+)-([^/-]+)/);
      if (swap) [swap[1], swap[2]].forEach((v) => { if (isValidSolanaAddress(v)) found.add(v); });
      const tok = path.match(/^\/tokens\/([A-Za-z0-9]{32,44})/);
      if (tok && isValidSolanaAddress(tok[1])) found.add(tok[1]);
    }
    const sorted = solTokensFirst([...found]);
    return sorted.length ? { addresses: sorted, chain: "solana", kind: "mint" } : null;
  }

  // 15. EVM explorers
  if (host === "robinhoodchain.blockscout.com") {
    const m = path.match(/^\/token\/(0x[0-9a-fA-F]{40})(?:\/|$)/i);
    return m ? retEvm([m[1]], "robinhood", "token") : null;
  }
  if (onHost(host, "basescan.org") || host === "base.blockscout.com") {
    const m = path.match(/^\/token\/(0x[0-9a-fA-F]{40})(?:\/|$)/i);
    return m ? retEvm([m[1]], "base", "token") : null;
  }
  if (onHost(host, "bscscan.com")) {
    const m = path.match(/^\/token\/(0x[0-9a-fA-F]{40})(?:\/|$)/i);
    return m ? retEvm([m[1]], "bsc", "token") : null;
  }
  if (host === "explorer.arc.io") {
    const m = path.match(/^\/token\/(0x[0-9a-fA-F]{40})(?:\/|$)/i);
    return m ? retEvm([m[1]], "arc", "token") : null;
  }
  if (host === "elysium.kinetiq.xyz") {
    const m = path.match(/^\/token\/(0x[0-9a-fA-F]{40})(?:\/|$)/i);
    return m ? retEvm([m[1]], "elysium", "token") : null;
  }

  // 16. GeckoTerminal (all 6 chains)
  if (onHost(host, "geckoterminal.com")) {
    const solMatch = path.match(/^\/solana\/(pools|tokens)\/([A-Za-z0-9]{32,44})(?:\/|$)/i);
    if (solMatch) return retSol([solMatch[2]], solMatch[1].toLowerCase() === "tokens" ? "mint" : "pair");
    const evmMatch = path.match(/^\/([a-z0-9-]+)\/(pools|tokens)\/(0x[0-9a-fA-F]{64}|0x[0-9a-fA-F]{40})(?:\/|$)/i);
    if (evmMatch) {
      const chain = normalizeChainSlug(evmMatch[1]);
      if (chain && isEvmChain(chain)) return retEvm([evmMatch[3]], chain, evmMatch[2].toLowerCase() === "tokens" ? "token" : "pair");
    }
    return null;
  }

  // 17. Uniswap Web App
  if (onHost(host, "uniswap.org")) {
    const exp = path.match(/^\/explore\/(tokens|pools)\/([a-z0-9-]+)\/(0x[0-9a-fA-F]{64}|0x[0-9a-fA-F]{40})(?:\/|$)/i);
    if (exp) {
      const chain = normalizeChainSlug(exp[2]);
      return chain && isEvmChain(chain) ? retEvm([exp[3]], chain, exp[1] === "tokens" ? "token" : "pair") : null;
    }
    const cParam = params.get("chain");
    const chain = normalizeChainSlug(cParam);
    if (chain && isEvmChain(chain)) {
      const candidates = evmTokensFirst([params.get("outputCurrency"), params.get("inputCurrency")].filter(Boolean), chain);
      if (candidates.length) return retEvm(candidates, chain, "token");
    }
    return null;
  }

  // 18. Generic fallback (toolbar-click injection on arbitrary sites)
  const fallback = addressInURLFallback(loc);
  return fallback ? { addresses: [fallback.address], chain: fallback.chain, kind: fallback.kind } : null;
}

export function extractTokenFromURL(href = window.location.href) {
  const hit = extractTokensFromURLInternal(href);
  return hit ? { address: hit.addresses[0], chain: hit.chain, kind: hit.kind } : null;
}

export function extractAddressesFromURL(href = window.location.href) {
  const hit = extractTokensFromURLInternal(href);
  return hit ? hit.addresses : [];
}

export function detectAddressKindFromURL(addr, href = window.location.href) {
  const hit = extractTokensFromURLInternal(href);
  if (hit && hit.addresses.some((a) => a.toLowerCase() === String(addr || "").toLowerCase())) {
    return hit.kind;
  }
  if (isV4PoolId(addr)) return "pair";
  return "unknown";
}

/**
 * Unified page target router:
 * - { type: "wallet", wallet, chain, chainKind: "sol" | "evm" }
 * - { type: "token", address, chain, kind, chainKind: "sol" | "evm" }
 * - { type: "unsupported", chain, disabled }
 * - { type: "none" }
 * Respects `enabledChains`: disabled chains are treated like unsupported ones.
 */
export function detectPageTarget(href = window.location.href, { enabledChains = null, doc = null } = {}) {
  const anyEvmEnabled = !enabledChains || EVM_CHAIN_SLUGS.some((slug) => isChainEnabled(slug, enabledChains));

  // 1. Wallet / profile pages (URL first, then pump.fun named profile DOM if doc is provided)
  const walletTarget = extractWalletTargetFromURL(href);
  if (walletTarget) {
    if (walletTarget.chain === "all") {
      if (!anyEvmEnabled) return { type: "unsupported", chain: "evm", disabled: true };
      return { type: "wallet", ...walletTarget };
    }
    if (enabledChains && !isChainEnabled(walletTarget.chain, enabledChains)) {
      return { type: "unsupported", chain: walletTarget.chain, disabled: true };
    }
    return { type: "wallet", ...walletTarget };
  }

  const profileName = pumpProfileName(href);
  if (profileName) {
    if (enabledChains && !isChainEnabled("solana", enabledChains)) {
      return { type: "unsupported", chain: "solana", disabled: true };
    }
    const wallet = doc ? walletFromPumpProfile(doc, profileName) : null;
    if (wallet) return { type: "wallet", wallet, chain: "solana", chainKind: "sol" };
    return { type: "none" };
  }

  // 2. Token / pair pages
  const tokenHit = extractTokenFromURL(href);
  if (tokenHit) {
    const chainObj = tokenHit.chain ? getChain(tokenHit.chain) : null;
    const chainKind = chainObj ? chainObj.kind : (isPoolIdentifier(tokenHit.address) ? "evm" : "sol");
    if (tokenHit.chain) {
      if (enabledChains && !isChainEnabled(tokenHit.chain, enabledChains)) {
        return { type: "unsupported", chain: tokenHit.chain, disabled: true };
      }
    } else if (chainKind === "evm" && !anyEvmEnabled) {
      return { type: "unsupported", chain: "evm", disabled: true };
    } else if (chainKind === "sol" && enabledChains && !isChainEnabled("solana", enabledChains)) {
      return { type: "unsupported", chain: "solana", disabled: true };
    }
    return {
      type: "token",
      address: tokenHit.address,
      chain: tokenHit.chain,
      kind: tokenHit.kind,
      chainKind,
    };
  }

  // 3. Explicit unsupported (or disabled) chain URL
  const other = detectOtherChain(href, enabledChains);
  if (other) {
    const norm = normalizeChainSlug(other);
    const disabled = !!(norm && enabledChains && !isChainEnabled(norm, enabledChains));
    return { type: "unsupported", chain: other, disabled };
  }

  return { type: "none" };
}
