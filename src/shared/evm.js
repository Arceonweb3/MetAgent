/* ──────────────────────────────────────────────────────────────
   MetAgent — Pure EVM Address, BigInt Math & ABI Helpers
   Zero external dependencies. Runs in both background and content
   scripts (no DOM or window globals).
   Handles 20-byte EVM addresses, 32-byte Uniswap V4 PoolIds,
   exact BigInt decimal math, and Multicall3 / Uniswap V3 & V4
   calldata encoding & decoding.
   ────────────────────────────────────────────────────────────── */

export const ZERO_ADDRESS = "0x0000000000000000000000000000000000000000";

const EVM_ADDR_RE = /^0x[0-9a-fA-F]{40}$/;
const V4_POOL_ID_RE = /^0x[0-9a-fA-F]{64}$/;
const HEX_RE = /^0x[0-9a-fA-F]*$/;

// 20-byte EVM address (excluding 0x000...000 by default)
export function isEvmAddress(addr, { allowZero = false } = {}) {
  if (typeof addr !== "string" || !EVM_ADDR_RE.test(addr)) return false;
  if (!allowZero && addr.toLowerCase() === ZERO_ADDRESS) return false;
  return true;
}

// 32-byte Uniswap V4 PoolId (keccak256 of PoolKey)
export function isV4PoolId(id) {
  return typeof id === "string" && V4_POOL_ID_RE.test(id);
}

// Either a 20-byte address (token or Uniswap V3 pool) or a 32-byte Uniswap V4 PoolId
export function isPoolIdentifier(id) {
  return isEvmAddress(id) || isV4PoolId(id);
}

export function normalizeAddr(addr) {
  return typeof addr === "string" ? addr.trim().toLowerCase() : "";
}

// ── Exact BigInt decimal math ──

// Percentage of an integer base-unit string (e.g. wei) as a raw integer string, rounded down.
// `percentText` accepts up to 2 decimals ("0" .. "100", e.g. "12.5").
export function percentOfRaw(rawAmount, percentText) {
  const raw = BigInt(String(rawAmount || "0"));
  if (raw <= 0n) return "0";
  const clean = String(percentText ?? "").trim();
  if (!/^\d+(\.\d{1,2})?$/.test(clean)) return "0";
  const [whole, frac = ""] = clean.split(".");
  const bps = BigInt(whole) * 100n + BigInt(frac.padEnd(2, "0"));
  if (bps <= 0n) return "0";
  if (bps >= 10000n) return raw.toString();
  return ((raw * bps) / 10000n).toString();
}

// Converts raw base units (e.g. wei) to a clean decimal string without trailing zeros
export function rawToDecimal(rawAmount, decimals = 18) {
  const raw = BigInt(String(rawAmount || "0"));
  if (raw <= 0n) return "0";
  const d = Math.max(0, Math.min(36, Number(decimals) || 0));
  if (d === 0) return raw.toString();
  const s = raw.toString().padStart(d + 1, "0");
  const whole = s.slice(0, s.length - d);
  const frac = s.slice(s.length - d).replace(/0+$/, "");
  return frac ? `${whole}.${frac}` : whole;
}

// ── Minimal ABI Encoding / Decoding ──

const MASK256 = (1n << 256n) - 1n;
const padWord = (hexNoPrefix) => hexNoPrefix.toLowerCase().padStart(64, "0");
const padUint = (n) => BigInt(n).toString(16).padStart(64, "0");
const padInt24 = (n) => (BigInt(n) & MASK256).toString(16).padStart(64, "0");
const padAddr = (addr) => addr.replace(/^0x/i, "").toLowerCase().padStart(64, "0");
const strip0x = (hex) => (typeof hex === "string" && hex.startsWith("0x") ? hex.slice(2) : String(hex || ""));

export const SELECTORS = Object.freeze({
  ERC20_NAME: "0x06fdde03",            // name()
  ERC20_TOTAL_SUPPLY: "0x18160ddd",    // totalSupply()
  ERC20_BALANCE_OF: "0x70a08231",      // balanceOf(address)
  ERC20_DECIMALS: "0x313ce567",        // decimals()
  ERC20_SYMBOL: "0x95d89b41",          // symbol()
  OWNABLE_OWNER: "0x8da5cb5b",         // owner()
  OWNABLE_GET_OWNER: "0x893d20e8",     // getOwner()
  PAUSABLE_PAUSED: "0x5c975abb",       // paused()
  PROXY_IMPLEMENTATION: "0x5c60da1b",  // implementation() — on an EIP-1967 beacon
  ERC721_TOKEN_OF_OWNER_BY_INDEX: "0x2f745c59", // tokenOfOwnerByIndex(address,uint256)
  ERC721_OWNER_OF: "0x6352211e",       // ownerOf(uint256)
  V3_FEE: "0xddca3f43",                // fee()
  V3_TICK_SPACING: "0xd0c93a7c",       // tickSpacing()
  V3_SLOT0: "0x3850c7bd",              // slot0()
  V3_LIQUIDITY: "0x1a686502",          // liquidity()
  V3_FEE_GROWTH_GLOBAL_0: "0xf3058399", // feeGrowthGlobal0X128()
  V3_FEE_GROWTH_GLOBAL_1: "0x46141319", // feeGrowthGlobal1X128()
  V3_TICKS: "0xf30dba93",              // ticks(int24)
  V3_POSITIONS: "0x99fbab88",          // positions(uint256)
  V3_FACTORY_GET_POOL: "0x1698ee82",   // getPool(address,address,uint24)
  V4_GET_SLOT0: "0xc815641c",          // StateView.getSlot0(bytes32)
  V4_GET_LIQUIDITY: "0xfa6793d5",      // StateView.getLiquidity(bytes32)
  V4_GET_FEE_GROWTH_INSIDE: "0x53e9c1fb", // StateView.getFeeGrowthInside(bytes32,int24,int24)
  V4_GET_POSITION_INFO: "0xdacf1d2f",  // StateView.getPositionInfo(bytes32,address,int24,int24,bytes32)
  V4_GET_POOL_AND_POS_INFO: "0x7ba03aad", // PosM.getPoolAndPositionInfo(uint256)
  V4_GET_POS_LIQUIDITY: "0x1efeed33",  // PosM.getPositionLiquidity(uint256)
  LM_OWNER_OF_V3: "0xdda1e651",        // LadderManager.ownerOfV3(uint256)
  LM_OWNER_OF_V4: "0x48ae3a5c",        // LadderManager.ownerOfV4(uint256)
  MULTICALL3_AGGREGATE3: "0x82ad56cb", // aggregate3((address,bool,bytes)[])
});

