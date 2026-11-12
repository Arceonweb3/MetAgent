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
  const hostname = loc.hostname;
  const pathname = loc.pathname;
  const addresses = new Set();
  const isValid = MetAgent.isValidSolanaAddress;
  const params = new URLSearchParams(loc.search);
  // Swap pages name two tokens: the real token first, quote assets (USDC, …) last, so [0] is what gets scanned
  const tokensFirst = (list) => list.filter(isValid)
    .sort((a, b) => (MetAgent.TRUSTED_QUOTE_MINTS?.has(a) ? 1 : 0) - (MetAgent.TRUSTED_QUOTE_MINTS?.has(b) ? 1 : 0));

  if (hostname.includes("dexscreener.com")) {
    const match = pathname.match(/\/solana\/([A-Za-z0-9]{32,44})/);
    // DexScreener lowercases pair addresses in URLs, so the result can contain
    // characters outside base58 (l, o, i, 0). The background resolves the real address.
    if (match && !MetAgent.IGNORE_ADDRESSES?.has(match[1])) return [match[1]];
    // Only /solana/<address> counts; skip the URL fallback so other chains (/bsc/0x…) aren't scanned.
    return [];
  } else if (hostname.includes("birdeye.so") || hostname.includes("birdeyeterminal.com")) {
    // birdeye.so now redirects to birdeyeterminal.com: /solana/token/<mint> (older: /token/<mint>?chain=solana)
    const match = pathname.match(/\/token\/([A-Za-z0-9]{32,44})/);
    const params = new URLSearchParams(loc.search);
    const chain = params.get("chain");
    if (match && (!chain || chain === "solana")) addresses.add(match[1]);
  } else if (hostname.includes("gmgn.ai")) {
    // /sol/token/<mint>, also with a referral prefix: /sol/token/solscan_<mint>
    const match = pathname.match(/\/sol\/token\/(?:[A-Za-z0-9]+_)?([A-Za-z0-9]{32,44})(?:[/?#]|$)/);
    if (match) addresses.add(match[1]);
  } else if (hostname.includes("axiom.trade")) {
    // /t/<mint> and /token/<mint>?chain=sol (other URL shapes go through the fallback below)
    const match = pathname.match(/\/(?:t|token)\/([A-Za-z0-9]{32,44})/);
    const chain = new URLSearchParams(loc.search).get("chain");
    if (match && (!chain || chain === "sol")) addresses.add(match[1]);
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
    // /swap/?inputMint=sol&outputMint=<mint> (checked 12 Nov 2026); other pages: an address in the path
    const swap = tokensFirst(["outputMint", "inputMint"].map((k) => params.get(k) || ""));
    if (swap.length) return swap;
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
    for (const [k, v] of params) {
      for (const part of `${k}-${v}`.split("-")) if (isValid(part)) addresses.add(part);
    }
    // Titan keeps a quote asset (USDC) on one side, so [0] must be the other
    return tokensFirst([...addresses]);
  } else if (hostname.includes("jup.ag")) {
    // Only the trading app (jup.ag, www.jup.ag) shows tokens. Other subdomains
    // (community., station., ...) have nothing to do with a token and must not
    // fall through to the generic URL scan below.
    if (hostname === "jup.ag" || hostname === "www.jup.ag") {
      // ?sell=<mint>&buy=<mint> (the swap page, checked 12 Nov 2026) and the older ?inputMint=&outputMint=
      for (const key of ["buy", "outputMint", "sell", "inputMint"]) {
        const val = params.get(key);
        if (val && isValid(val)) addresses.add(val);
      }
      // /swap/SOL-<mint> and /tokens/<mint>
      const swap = pathname.match(/^\/swap\/([^/-]+)-([^/-]+)/);
      if (swap) [swap[1], swap[2]].forEach((v) => { if (isValid(v)) addresses.add(v); });
      const tok = pathname.match(/^\/tokens\/([A-Za-z0-9]{32,44})/);
      if (tok && isValid(tok[1])) addresses.add(tok[1]);
    }
    return tokensFirst([...addresses]);
  } else if (hostname.includes("dextools.io")) {
    // /app/(<lang>/)solana/pair-explorer/<pair>; other chains have no Meteora pools
    const match = pathname.match(/\/solana\/pair-explorer\/([A-Za-z0-9]{32,44})(?:\/|$)/);
    if (match) addresses.add(match[1]);
  }

  // No site rule matched: a URL shape the rules above don't know (sites change them, and add
  // referral prefixes or query forms), or any other site opened with the toolbar icon.
  const valid = [...addresses].filter(isValid);
  if (valid.length) return valid;
  const fallback = MetAgent.addressInURLFallback(loc);
  return fallback ? [fallback] : [];
};

/**
 * The first whole Solana address in a URL's path, query values or hash, or null when the URL is
 * clearly not a Solana token page: a wallet / profile page, or another chain. "Whole" means not glued
 * to other letters or digits, so the "x…" part of an EVM address (0x…) never counts, while a referral
 * prefix like "code_<mint>" still does.
 */
MetAgent.addressInURLFallback = (function() {
  const WHOLE_ADDRESS = /(?<![A-Za-z0-9])[1-9A-HJ-NP-Za-km-z]{32,44}(?![A-Za-z0-9])/g;
  // Path segments of wallet, account and profile pages (the address there is a wallet, not a token)
  const NOT_TOKEN_SEGMENT = /^(address|addresses|account|accounts|portfolio|profile|profiles|wallet|wallets|tracker|user|users|holder|holders|trader|traders|maker|makers)$/i;
  // Query parameters that hold a wallet or a referral, never the token
  const NOT_TOKEN_PARAM = /^(wallet|wallets|owner|account|user|maker|trader|holder|ref|referral|r)$/i;
  // Chain names in a path (near its start) or a chain= parameter that mean "not Solana"
  const OTHER_CHAINS = new Set(["eth", "ethereum", "bsc", "bnb", "base", "arbitrum", "arb", "polygon", "matic",
    "avax", "avalanche", "optimism", "blast", "tron", "trx", "sui", "ton", "aptos", "linea", "zksync", "scroll",
    "mantle", "sonic", "hype", "hyperliquid", "robinhood", "ink", "abstract", "unichain", "berachain", "monad",
    "cronos", "fantom", "celo", "near", "bitcoin", "btc"]);
  const SOLANA_CHAIN = /^(sol|solana|1399811149)$/i;

  return function(loc) {
    const decode = (s) => { try { return decodeURIComponent(s); } catch { return s; } };
    const segments = loc.pathname.split("/").filter(Boolean).map(decode);
    if (segments.some((s) => NOT_TOKEN_SEGMENT.test(s))) return null;
    if (segments.slice(0, 3).some((s) => OTHER_CHAINS.has(s.toLowerCase()))) return null;
    const params = [...new URLSearchParams(loc.search)];
    if (params.some(([k, v]) => /^(chain|chainid|chain_id|network)$/i.test(k) && v && !SOLANA_CHAIN.test(v))) return null;

    const places = [...segments, ...params.filter(([k]) => !NOT_TOKEN_PARAM.test(k)).map(([, v]) => v), loc.hash];
    for (const place of places) {
      for (const [m] of place.matchAll(WHOLE_ADDRESS)) if (MetAgent.isValidSolanaAddress(m)) return m;
    }
    return null;
  };
})();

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
  if ((hostname.includes("birdeye.so") || hostname.includes("birdeyeterminal.com")) && /\/token\/[A-Za-z0-9]{32,44}/.test(pathname)) return "mint";
  if (hostname.includes("gmgn.ai") && /\/sol\/token\/[A-Za-z0-9]{32,44}/.test(pathname)) return "mint";
  if (hostname.includes("pump.fun")) return "mint";
  if (hostname.includes("solscan.io") && /\/token\/[A-Za-z0-9]{32,44}/.test(pathname)) return "mint";
  if (hostname.includes("jup.ag")) return "mint";
  if (hostname.includes("fomo.family") || hostname.includes("titan.exchange")) return "mint";
  return "unknown";
};
