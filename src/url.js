/* ──────────────────────────────────────────────────────────────
   MetAgent — URL → token address
   Reads the Solana mint or pair address from a trading site's URL,
   says whether it is a mint or a pair, and spots non-Solana pages.
   ────────────────────────────────────────────────────────────── */

var MetAgent = window.MetAgent = window.MetAgent || {};

MetAgent.isValidSolanaAddress = function(addr) {
  if (!addr || addr.length < 32 || addr.length > 44) return false;
  if (MetAgent.IGNORE_ADDRESSES && MetAgent.IGNORE_ADDRESSES.has(addr)) return false;
  if (!/^[1-9A-HJ-NP-Za-km-z]+$/.test(addr)) return false;
  if (!/[a-zA-Z]/.test(addr)) return false;
  return true;
};

// On DexScreener, /<chain>/<address> for a non-Solana chain: returns the chain id (e.g. "bsc"), else null.
// `href` defaults to the current page; scan() passes the Navigation API destination before the URL changes
MetAgent.detectOtherChain = function(href = window.location.href) {
  const loc = new URL(href);
  if (!loc.hostname.includes("dexscreener.com")) return null;
  const m = loc.pathname.match(/^\/([a-z0-9-]+)\/[A-Za-z0-9]{20,}/);
  return m && m[1] !== "solana" ? m[1] : null;
};

MetAgent.extractAddressesFromURL = function(href = window.location.href) {
  const loc = new URL(href);
  const url = loc.href;
  const hostname = loc.hostname;
  const pathname = loc.pathname;
  const addresses = new Set();
  const isValid = MetAgent.isValidSolanaAddress;

  if (hostname.includes("dexscreener.com")) {
    const match = pathname.match(/\/solana\/([A-Za-z0-9]{32,44})/);
    // DexScreener lowercases pair addresses in URLs, so the result can contain
    // characters outside base58 (l, o, i, 0). The background resolves the real address.
    if (match && !MetAgent.IGNORE_ADDRESSES?.has(match[1])) return [match[1]];
    // Only /solana/<address> counts; skip the URL fallback so other chains (/bsc/0x…) aren't scanned.
    return [];
  } else if (hostname.includes("birdeye.so")) {
    const match = pathname.match(/\/token\/([A-Za-z0-9]{32,44})/);
    const params = new URLSearchParams(loc.search);
    const chain = params.get("chain");
    if (match && (!chain || chain === "solana")) addresses.add(match[1]);
  } else if (hostname.includes("gmgn.ai")) {
    const match = pathname.match(/\/sol\/token\/([A-Za-z0-9]{32,44})/);
    if (match) addresses.add(match[1]);
  } else if (hostname.includes("axiom.trade")) {
    const match = pathname.match(/\/t\/([A-Za-z0-9]{32,44})/);
    if (match) addresses.add(match[1]);
  } else if (hostname.includes("bullx.io")) {
    const match = pathname.match(/\/([A-Za-z0-9]{32,44})/);
    const params = new URLSearchParams(loc.search);
    const chain = params.get("chainId");
    if (match && (!chain || chain === "1399811149")) addresses.add(match[1]);
  } else if (hostname.includes("photon-sol")) {
    const match = pathname.match(/\/([A-Za-z0-9]{32,44})/);
    if (match) addresses.add(match[1]);
  } else if (hostname.includes("pump.fun")) {
    // Only /<mint> or /coin(s)/<mint> are token pages. /profile/<wallet>, /board etc. are not,
    // and the generic URL scan below must not pick up the wallet address, so return early.
    const match = pathname.match(/^\/(?:coins?\/)?([A-Za-z0-9]{32,44})(?:\/|$)/);
    return match && isValid(match[1]) ? [match[1]] : [];
  } else if (hostname.includes("solscan.io")) {
    const match = pathname.match(/\/token\/([A-Za-z0-9]{32,44})/);
    if (match) addresses.add(match[1]);
  } else if (hostname.includes("defined.fi")) {
    const match = pathname.match(/\/sol\/.*?([A-Za-z0-9]{32,44})/);
    if (match) addresses.add(match[1]);
  } else if (hostname.includes("raydium.io")) {
    const match = pathname.match(/\/([A-Za-z0-9]{32,44})/);
    if (match) addresses.add(match[1]);
  } else if (hostname.includes("fomo.family")) {
    // /tokens/solana/<mint>; the referral (?r=...) is ignored. Return early so the
    // generic URL scan can't pick up anything else.
    const match = pathname.match(/^\/tokens\/solana\/([A-Za-z0-9]{32,44})(?:\/|$)/);
    return match && isValid(match[1]) ? [match[1]] : [];
  } else if (hostname.includes("titan.exchange")) {
    // /pro?type=1&<inputMint>-<outputMint>: the pair is a bare query key (no "=value"),
    // joined by "-" (base58 has no "-"). Take every valid address among keys, values and
    // their "-" parts. SOL is dropped by the ignore list; other quote assets (USDC, …) are sorted last below.
    for (const [k, v] of new URLSearchParams(loc.search)) {
      for (const part of `${k}-${v}`.split("-")) if (isValid(part)) addresses.add(part);
    }
    // Real tokens first: Titan keeps a quote asset (USDC) on one side, so [0] must be the other
    const quotes = MetAgent.TRUSTED_QUOTE_MINTS;
    return [...addresses].sort((a, b) => (quotes?.has(a) ? 1 : 0) - (quotes?.has(b) ? 1 : 0));
  } else if (hostname.includes("jup.ag")) {
    // Only the trading app (jup.ag, www.jup.ag) shows tokens. Other subdomains
    // (community., station., ...) have nothing to do with a token and must not
    // fall through to the generic URL scan below.
    if (hostname === "jup.ag" || hostname === "www.jup.ag") {
      const params = new URLSearchParams(loc.search);
      ["inputMint", "outputMint"].forEach((key) => {
        const val = params.get(key);
        if (val && isValid(val)) addresses.add(val);
      });
      // /swap/SOL-<mint> and /tokens/<mint>
      const swap = pathname.match(/^\/swap\/([^/-]+)-([^/-]+)/);
      if (swap) [swap[1], swap[2]].forEach((v) => { if (isValid(v)) addresses.add(v); });
      const tok = pathname.match(/^\/tokens\/([A-Za-z0-9]{32,44})/);
      if (tok && isValid(tok[1])) addresses.add(tok[1]);
    }
    return [...addresses].filter(isValid);
  } else if (hostname.includes("dextools.io")) {
    // /app/(<lang>/)solana/pair-explorer/<pair>; other chains have no Meteora pools
    const match = pathname.match(/\/solana\/pair-explorer\/([A-Za-z0-9]{32,44})(?:\/|$)/);
    if (match) addresses.add(match[1]);
  } else {
    // Any other site (opened with the toolbar icon): the first Solana-looking address in the URL.
    // Known sites above never get here: their wallet, profile and other-chain pages must show "No token".
    for (const m of url.match(MetAgent.SOL_ADDR_RE) || []) {
      if (isValid(m)) {
        addresses.add(m);
        break;
      }
    }
  }

  return [...addresses].filter(isValid);
};