// EIP-1967 & EIP-1822 standard proxy implementation/beacon storage slots
export const PROXY_SLOTS = Object.freeze({
  EIP1967_IMPL: "0x360894a13ba1a3210667c828492db98dca3e2076cc3735a920a3ca505d382bbc",
  EIP1967_BEACON: "0xa3f0ad74e5423aebfd80d3ef4346578335a9a72aeaee59ff6cb3582b35133d50",
  EIP1822_PROXIABLE: "0xc5f16f0fcc639fa48a6947836d9850f504798523bf8c9a3a87d5876cf622bcf7",
  // keccak256("org.zeppelinos.proxy.implementation") — the pre-EIP-1967 OpenZeppelin slot still
  // used by widely held tokens (Circle's FiatTokenProxy behind USDC, among others).
  ZEPPELINOS_IMPL: "0x7050c9e0f4ca769c69bd3a8ef740bc37934f8e2c036e5a723fd8ee048ed3f8c3",
});

// Event topic0 hashes verified against Uniswap V3/V4 & Delta LadderManager ABIs
export const TOPICS = Object.freeze({
  TRANSFER: "0xddf252ad1be2c89b69c2b068fc378daa952ba7f163c4a11628f55a4df523b3ef",
  ZERO_WORD: "0x" + "0".repeat(64),
  MANAGED_OPEN_V3: "0xcdfd1eb89ba0f17ec8a4aeafdc960bc80bdd1e3414138ab0c2c200ea33b31889",
  MANAGED_OPEN_V4: "0x7d9003b0fdfd3f07da59f826e63af5ba028daf72e1a95af0a6a11be0c5a6a2be",
  MANAGED_DEPOSIT: "0x85bcc75e3aa378e803bb0e4ac31c223a10d3ffb370996b835252702962750d70",
  MANAGED_TOPPED_UP_V4: "0x92b30b319f2d92d56bda1afdbeea8f31c009c562158cd85a6986b339ec2553b2",
  FEES_COLLECTED: "0x94e667cc738a2e235c8623689e31c6ec143bfb215a9bcb61c7c3fdcf2e04dc53",
  POSITION_CLOSED: "0x03b7143ea7b9d40101bb593a9ca9f8a153fd4c8be11de5b012dc7a7da527ed7f",
  POSITION_DECREASED: "0x91855c22bd93f48f55b80442dc662a99367168fe3265cdc87d6781cb0b50fb9a",
  POSITION_ACTIVITY: "0x03b7143ea7b9d40101bb593a9ca9f8a153fd4c8be11de5b012dc7a7da527ed7f",
  // Uniswap V4 PoolManager
  // Initialize(PoolId indexed id, Currency indexed currency0, Currency indexed currency1,
  //            uint24 fee, int24 tickSpacing, IHooks hooks, uint160 sqrtPriceX96, int24 tick)
  V4_INITIALIZE: "0xdd466e674ea557f56295e2d0218a125ea4b4f0f6f3307b95f85e6110838d6438",
});

// ── Minimal zero-dependency Keccak-256 (for Uniswap V4 PoolId computation) ──
const KECCAK_RC = [
  0x0000000000000001n, 0x0000000000008082n, 0x800000000000808an, 0x8000000080008000n,
  0x000000000000808bn, 0x0000000080000001n, 0x8000000080008081n, 0x8000000000008009n,
  0x000000000000008an, 0x0000000000000088n, 0x0000000080008009n, 0x000000008000000an,
  0x000000008000808bn, 0x800000000000008bn, 0x8000000000008089n, 0x8000000000008003n,
  0x8000000000008002n, 0x8000000000000080n, 0x000000000000800an, 0x800000008000000an,
  0x8000000080008081n, 0x8000000000008080n, 0x0000000080000001n, 0x8000000080008008n,
];
const KECCAK_ROT = [0, 1, 62, 28, 27, 36, 44, 6, 55, 20, 3, 10, 43, 25, 39, 41, 45, 15, 21, 8, 18, 2, 61, 56, 14];
const MASK64 = (1n << 64n) - 1n;
const rotl64 = (x, n) => ((x << BigInt(n)) | (x >> BigInt(64 - n))) & MASK64;

/** @param {Uint8Array} bytes */
export function keccak256Bytes(bytes) {
  const rate = 136;
  /** @type {bigint[]} */
  const st = new Array(25).fill(0n);
  const padLen = rate - (bytes.length % rate);
  const padded = new Uint8Array(bytes.length + padLen);
  padded.set(bytes);
  padded[bytes.length] = 0x01;
  padded[padded.length - 1] |= 0x80;

  for (let off = 0; off < padded.length; off += rate) {
    for (let i = 0; i < 17; i++) {
      let lane = 0n;
      for (let b = 0; b < 8; b++) lane |= BigInt(padded[off + i * 8 + b]) << BigInt(8 * b);
      st[i] ^= lane;
    }
    for (let r = 0; r < 24; r++) {
      /** @type {bigint[]} */
      const C = new Array(5).fill(0n);
      for (let x = 0; x < 5; x++) C[x] = st[x] ^ st[x + 5] ^ st[x + 10] ^ st[x + 15] ^ st[x + 20];
      for (let x = 0; x < 5; x++) {
        const D = C[(x + 4) % 5] ^ rotl64(C[(x + 1) % 5], 1);
        for (let y = 0; y < 25; y += 5) st[x + y] ^= D;
      }
      /** @type {bigint[]} */
      const B = new Array(25).fill(0n);
      for (let x = 0; x < 5; x++) {
        for (let y = 0; y < 5; y++) {
          B[y + ((2 * x + 3 * y) % 5) * 5] = rotl64(st[x + y * 5], KECCAK_ROT[x + y * 5]);
        }
      }
      for (let x = 0; x < 5; x++) {
        for (let y = 0; y < 5; y++) {
          st[x + y * 5] = B[x + y * 5] ^ ((~B[((x + 1) % 5) + y * 5] & MASK64) & B[((x + 2) % 5) + y * 5]);
        }
      }
      st[0] ^= KECCAK_RC[r];
    }
  }
  let out = "0x";
  for (let i = 0; i < 4; i++) {
    const lane = st[i];
    for (let b = 0; b < 8; b++) out += Number((lane >> BigInt(8 * b)) & 0xffn).toString(16).padStart(2, "0");
  }
  return out;
}

export function keccak256Hex(hex) {
  const clean = strip0x(hex);
  const bytes = new Uint8Array(clean.length / 2);
  for (let i = 0; i < bytes.length; i++) bytes[i] = parseInt(clean.slice(i * 2, i * 2 + 2), 16);
  return keccak256Bytes(bytes);
}

export function padTopicAddress(addr) {
  return "0x" + padAddr(addr);
}

