/* ──────────────────────────────────────────────────────────────
   MetAgent — EVM Anti-Rug Evaluator (GoPlus + On-Chain Fallback)
   Pure, stateless Stage 1 EVM token safety engine powered by
   GoPlus Security public API with direct EVM RPC bytecode / proxy /
   owner / paused fallback for unindexed chains (Arc, Elysium) or
   outages. Keep free of DOM and window-only globals.
   ────────────────────────────────────────────────────────────── */

import { INSTITUTIONAL_TOKENS_LOWER } from "../chains.js";
import { RUG_THRESHOLDS, computeMaturity } from "./thresholds.js";

export const NO_SECURITY_DATA = Object.freeze({
  checked: false,
  source: null, // "goplus" | "onchain-fallback" | null
  apiFailed: false,
  chainUnsupported: false,
  notIndexed: false,
  isHoneypot: false,
  cannotBuy: false,
  cannotSellAll: false,
  buyTaxPct: null,
  sellTaxPct: null,
  taxModifiable: false,
  isBlacklisted: false,
  transferPausable: false,
  isPausedNow: false,
  isMintable: false,
  isProxy: false,
  isOpenSource: null,
  hiddenOwner: false,
  canTakeBackOwnership: false,
  selfdestruct: false,
  holderCount: null,
  ownerAddress: null,
  ownerRenounced: false,
  dexFees: null, // plain object { pairLower: feePct }
});

const RENOUNCED_OWNERS = new Set([
  "0x0000000000000000000000000000000000000000",
  "0x000000000000000000000000000000000000dead",
  "0x0000000000000000000000000000000000000001",
]);

const isFlagOn = (v) => v === "1" || v === 1 || v === true;
const parseTaxPct = (v) => {
  if (v == null || v === "") return null;
  const n = Number(v);
  if (!Number.isFinite(n) || n < 0) return null;
  // GoPlus returns taxes as fractions (e.g. "0.05" = 5%, "1" = 100%)
  return Math.round(n * 10000) / 100;
};

/**
 * Parses one token entry from GoPlus `GET /api/v1/token_security/{chainId}?contract_addresses={addr}`.
 * Also extracts `dex[].pool_fee` as a backup fee-tier source when RPC is slow.
 */
export function parseGoPlusSecurity(entry) {
  if (!entry || typeof entry !== "object") return { ...NO_SECURITY_DATA };

  const holdersNum = entry.holder_count != null && entry.holder_count !== ""
    ? Math.max(0, Math.round(Number(entry.holder_count)))
    : null;

  /** @type {Record<string, number>} */
  const dexFees = {};
  if (Array.isArray(entry.dex)) {
    for (const d of entry.dex) {
      const pair = typeof d?.pair === "string" ? d.pair.toLowerCase() : "";
      const feeFrac = Number(d?.pool_fee);
      if (pair && Number.isFinite(feeFrac) && feeFrac > 0 && feeFrac <= 0.25) {
        dexFees[pair] = Number((feeFrac * 100).toFixed(4));
      }
    }
  }

  const ownerAddress = typeof entry.owner_address === "string" && entry.owner_address ? entry.owner_address : null;

  return {
    checked: true,
    source: "goplus",
    apiFailed: false,
    chainUnsupported: false,
    notIndexed: false,
    isHoneypot: isFlagOn(entry.is_honeypot),
    cannotBuy: isFlagOn(entry.cannot_buy),
    cannotSellAll: isFlagOn(entry.cannot_sell_all),
    buyTaxPct: parseTaxPct(entry.buy_tax),
    sellTaxPct: parseTaxPct(entry.sell_tax),
    taxModifiable: isFlagOn(entry.slippage_modifiable),
    isBlacklisted: isFlagOn(entry.is_blacklisted),
    transferPausable: isFlagOn(entry.transfer_pausable),
    isPausedNow: false,
    isMintable: isFlagOn(entry.is_mintable),
    isProxy: isFlagOn(entry.is_proxy),
    isOpenSource: entry.is_open_source === "1" ? true : entry.is_open_source === "0" ? false : null,
    hiddenOwner: isFlagOn(entry.hidden_owner),
    canTakeBackOwnership: isFlagOn(entry.can_take_back_ownership),
    selfdestruct: isFlagOn(entry.selfdestruct),
    holderCount: Number.isFinite(holdersNum) ? holdersNum : null,
    ownerAddress,
    ownerRenounced: !!(ownerAddress && RENOUNCED_OWNERS.has(ownerAddress.toLowerCase())),
    dexFees: Object.keys(dexFees).length ? dexFees : null,
  };
}