/**
 * Infers whether the extracted URL address is guaranteed to be a token mint ("mint"),
 * guaranteed to be a DEX pair ("pair"), or ambiguous ("unknown").
 * Used to skip redundant Round-1 lookups and start Solana RPC mint checks at t=0ms.
 */
MetAgent.detectAddressKindFromURL = function(addr, href = window.location.href) {
  const loc = new URL(href);
  const hostname = loc.hostname;
  const pathname = loc.pathname;

  if (hostname.includes("dexscreener.com")) {
    if (/\/solana\/[A-Za-z0-9]{32,44}/.test(pathname)) {
      if (addr && !MetAgent.solana.isPublicKey(addr)) {
        return "pair";
      }
    }
    return "unknown";
  }
  if (hostname.includes("birdeye.so") && /\/token\/[A-Za-z0-9]{32,44}/.test(pathname)) return "mint";
  if (hostname.includes("gmgn.ai") && /\/sol\/token\/[A-Za-z0-9]{32,44}/.test(pathname)) return "mint";
  if (hostname.includes("pump.fun")) return "mint";
  if (hostname.includes("solscan.io") && /\/token\/[A-Za-z0-9]{32,44}/.test(pathname)) return "mint";
  if (hostname.includes("jup.ag")) return "mint";
  if (hostname.includes("fomo.family") || hostname.includes("titan.exchange")) return "mint";
  return "unknown";
};