export function encodeBalanceOf(wallet) {
  return SELECTORS.ERC20_BALANCE_OF + padAddr(wallet);
}

export function encodeTokenOfOwnerByIndex(owner, index) {
  return SELECTORS.ERC721_TOKEN_OF_OWNER_BY_INDEX + padAddr(owner) + padUint(index);
}

export function encodeUint256Arg(selector, value) {
  return selector + padUint(value);
}

export function encodeGetPool(tokenA, tokenB, fee) {
  return SELECTORS.V3_FACTORY_GET_POOL + padAddr(tokenA) + padAddr(tokenB) + padUint(fee);
}

export function encodeV3Ticks(tick) {
  return SELECTORS.V3_TICKS + padInt24(tick);
}

export function encodeV4GetSlot0(poolId) {
  return SELECTORS.V4_GET_SLOT0 + padWord(strip0x(poolId));
}

export function encodeV4GetLiquidity(poolId) {
  return SELECTORS.V4_GET_LIQUIDITY + padWord(strip0x(poolId));
}

export function encodeV4GetFeeGrowthInside(poolId, tickLower, tickUpper) {
  return SELECTORS.V4_GET_FEE_GROWTH_INSIDE + padWord(strip0x(poolId)) + padInt24(tickLower) + padInt24(tickUpper);
}

export function encodeV4GetPositionInfo(poolId, owner, tickLower, tickUpper, saltTokenId) {
  return SELECTORS.V4_GET_POSITION_INFO + padWord(strip0x(poolId)) + padAddr(owner) + padInt24(tickLower) + padInt24(tickUpper) + padUint(saltTokenId);
}

/**
 * Computes the deterministic Uniswap V4 PoolId = keccak256(abi.encode(currency0, currency1, fee, tickSpacing, hooks)),
 * automatically sorting currency0 < currency1.
 */
export function computeV4PoolId(tokenA, tokenB, fee, tickSpacing, hooks = ZERO_ADDRESS) {
  const a = normalizeAddr(tokenA);
  const b = normalizeAddr(tokenB);
  const h = normalizeAddr(hooks || ZERO_ADDRESS);
  const [currency0, currency1] = a < b ? [a, b] : [b, a];
  const encoded = "0x" + padAddr(currency0) + padAddr(currency1) + padUint(fee) + padInt24(tickSpacing) + padAddr(h);
  return {
    poolId: keccak256Hex(encoded),
    currency0,
    currency1,
    fee: Number(fee),
    tickSpacing: Number(tickSpacing),
    hooks: h,
  };
}

// Standard Uniswap V4 tick spacings ordered by real-world frequency so most hookless pools match in 1–4 hashes
const V4_COMMON_TICK_SPACINGS = Object.freeze([200, 60, 10, 1, 100, 50, 25, 20, 5, 2, 120, 150, 240, 250, 300, 400, 500, 600, 700, 800, 900, 1000]);
const V4_TICK_SPACING_SWEEP_MAX = 200;
const V4_DYNAMIC_FEE_FLAG = 0x800000;

/**
 * Cryptographically verifies a Uniswap V4 pool's `tickSpacing` locally (zero RPC calls)
 * by hashing candidate `(currency0, currency1, fee, tickSpacing, hooks)` keys until one
 * matches the exact 32-byte `poolId`. Checks hookless (`ZERO_ADDRESS`) with common spacings,
 * `lpFeePpm / 100` (round/floor/ceil), `1..maxSweep` (default 200), and tens up to 1000, plus
 * any verified chain-specific `hooks` (testing both static `lpFeePpm` and `0x800000` dynamic flag).
 * Handles DexScreener reporting wrapped native addresses (WETH/WBNB/WHYPE/Arc USDC) when on-chain
 * currency0 is `ZERO_ADDRESS`. Returns the proven `tickSpacing` integer, or `null` on no match.
 * @param {string} poolId
 * @param {string | null | undefined} tokenA
 * @param {string | null | undefined} tokenB
 * @param {number} lpFeePpm
 * @param {{ nativeAliases?: string[], hooks?: readonly string[], tickSpacings?: readonly number[] | null, maxSweep?: number }} [options]
 * @returns {number | null}
 */
export function resolveV4TickSpacing(poolId, tokenA, tokenB, lpFeePpm, {
  nativeAliases = [],
  hooks = [],
  tickSpacings = null,
  maxSweep = V4_TICK_SPACING_SWEEP_MAX,
} = {}) {
  if (!isV4PoolId(poolId)) return null;
  if (!Number.isInteger(lpFeePpm) || lpFeePpm < 0 || lpFeePpm > 1_000_000) return null;
  if (!tokenA || !tokenB) return null;
  if (!isEvmAddress(tokenA, { allowZero: true }) || !isEvmAddress(tokenB, { allowZero: true })) return null;

  const target = poolId.toLowerCase();
  const a = normalizeAddr(tokenA);
  const b = normalizeAddr(tokenB);
  const aliases = new Set(nativeAliases.map((x) => normalizeAddr(x)).filter(Boolean));
  const extraHooks = [...new Set(hooks.map((h) => normalizeAddr(h)).filter((h) => isEvmAddress(h)))];

  /** @type {Array<[string, string]>} */
  const pairs = [[a, b]];
  if (b !== ZERO_ADDRESS && aliases.has(b) && a !== ZERO_ADDRESS) pairs.push([a, ZERO_ADDRESS]);
  if (a !== ZERO_ADDRESS && aliases.has(a) && b !== ZERO_ADDRESS) pairs.push([ZERO_ADDRESS, b]);

  // Build priority list: common spacings + fee-proportional candidates (e.g. 1.5% -> 150, 4.951% -> 495, 50% -> 5000)
  const priority = [];
  const seen = new Set();
  const addCandidate = (ts) => {
    if (Number.isInteger(ts) && ts >= 1 && ts <= 0x7fffff && !seen.has(ts)) {
      seen.add(ts);
      priority.push(ts);
    }
  };
  if (tickSpacings) {
    for (const ts of tickSpacings) addCandidate(ts);
  } else {
    for (const ts of V4_COMMON_TICK_SPACINGS) addCandidate(ts);
    const prop = lpFeePpm / 100;
    addCandidate(Math.round(prop));
    addCandidate(Math.floor(prop));
    addCandidate(Math.ceil(prop));
  }

  const writeAddr = (buf, wordStart, addr) => {
    const clean = strip0x(addr);
    for (let i = 0; i < 20; i++) buf[wordStart + 12 + i] = parseInt(clean.slice(i * 2, i * 2 + 2), 16);
  };
  const writeUint24 = (buf, wordEnd, val) => {
    buf[wordEnd - 2] = (val >> 16) & 0xff;
    buf[wordEnd - 1] = (val >> 8) & 0xff;
    buf[wordEnd] = val & 0xff;
  };
  const buf = new Uint8Array(160);
  writeUint24(buf, 95, lpFeePpm);

  const tryTs = (ts) => {
    writeUint24(buf, 127, ts);
    return keccak256Bytes(buf) === target;
  };

  for (const [t0, t1] of pairs) {
    if (t0 === t1) continue;
    const [c0, c1] = t0 < t1 ? [t0, t1] : [t1, t0];
    buf.fill(0, 0, 64);
    writeAddr(buf, 0, c0);
    writeAddr(buf, 32, c1);

    // 1. Hookless V4 pool (hooks = ZERO_ADDRESS)
    buf.fill(0, 128, 160);
    writeUint24(buf, 95, lpFeePpm);
    for (const ts of priority) {
      if (tryTs(ts)) return ts;
    }

    // 2. Known chain launchpad hooks (fast priority check: static lpFeePpm & dynamic 0x800000 flag)
    for (const hookAddr of extraHooks) {
      buf.fill(0, 128, 160);
      writeAddr(buf, 128, hookAddr);
      for (const feeCand of [lpFeePpm, V4_DYNAMIC_FEE_FLAG]) {
        writeUint24(buf, 95, feeCand);
        for (const ts of priority) {
          if (tryTs(ts)) return ts;
        }
      }
    }

    // 3. Hookless sweep fallback for arbitrary custom spacings (1..maxSweep + tens up to 1000)
    if (!tickSpacings) {
      buf.fill(0, 128, 160);
      writeUint24(buf, 95, lpFeePpm);
      for (let ts = 1; ts <= maxSweep; ts++) {
        if (seen.has(ts)) continue;
        if (tryTs(ts)) return ts;
      }
      for (let ts = Math.ceil((maxSweep + 1) / 10) * 10; ts <= 1000; ts += 10) {
        if (seen.has(ts)) continue;
        if (tryTs(ts)) return ts;
      }
    }
  }
  return null;
}