/**
 * Builds a direct on-chain RPC heuristic safety audit when GoPlus is unavailable or
 * does not index the chain yet (e.g. Arc 5042, Elysium 99901).
 * @param {{ bytecode?: any, isProxySlot?: boolean, ownerAddress?: string | null, isPausedNow?: boolean, chainUnsupported?: boolean, apiFailed?: boolean, notIndexed?: boolean }} input
 */
export function buildOnChainFallbackSecurity(input = {}) {
  const bc = input.bytecode || {};
  if (!bc.hasCode) {
    return {
      ...NO_SECURITY_DATA,
      chainUnsupported: !!input.chainUnsupported,
      apiFailed: !!input.apiFailed,
      notIndexed: !!input.notIndexed,
    };
  }
  const ownerLow = typeof input.ownerAddress === "string" ? input.ownerAddress.toLowerCase() : null;
  const ownerRenounced = !!(ownerLow && RENOUNCED_OWNERS.has(ownerLow));
  return {
    ...NO_SECURITY_DATA,
    checked: true,
    source: "onchain-fallback",
    chainUnsupported: !!input.chainUnsupported,
    apiFailed: !!input.apiFailed,
    notIndexed: !!input.notIndexed,
    isProxy: !!(input.isProxySlot || bc.isMinimalProxy),
    selfdestruct: !!bc.selfdestruct,
    transferPausable: !!(input.isPausedNow || bc.transferPausable),
    isPausedNow: !!input.isPausedNow,
    isBlacklisted: !!bc.isBlacklisted,
    isMintable: !!bc.isMintable,
    taxModifiable: !!bc.taxModifiable,
    ownerAddress: ownerLow && !ownerRenounced ? ownerLow : null,
    ownerRenounced,
  };
}

/**
 * Evaluates Stage 1 EVM Anti-Rug & Market Quality checks for a token.
 */