/**
 * Encodes Multicall3 `aggregate3((address target, bool allowFailure, bytes callData)[])`.
 * @param {Array<{ target: string, allowFailure?: boolean, callData: string }>} calls
 */
export function encodeAggregate3(calls) {
  const n = calls.length;
  const head = [padUint(32), padUint(n)];
  const tupleOffsets = [];
  const tupleBodies = [];
  let tailByteOffset = n * 32;

  for (const c of calls) {
    tupleOffsets.push(padUint(tailByteOffset));
    const rawData = strip0x(c.callData || "").toLowerCase();
    const byteLen = Math.floor(rawData.length / 2);
    const paddedData = rawData.padEnd(Math.ceil(rawData.length / 64) * 64, "0");
    const tupleHex =
      padAddr(c.target) +
      padUint(c.allowFailure !== false ? 1 : 0) +
      padUint(96) +
      padUint(byteLen) +
      paddedData;
    tupleBodies.push(tupleHex);
    tailByteOffset += tupleHex.length / 2;
  }

  return SELECTORS.MULTICALL3_AGGREGATE3 + head.join("") + tupleOffsets.join("") + tupleBodies.join("");
}

/**
 * Decodes Multicall3 `aggregate3` return data: `(bool success, bytes returnData)[]`.
 * Returns null on malformed hex.
 * @param {string} hex
 * @returns {Array<{ success: boolean, returnData: string }> | null}
 */
export function decodeAggregate3(hex) {
  if (typeof hex !== "string" || !HEX_RE.test(hex)) return null;
  const raw = strip0x(hex);
  if (raw.length < 128) return null;

  const readUint = (bytePos) => {
    const start = bytePos * 2;
    if (start < 0 || start + 64 > raw.length) return null;
    return Number(BigInt("0x" + raw.slice(start, start + 64)));
  };

  const arrOffset = readUint(0);
  if (arrOffset == null) return null;
  const count = readUint(arrOffset);
  if (count == null || count < 0 || count > 500) return null;

  const elementsBase = arrOffset + 32;
  const results = [];
  for (let i = 0; i < count; i++) {
    const relOffset = readUint(elementsBase + i * 32);
    if (relOffset == null) return null;
    const tupleStart = elementsBase + relOffset;
    const successWord = readUint(tupleStart);
    const dataRelOffset = readUint(tupleStart + 32);
    if (successWord == null || dataRelOffset == null) return null;
    const dataLenPos = tupleStart + dataRelOffset;
    const dataByteLen = readUint(dataLenPos);
    if (dataByteLen == null || dataByteLen < 0) return null;
    const dataStartHex = (dataLenPos + 32) * 2;
    const dataEndHex = dataStartHex + dataByteLen * 2;
    if (dataEndHex > raw.length) return null;
    results.push({
      success: successWord !== 0,
      returnData: "0x" + raw.slice(dataStartHex, dataEndHex),
    });
  }
  return results;
}

export function decodeUint256(hex) {
  if (typeof hex !== "string" || !HEX_RE.test(hex)) return null;
  const raw = strip0x(hex);
  if (raw.length < 64) return null;
  return BigInt("0x" + raw.slice(0, 64));
}

export function decodeInt24Word(wordHex) {
  if (!wordHex || wordHex.length !== 64) return null;
  const v = BigInt("0x" + wordHex);
  const signed = v >= (1n << 255n) ? v - (1n << 256n) : v;
  const n = Number(signed);
  return Number.isSafeInteger(n) ? n : null;
}

// Decodes Uniswap V4 StateView.getSlot0(bytes32) → { sqrtPriceX96, tick, protocolFee, lpFeePpm, feeTierPct }
export function decodeV4Slot0(hex) {
  if (typeof hex !== "string" || !HEX_RE.test(hex)) return null;
  const raw = strip0x(hex);
  if (raw.length < 256) return null;
  const sqrtPriceX96 = BigInt("0x" + raw.slice(0, 64));
  if (sqrtPriceX96 === 0n) return null;
  const tick = decodeInt24Word(raw.slice(64, 128));
  const protocolFee = Number(BigInt("0x" + raw.slice(128, 192)));
  const lpFeePpm = Number(BigInt("0x" + raw.slice(192, 256)));
  const feeTierPct = Number.isFinite(lpFeePpm) && lpFeePpm >= 0 && lpFeePpm <= 1_000_000
    ? Number((lpFeePpm / 10000).toFixed(4))
    : null;
  return { sqrtPriceX96: sqrtPriceX96.toString(), tick, protocolFee, lpFeePpm, feeTierPct };
}