export function evaluateEvmRugRisk(input = {}) {
  const T = RUG_THRESHOLDS;
  const address = String(input.address || input.mint || "").toLowerCase();
  const sec = input.security || null;
  const checked = !!(sec && sec.checked);
  const apiFailed = !!(sec && sec.apiFailed);
  const isInstitutional = INSTITUTIONAL_TOKENS_LOWER.has(address);

  const { holders, fdvUsd, ageHours, isAccelerated, effectiveMinAgeHours } = computeMaturity(input, sec?.holderCount);

  const hardFlags = [];
  const cautionFlags = [];
  const infoFlags = [];

  const isFallback = sec?.source === "onchain-fallback";

  if (checked && isFallback) {
    if (sec.isPausedNow && !isInstitutional) {
      hardFlags.push({
        code: "paused_now",
        short: "Transfers paused",
        detail: "Contract paused() currently returns true — transfers are halted",
      });
    }
    if (sec.selfdestruct) {
      hardFlags.push({
        code: "selfdestruct",
        short: "Self-destruct opcode",
        detail: "Deployed bytecode contains a SELFDESTRUCT opcode",
      });
    }
    if ((sec.transferPausable || sec.isBlacklisted) && !isInstitutional && !sec.isPausedNow) {
      if (sec.ownerRenounced) {
        infoFlags.push({
          code: "renounced_controls",
          short: "Owner renounced",
          detail: "Pause/blacklist selectors exist in bytecode, but owner() is renounced",
        });
      } else {
        const reasons = [sec.transferPausable && "pause()", sec.isBlacklisted && "blacklist()"].filter(Boolean).join(" & ");
        cautionFlags.push({
          code: "issuer_lock_heuristic",
          short: sec.transferPausable ? "Pausable bytecode" : "Blacklist bytecode",
          detail: `Bytecode exposes ${reasons} selector${sec.ownerAddress ? " with active owner" : ""}`,
        });
      }
    } else if ((sec.transferPausable || sec.isBlacklisted) && isInstitutional) {
      infoFlags.push({
        code: "issuer_whitelisted",
        short: "Verified issuer controls",
        detail: "Compliance controls belong to a whitelisted regulated asset",
      });
    }
    if (sec.isProxy && !isInstitutional) {
      cautionFlags.push({
        code: "proxy_contract",
        short: "Upgradeable proxy",
        detail: "EIP-1967/1822 proxy slot or minimal proxy detected — contract logic may change",
      });
    }
    if (sec.taxModifiable && !isInstitutional && !sec.ownerRenounced) {
      cautionFlags.push({
        code: "modifiable_tax",
        short: "Fee-setter bytecode",
        detail: "Bytecode contains a setFee/setTax selector",
      });
    }
    if (sec.isMintable) {
      infoFlags.push({
        code: "mintable",
        short: "Mintable (info)",
        detail: "Bytecode contains mint(address,uint256) selector",
      });
    }
    infoFlags.push({
      code: "rpc_fallback_check",
      short: "On-chain RPC basic check",
      detail: sec.chainUnsupported
        ? "GoPlus doesn't index this chain yet — ran direct RPC check (proxy, owner, paused, bytecode). Honeypot & exact buy/sell tax unchecked."
        : (sec.notIndexed
          ? "Token not yet indexed by GoPlus — ran direct RPC check (proxy, owner, paused, bytecode). Honeypot & exact buy/sell tax unchecked."
          : "GoPlus unavailable — ran direct RPC check (proxy, owner, paused, bytecode). Honeypot & exact buy/sell tax unchecked."),
    });
  } else if (checked) {
    if (sec.isHoneypot || sec.cannotSellAll) {
      hardFlags.push({
        code: "honeypot",
        short: "Honeypot detected",
        detail: sec.isHoneypot
          ? "Token flagged as a honeypot — holders may be unable to sell"
          : "Contract restricts selling full token balance (cannot_sell_all)",
      });
    }
    if (sec.cannotBuy) {
      hardFlags.push({
        code: "cannot_buy",
        short: "Buys disabled",
        detail: "Contract currently blocks token purchases",
      });
    }

    const buyTax = sec.buyTaxPct ?? 0;
    const sellTax = sec.sellTaxPct ?? 0;
    const maxTax = Math.max(buyTax, sellTax);
    if (maxTax > T.MAX_TAX_PCT) {
      hardFlags.push({
        code: "high_tax",
        short: `${buyTax.toFixed(1)}% / ${sellTax.toFixed(1)}% tax`,
        detail: `High transfer tax (${buyTax.toFixed(1)}% buy / ${sellTax.toFixed(1)}% sell; > ${T.MAX_TAX_PCT}% threshold)`,
      });
    } else if (maxTax > 0) {
      infoFlags.push({
        code: "moderate_tax",
        short: `${buyTax.toFixed(1)}% / ${sellTax.toFixed(1)}% tax`,
        detail: `Token charges ${buyTax.toFixed(1)}% buy / ${sellTax.toFixed(1)}% sell tax (within ${T.MAX_TAX_PCT}% cap)`,
      });
    }

    if (sec.selfdestruct) {
      hardFlags.push({
        code: "selfdestruct",
        short: "Self-destruct code",
        detail: "Contract contains selfdestruct capability",
      });
    }
    if ((sec.transferPausable || sec.isBlacklisted) && !isInstitutional) {
      const reasons = [sec.transferPausable && "pausable transfers", sec.isBlacklisted && "address blacklist"].filter(Boolean).join(" & ");
      hardFlags.push({
        code: "issuer_lock",
        short: sec.transferPausable ? "Transfers pausable" : "Blacklist function",
        detail: `Owner controls ${reasons} — issuer can freeze or block LP withdrawals`,
      });
    } else if ((sec.transferPausable || sec.isBlacklisted) && isInstitutional) {
      infoFlags.push({
        code: "issuer_whitelisted",
        short: "Verified issuer controls",
        detail: "Compliance controls belong to a whitelisted regulated asset",
      });
    }

    if ((sec.hiddenOwner || sec.canTakeBackOwnership) && !isInstitutional) {
      cautionFlags.push({
        code: "owner_risk",
        short: sec.hiddenOwner ? "Hidden owner" : "Reclaimable owner",
        detail: sec.hiddenOwner
          ? "Contract has a hidden owner role"
          : "Ownership can be reclaimed after renouncing",
      });
    }

    if (sec.isOpenSource === false) {
      cautionFlags.push({
        code: "unverified_source",
        short: "Unverified contract",
        detail: "Contract source code is not verified on the explorer",
      });
    }
    if (sec.isProxy && !isInstitutional) {
      cautionFlags.push({
        code: "proxy_contract",
        short: "Upgradeable proxy",
        detail: "Contract uses an upgradeable proxy — logic could be changed",
      });
    }
    if (sec.taxModifiable && !isInstitutional) {
      cautionFlags.push({
        code: "modifiable_tax",
        short: "Modifiable tax",
        detail: "Contract owner can modify buy/sell tax rates",
      });
    }

    if (sec.isMintable) {
      infoFlags.push({
        code: "mintable",
        short: "Mintable (info)",
        detail: "Token contract can mint additional supply (common on bridges, stables & RWAs)",
      });
    }
  } else if (apiFailed) {
    infoFlags.push({
      code: "security_unavailable",
      short: "Security scan unavailable",
      detail: "GoPlus EVM security check timed out — contract flags are unchecked",
    });
  } else if (sec?.chainUnsupported) {
    infoFlags.push({
      code: "chain_unchecked",
      short: "Chain not indexed by GoPlus yet",
      detail: "GoPlus does not index this chain yet — contract flags are unchecked",
    });
  } else {
    infoFlags.push({
      code: "security_unchecked",
      short: "Contract not indexed yet",
      detail: "GoPlus has no audit record for this contract yet",
    });
  }

  // Market Maturity / Caution checks (Holders, FDV, Pool Age)
  const rawBuys24h = input.buys24h != null && input.buys24h !== "" && Number.isFinite(Number(input.buys24h))
    ? Math.max(0, Math.round(Number(input.buys24h)))
    : null;
  const holdersStale =
    sec?.source === "goplus" &&
    holders != null &&
    holders <= T.STALE_HOLDERS_MAX &&
    rawBuys24h != null &&
    rawBuys24h >= T.STALE_HOLDERS_MIN_BUYS;

  if (holdersStale && !isInstitutional) {
    infoFlags.push({
      code: "holders_stale",
      short: `Holders syncing (GoPlus: ${holders})`,
      detail: `GoPlus still reports ${holders} holders despite ${rawBuys24h.toLocaleString("en-US")} buys in 24h — holder count is likely lagging`,
    });
  } else if (holders != null && holders < T.MIN_HOLDERS && !isInstitutional) {
    cautionFlags.push({
      code: "low_holders",
      short: `Low holders (${holders})`,
      detail: `Holder count (${holders}) is below ${T.MIN_HOLDERS} minimum`,
    });
  }
  if (fdvUsd != null && fdvUsd < T.MIN_FDV_USD) {
    const fdvTxt = `$${Math.round(fdvUsd).toLocaleString("en-US")}`;
    cautionFlags.push({
      code: "low_fdv",
      short: `Low FDV (${fdvTxt})`,
      detail: `Market cap / FDV (${fdvTxt}) is below $${T.MIN_FDV_USD.toLocaleString("en-US")} minimum`,
    });
  }
  if (ageHours != null && ageHours < effectiveMinAgeHours) {
    const mins = Math.max(1, Math.round(ageHours * 60));
    const reqMins = Math.round(effectiveMinAgeHours * 60);
    cautionFlags.push({
      code: "young_pool",
      short: `Young pool (${mins}m)`,
      detail: `Pool age (${mins}m) is under the ${reqMins}m maturity window`,
    });
  }

  let status = "safe";
  if (hardFlags.length > 0) status = "danger";
  else if (!checked) status = "unknown";
  else if (cautionFlags.length > 0) status = "caution";

  return {
    status,
    hardFlags,
    cautionFlags,
    infoFlags,
    metrics: {
      checked,
      source: sec?.source || null,
      isInstitutional,
      isHoneypot: !!sec?.isHoneypot || !!sec?.cannotSellAll,
      cannotBuy: !!sec?.cannotBuy,
      buyTaxPct: sec?.buyTaxPct ?? null,
      sellTaxPct: sec?.sellTaxPct ?? null,
      isOpenSource: sec?.isOpenSource ?? null,
      isProxy: !!sec?.isProxy,
      transferPausable: !!sec?.transferPausable,
      isPausedNow: !!sec?.isPausedNow,
      isBlacklisted: !!sec?.isBlacklisted,
      isMintable: !!sec?.isMintable,
      ownerRenounced: !!sec?.ownerRenounced,
      holders,
      holdersStale,
      fdvUsd,
      poolAgeHours: ageHours != null ? Math.round(ageHours * 100) / 100 : null,
      effectiveMinAgeHours,
      isAccelerated,
    },
  };
}