// Decodes ABI-encoded string (e.g. ERC-20 symbol()) or bytes32 symbol fallback
export function decodeErc20String(hex) {
  if (typeof hex !== "string" || !HEX_RE.test(hex)) return null;
  const raw = strip0x(hex);
  if (raw.length < 64) return null;
  const bytesToAscii = (h) => {
    let out = "";
    for (let i = 0; i < h.length; i += 2) {
      const code = parseInt(h.slice(i, i + 2), 16);
      if (code === 0) break;
      if (code >= 32 && code <= 126) out += String.fromCharCode(code);
    }
    return out.trim();
  };
  if (raw.length >= 128 && BigInt("0x" + raw.slice(0, 64)) === 32n) {
    const len = Number(BigInt("0x" + raw.slice(64, 128)));
    if (len > 0 && len <= 64 && 128 + len * 2 <= raw.length) {
      return bytesToAscii(raw.slice(128, 128 + len * 2)) || null;
    }
  }
  if (raw.length === 64) {
    return bytesToAscii(raw) || null;
  }
  return null;
}

export function decodeAddress(hex) {
  if (typeof hex !== "string" || !HEX_RE.test(hex)) return null;
  const raw = strip0x(hex);
  if (raw.length < 64) return null;
  return "0x" + raw.slice(24, 64).toLowerCase();
}

// Decodes Uniswap V3 NonfungiblePositionManager.positions(uint256) (12 static words)
export function decodeV3Position(hex) {
  if (typeof hex !== "string" || !HEX_RE.test(hex)) return null;
  const raw = strip0x(hex);
  if (raw.length < 12 * 64) return null;
  const word = (i) => raw.slice(i * 64, (i + 1) * 64);
  const addr = (i) => "0x" + word(i).slice(24, 64).toLowerCase();
  const uint = (i) => BigInt("0x" + word(i));
  return {
    token0: addr(2),
    token1: addr(3),
    fee: Number(uint(4)),
    tickLower: decodeInt24Word(word(5)),
    tickUpper: decodeInt24Word(word(6)),
    liquidity: uint(7),
    feeGrowthInside0LastX128: uint(8),
    feeGrowthInside1LastX128: uint(9),
    tokensOwed0: uint(10),
    tokensOwed1: uint(11),
  };
}

// Decodes Uniswap V3 Pool.ticks(int24) feeGrowthOutside0X128 (word 2) & feeGrowthOutside1X128 (word 3)
export function decodeV3TickFeeGrowth(hex) {
  if (typeof hex !== "string" || !HEX_RE.test(hex)) return null;
  const raw = strip0x(hex);
  if (raw.length < 4 * 64) return null;
  return {
    feeGrowthOutside0X128: BigInt("0x" + raw.slice(2 * 64, 3 * 64)),
    feeGrowthOutside1X128: BigInt("0x" + raw.slice(3 * 64, 4 * 64)),
  };
}

// Decodes 2 static uint256 words (e.g. StateView.getFeeGrowthInside)
export function decodeTwoUint256(hex) {
  if (typeof hex !== "string" || !HEX_RE.test(hex)) return null;
  const raw = strip0x(hex);
  if (raw.length < 128) return null;
  return {
    a: BigInt("0x" + raw.slice(0, 64)),
    b: BigInt("0x" + raw.slice(64, 128)),
  };
}

// Decodes StateView.getPositionInfo(poolId, owner, tickLower, tickUpper, salt)
export function decodeV4StatePositionInfo(hex) {
  if (typeof hex !== "string" || !HEX_RE.test(hex)) return null;
  const raw = strip0x(hex);
  if (raw.length < 3 * 64) return null;
  return {
    liquidity: BigInt("0x" + raw.slice(0, 64)),
    feeGrowthInside0LastX128: BigInt("0x" + raw.slice(64, 128)),
    feeGrowthInside1LastX128: BigInt("0x" + raw.slice(128, 192)),
  };
}

// Decodes DeltaLadderManager PositionClosed / PositionDecreased event data
export function decodePositionClosedData(hex) {
  if (typeof hex !== "string" || !HEX_RE.test(hex)) return null;
  const raw = strip0x(hex);
  if (raw.length < 4 * 64) return null;
  const ver = Number(BigInt("0x" + raw.slice(0, 64)));
  const tokenId = BigInt("0x" + raw.slice(64, 128)).toString();
  if (tokenId === "0") return null;
  return {
    version: /** @type {"v3"|"v4"} */ (ver === 2 || ver === 4 ? "v4" : "v3"),
    tokenId,
    amount0: BigInt("0x" + raw.slice(128, 192)),
    amount1: BigInt("0x" + raw.slice(192, 256)),
  };
}

// Decodes DeltaLadderManager FeesCollected event data
export function decodeFeesCollectedData(hex) {
  if (typeof hex !== "string" || !HEX_RE.test(hex)) return null;
  const raw = strip0x(hex);
  if (raw.length < 6 * 64) return null;
  const ver = Number(BigInt("0x" + raw.slice(0, 64)));
  const tokenId = BigInt("0x" + raw.slice(64, 128)).toString();
  if (tokenId === "0") return null;
  return {
    version: /** @type {"v3"|"v4"} */ (ver === 2 || ver === 4 ? "v4" : "v3"),
    tokenId,
    userAmt0: BigInt("0x" + raw.slice(128, 192)),
    userAmt1: BigInt("0x" + raw.slice(192, 256)),
    fee0: BigInt("0x" + raw.slice(256, 320)),
    fee1: BigInt("0x" + raw.slice(320, 384)),
  };
}

// Decodes Uniswap V3 Pool.slot0() → { sqrtPriceX96: string, tick: number }
export function decodeV3Slot0(hex) {
  if (typeof hex !== "string" || !HEX_RE.test(hex)) return null;
  const raw = strip0x(hex);
  if (raw.length < 128) return null;
  const sqrtPriceX96 = BigInt("0x" + raw.slice(0, 64));
  if (sqrtPriceX96 === 0n) return null;
  const tick = decodeInt24Word(raw.slice(64, 128));
  return tick != null ? { sqrtPriceX96: sqrtPriceX96.toString(), tick } : null;
}

// Unpacks Uniswap V4 PositionInfo uint256 bitfield → { tickLower, tickUpper }
export function unpackV4PositionInfo(infoBigInt) {
  const toInt24 = (x) => {
    const n = Number(0xffffffn & x);
    return n >= 0x800000 ? n - 0x1000000 : n;
  };
  return {
    tickLower: toInt24((infoBigInt >> 8n) & 0xffffffn),
    tickUpper: toInt24((infoBigInt >> 32n) & 0xffffffn),
  };
}

// Uniswap V4 encodes a hook's permissions in the low bits of its own address (Hooks.sol), so what
// a hook is allowed to do is readable from the address alone — no request, no ABI.
const V4_HOOK_FLAG_BITS = Object.freeze({
  beforeInitialize: 13,
  afterInitialize: 12,
  beforeAddLiquidity: 11,
  afterAddLiquidity: 10,
  beforeRemoveLiquidity: 9,
  afterRemoveLiquidity: 8,
  beforeSwap: 7,
  afterSwap: 6,
  beforeDonate: 5,
  afterDonate: 4,
  beforeSwapReturnsDelta: 3,
  afterSwapReturnsDelta: 2,
  afterAddLiquidityReturnsDelta: 1,
  afterRemoveLiquidityReturnsDelta: 0,
});

/**
 * The permissions a Uniswap V4 hook address grants itself, plus the two that decide whether a
 * pool's numbers can be trusted: `canBlockRemove` (the hook runs on withdrawals, so it can revert
 * or tax them) and `takesFees` (the hook returns its own swap/withdraw deltas, so the PoolKey fee
 * is not what an LP actually earns).
 * @param {string | null | undefined} hooks
 * @returns {{ flags: Record<string, boolean>, names: string[], canBlockRemove: boolean, takesFees: boolean } | null}
 */
export function v4HookPermissions(hooks) {
  const addr = normalizeAddr(hooks);
  if (!isEvmAddress(addr, { allowZero: true }) || addr === ZERO_ADDRESS) return null;
  const low = parseInt(addr.slice(-4), 16);
  if (!Number.isInteger(low)) return null;
  /** @type {Record<string, boolean>} */
  const flags = {};
  const names = [];
  for (const [name, bit] of Object.entries(V4_HOOK_FLAG_BITS)) {
    const on = (low & (1 << bit)) !== 0;
    flags[name] = on;
    if (on) names.push(name);
  }
  return {
    flags,
    names,
    canBlockRemove: flags.beforeRemoveLiquidity || flags.afterRemoveLiquidity,
    takesFees: flags.beforeSwapReturnsDelta || flags.afterSwapReturnsDelta
      || flags.afterRemoveLiquidityReturnsDelta,
  };
}

/** True when a hook can keep part of a swap or withdrawal, making the PoolKey fee meaningless. */
export function hookTakesFees(hooks) {
  return !!v4HookPermissions(hooks)?.takesFees;
}

/**
 * Decodes a Uniswap V4 PoolManager `Initialize` log into the pool's full, immutable PoolKey.
 * This is the only authoritative source for a pool's `tickSpacing` and `hooks`: `StateView` exposes
 * neither, and hashing candidates can only ever confirm a guess. `fee` is the PoolKey fee, so the
 * `0x800000` dynamic-fee flag survives (slot0's `lpFee` reads the hook's current override instead).
 * @param {any} log - an eth_getLogs entry from the chain's v4PoolManager
 * @returns {{ poolId: string, currency0: string, currency1: string, fee: number, tickSpacing: number, hooks: string, dynamicFee: boolean } | null}
 */
export function decodeV4InitializeLog(log) {
  const topics = log?.topics;
  if (!Array.isArray(topics) || topics.length < 4) return null;
  if (String(topics[0] || "").toLowerCase() !== TOPICS.V4_INITIALIZE) return null;
  const poolId = String(topics[1] || "").toLowerCase();
  if (!isV4PoolId(poolId)) return null;
  const currency0 = normalizeAddr("0x" + String(topics[2] || "").slice(26));
  const currency1 = normalizeAddr("0x" + String(topics[3] || "").slice(26));
  if (!isEvmAddress(currency0, { allowZero: true }) || !isEvmAddress(currency1, { allowZero: true })) return null;
  const raw = strip0x(String(log?.data || ""));
  if (raw.length < 3 * 64) return null;
  const word = (i) => raw.slice(i * 64, (i + 1) * 64);
  const fee = Number(BigInt("0x" + word(0)));
  const tsRaw = BigInt("0x" + word(1));
  const tickSpacing = Number(tsRaw >= (1n << 255n) ? tsRaw - (1n << 256n) : tsRaw);
  const hooks = normalizeAddr("0x" + word(2).slice(24));
  if (!Number.isInteger(fee) || fee < 0 || fee > V4_DYNAMIC_FEE_FLAG) return null;
  if (!Number.isInteger(tickSpacing) || tickSpacing <= 0 || tickSpacing > 0x7fffff) return null;
  if (!isEvmAddress(hooks, { allowZero: true })) return null;
  return { poolId, currency0, currency1, fee, tickSpacing, hooks, dynamicFee: fee === V4_DYNAMIC_FEE_FLAG };
}

// Decodes Uniswap V4 PosM.getPoolAndPositionInfo(uint256)
export function decodeV4PoolAndPositionInfo(hex) {
  if (typeof hex !== "string" || !HEX_RE.test(hex)) return null;
  const raw = strip0x(hex);
  if (raw.length < 6 * 64) return null;
  const word = (i) => raw.slice(i * 64, (i + 1) * 64);
  const currency0 = "0x" + word(0).slice(24, 64).toLowerCase();
  const currency1 = "0x" + word(1).slice(24, 64).toLowerCase();
  const fee = Number(BigInt("0x" + word(2)));
  const tickSpacing = decodeInt24Word(word(3));
  const hooks = "0x" + word(4).slice(24, 64).toLowerCase();
  const info = BigInt("0x" + word(5));
  const { tickLower, tickUpper } = unpackV4PositionInfo(info);
  const poolId = keccak256Hex("0x" + raw.slice(0, 5 * 64));
  return { currency0, currency1, fee, tickSpacing, hooks, tickLower, tickUpper, poolId };
}

// Decodes a dynamic `uint256[]` argument from an event's `data` hex at head word index `offsetWordIdx`
export function decodeLogUint256Array(hex, offsetWordIdx = 0) {
  if (typeof hex !== "string" || !HEX_RE.test(hex)) return [];
  const raw = strip0x(hex);
  const pos = offsetWordIdx * 64;
  if (pos + 64 > raw.length) return [];
  const byteOff = Number(BigInt("0x" + raw.slice(pos, pos + 64)));
  const lenHexPos = byteOff * 2;
  if (lenHexPos + 64 > raw.length) return [];
  const count = Number(BigInt("0x" + raw.slice(lenHexPos, lenHexPos + 64)));
  if (!Number.isInteger(count) || count <= 0 || count > 200) return [];
  const out = [];
  for (let i = 0; i < count; i++) {
    const start = lenHexPos + 64 + i * 64;
    if (start + 64 > raw.length) break;
    out.push(BigInt("0x" + raw.slice(start, start + 64)).toString());
  }
  return out;
}

// ── Uniswap V3 / V4 Concentrated Liquidity Math ──
const Q96_FLOAT = 2 ** 96;

/**
 * Computes human-readable token0 & token1 amounts held by a concentrated liquidity rung.
 * @param {string | bigint} liquidity
 * @param {string | bigint} sqrtPriceX96
 * @param {number} tickLower
 * @param {number} tickUpper
 * @param {number} [decimals0]
 * @param {number} [decimals1]
 */
export function amountsForLiquidity(liquidity, sqrtPriceX96, tickLower, tickUpper, decimals0 = 18, decimals1 = 18) {
  const L = Number(liquidity);
  const sqrtP = Number(sqrtPriceX96) / Q96_FLOAT;
  if (!Number.isFinite(L) || L <= 0 || !Number.isFinite(sqrtP) || sqrtP <= 0) return { amount0: 0, amount1: 0 };
  const sqrtA = Math.pow(1.0001, tickLower / 2);
  const sqrtB = Math.pow(1.0001, tickUpper / 2);
  if (!(sqrtB > sqrtA) || !Number.isFinite(sqrtA) || !Number.isFinite(sqrtB)) return { amount0: 0, amount1: 0 };

  let raw0 = 0;
  let raw1 = 0;
  if (sqrtP <= sqrtA) {
    raw0 = L * (1 / sqrtA - 1 / sqrtB);
  } else if (sqrtP >= sqrtB) {
    raw1 = L * (sqrtB - sqrtA);
  } else {
    raw0 = L * (1 / sqrtP - 1 / sqrtB);
    raw1 = L * (sqrtP - sqrtA);
  }
  return {
    amount0: Math.max(0, raw0 / Math.pow(10, decimals0)),
    amount1: Math.max(0, raw1 / Math.pow(10, decimals1)),
  };
}

/**
 * Exact Uniswap V3 feeGrowthInsideX128 calculation in modular uint256 arithmetic.
 * @param {number} tickCurrent
 * @param {number} tickLower
 * @param {number} tickUpper
 * @param {bigint} feeGrowthGlobal
 * @param {bigint} feeGrowthOutsideLower
 * @param {bigint} feeGrowthOutsideUpper
 */
export function computeV3FeeGrowthInside(tickCurrent, tickLower, tickUpper, feeGrowthGlobal, feeGrowthOutsideLower, feeGrowthOutsideUpper) {
  const below = tickCurrent >= tickLower
    ? feeGrowthOutsideLower
    : (feeGrowthGlobal - feeGrowthOutsideLower) & MASK256;
  const above = tickCurrent < tickUpper
    ? feeGrowthOutsideUpper
    : (feeGrowthGlobal - feeGrowthOutsideUpper) & MASK256;
  return (feeGrowthGlobal - below - above) & MASK256;
}

/**
 * Computes raw uncollected fee tokens accrued since the last position checkpoint.
 * @param {bigint} liquidity
 * @param {bigint} fgInside
 * @param {bigint} fgInsideLast
 */
export function unclaimedFeesFromGrowth(liquidity, fgInside, fgInsideLast) {
  if (liquidity <= 0n) return 0n;
  const delta = (fgInside - fgInsideLast) & MASK256;
  return (liquidity * delta) >> 128n;
}

/**
 * Converts Uniswap V3/V4 sqrtPriceX96 to human price of token0 denominated in token1.
 * @param {string | bigint} sqrtPriceX96
 * @param {number} [decimals0]
 * @param {number} [decimals1]
 */
export function priceFromSqrtPriceX96(sqrtPriceX96, decimals0 = 18, decimals1 = 18) {
  const sp = Number(sqrtPriceX96) / Q96_FLOAT;
  if (!Number.isFinite(sp) || sp <= 0) return null;
  const p = sp * sp * Math.pow(10, decimals0 - decimals1);
  return Number.isFinite(p) && p > 0 ? p : null;
}

// ── Safe EVM Bytecode Static Analyzer (Arc / Elysium / GoPlus-outage fallback) ──
// Function selectors the heuristic audit looks for when GoPlus has no record of a token. EVM
// tokens stop an LP from exiting in far more ways than Solana's single freeze authority, so each
// family lists the spellings that actually ship, not just the canonical one.
const MINT_SELECTORS = new Set([
  "40c10f19", // mint(address,uint256)
  "a0712d68", // mint(uint256)
  "449a52f8", // mintTo(address,uint256)
]);
// Halting transfers outright: OpenZeppelin Pausable and the hand-rolled variants around it.
const PAUSE_SELECTORS = new Set([
  "8456cb59", // pause()
  "16c38b3c", // setPaused(bool)
  "02329a29", // pause(bool)
  "c4ae3168", // togglePause()
  "bedb86fb", // setPause(bool)
]);
// Freezing one holder's balance (USDT-style). Can be pointed at a pool or a position manager.
const FREEZE_SELECTORS = new Set([
  "8d1fdf2f", // freeze(address)
  "f26c159f", // freezeAccount(address)
  "e724529c", // freezeAccount(address,bool)
  "ac869cd8", // setFrozen(address,bool)
]);
// The usual way a launch contract blocks selling without ever calling it "pause".
const TRADING_GATE_SELECTORS = new Set([
  "c2e5ec04", // setTradingEnabled(bool)
  "8a8c523c", // enableTrading()
  "c9567bf9", // openTrading()
  "8f70ccf7", // setTrading(bool)
  "293230b8", // startTrading()
  "e01af92c", // setSwapEnabled(bool)
  "379ba1d9", // setTradingStatus(bool)
]);
const BLACKLIST_SELECTORS = new Set([
  "f9f92be4", // blacklist(address)
  "417c73a7", // (observed blacklist setter)
  "153b0d1e", // setBlacklist(address,bool)
  "68092bd9", // setBlackList(address,bool)
  "0ecb93c0", // addBlackList(address)
  "44337ea1", // addToBlacklist(address)
  "9cfe42da", // addBlacklist(address)
  "f3290d75", // blacklistAddress(address)
  "d01dd6d2", // setBlacklisted(address,bool)
  "9c0db5f3", // setBots(address[],bool)
]);
// Caps that can be set low enough to make exiting a position impossible.
const LIMIT_SELECTORS = new Set([
  "ec28438a", // setMaxTxAmount(uint256)
  "27a14fc2", // setMaxWalletAmount(uint256)
  "5d0044ca", // setMaxWallet(uint256)
]);
// Moving or destroying somebody else's balance outright.
const SEIZE_SELECTORS = new Set([
  "e2f72f03", // wipeFrozenAddress(address)
  "f3bdc228", // destroyBlackFunds(address)
  "eb9253c0", // seize(address,uint256)
]);
// Swapping the code behind a proxy, for patterns the EIP-1967/1822 storage slots don't cover.
const UPGRADE_SELECTORS = new Set([
  "3659cfe6", // upgradeTo(address)
  "4f1ef286", // upgradeToAndCall(address,bytes)
  "d784d426", // setImplementation(address)
]);
const TAX_MOD_SELECTORS = new Set([
  "69fe0e2d", "0b78f9c0", "2e5bb6ff", "0cc835a3", "8b4cee08", "061c82d0",
  "dc1052e2", // setBuyTax(uint256)
  "8cd09d50", // setSellTax(uint256)
  "c647b20e", // setTaxes(uint256,uint256)
]);

/**
 * Walks deployed EVM bytecode skipping PUSH1..PUSH32 immediate operands (and trailing Solidity CBOR metadata)
 * to extract basic heuristic safety flags when GoPlus doesn't index the chain yet.
 * @param {string} codeHex
 */
export function analyzeEvmBytecode(codeHex) {
  const empty = {
    hasCode: false,
    isMinimalProxy: false,
    minimalProxyImpl: null,
    selfdestruct: false,
    isMintable: false,
    transferPausable: false,
    tradingGated: false,
    canFreezeAccounts: false,
    canSeizeFunds: false,
    hasTransferLimits: false,
    hasUpgradeFn: false,
    isBlacklisted: false,
    taxModifiable: false,
  };
  if (typeof codeHex !== "string" || !HEX_RE.test(codeHex)) return empty;
  let raw = strip0x(codeHex).toLowerCase();
  if (raw.length < 2) return empty;

  // EIP-1167: 363d3d373d3d3d363d73 <20-byte implementation> 5af43d82803e903d91602b57fd5bf3
  const isMinimalProxy = raw.startsWith("363d3d373d3d3d363d73");
  const minimalProxyImpl = isMinimalProxy && raw.length >= 60
    ? normalizeAddr("0x" + raw.slice(20, 60))
    : null;

  if (raw.length > 8) {
    const metaLen = parseInt(raw.slice(-4), 16);
    const metaStart = raw.length - 4 - metaLen * 2;
    if (metaLen > 10 && metaLen < 200 && metaStart > 0) {
      const prefix = raw.slice(metaStart, metaStart + 4);
      if (prefix === "a264" || prefix === "a165" || prefix === "a265") {
        raw = raw.slice(0, metaStart);
      }
    }
  }

  let selfdestruct = false;
  let isMintable = false;
  let transferPausable = false;
  let tradingGated = false;
  let canFreezeAccounts = false;
  let canSeizeFunds = false;
  let hasTransferLimits = false;
  let hasUpgradeFn = false;
  let isBlacklisted = false;
  let taxModifiable = false;

  const byteCount = Math.floor(raw.length / 2);
  for (let i = 0; i < byteCount; i++) {
    const op = parseInt(raw.slice(i * 2, i * 2 + 2), 16);
    if (op === 0xff) {
      selfdestruct = true;
    } else if (op === 0x63 && i + 4 < byteCount) {
      const sel = raw.slice((i + 1) * 2, (i + 5) * 2);
      if (MINT_SELECTORS.has(sel)) isMintable = true;
      else if (PAUSE_SELECTORS.has(sel)) transferPausable = true;
      else if (FREEZE_SELECTORS.has(sel)) canFreezeAccounts = true;
      else if (TRADING_GATE_SELECTORS.has(sel)) tradingGated = true;
      else if (SEIZE_SELECTORS.has(sel)) canSeizeFunds = true;
      else if (LIMIT_SELECTORS.has(sel)) hasTransferLimits = true;
      else if (UPGRADE_SELECTORS.has(sel)) hasUpgradeFn = true;
      else if (BLACKLIST_SELECTORS.has(sel)) isBlacklisted = true;
      else if (TAX_MOD_SELECTORS.has(sel)) taxModifiable = true;
      i += 4;
    } else if (op >= 0x60 && op <= 0x7f) {
      i += op - 0x5f;
    }
  }

  return {
    hasCode: true,
    isMinimalProxy,
    minimalProxyImpl,
    selfdestruct,
    isMintable,
    transferPausable,
    tradingGated,
    canFreezeAccounts,
    canSeizeFunds,
    hasTransferLimits,
    hasUpgradeFn,
    isBlacklisted,
    taxModifiable,
  };
}

/**
 * Merges the flags of a proxy's own code with its implementation's. A proxy shell holds no
 * mint/pause/blacklist logic — scanning only the shell reports a clean contract no matter what the
 * implementation does — so the behaviour flags come from the implementation and the shape flags
 * (minimal proxy, upgrade entry points) from whichever contract exposes them.
 * @param {ReturnType<typeof analyzeEvmBytecode>} shell
 * @param {ReturnType<typeof analyzeEvmBytecode> | null} impl
 */
export function mergeBytecodeAudit(shell, impl) {
  if (!impl || !impl.hasCode) return shell;
  return {
    ...impl,
    hasCode: true,
    isMinimalProxy: shell.isMinimalProxy,
    minimalProxyImpl: shell.minimalProxyImpl,
    hasUpgradeFn: shell.hasUpgradeFn || impl.hasUpgradeFn,
    selfdestruct: shell.selfdestruct || impl.selfdestruct,
  };
}

export const evm = Object.freeze({
  ZERO_ADDRESS,
  isEvmAddress,
  isV4PoolId,
  isPoolIdentifier,
  normalizeAddr,
  percentOfRaw,
  rawToDecimal,
  SELECTORS,
  PROXY_SLOTS,
  TOPICS,
  keccak256Bytes,
  keccak256Hex,
  padTopicAddress,
  encodeBalanceOf,
  encodeTokenOfOwnerByIndex,
  encodeUint256Arg,
  encodeGetPool,
  encodeV3Ticks,
  encodeV4GetSlot0,
  encodeV4GetLiquidity,
  encodeV4GetFeeGrowthInside,
  encodeV4GetPositionInfo,
  computeV4PoolId,
  resolveV4TickSpacing,
  encodeAggregate3,
  decodeAggregate3,
  decodeUint256,
  decodeTwoUint256,
  decodeAddress,
  decodeV3Position,
  decodeV3TickFeeGrowth,
  decodeV3Slot0,
  decodeV4Slot0,
  decodeV4PoolAndPositionInfo,
  decodeV4StatePositionInfo,
  decodePositionClosedData,
  decodeFeesCollectedData,
  decodeLogUint256Array,
  decodeErc20String,
  amountsForLiquidity,
  computeV3FeeGrowthInside,
  unclaimedFeesFromGrowth,
  priceFromSqrtPriceX96,
  analyzeEvmBytecode,
});
