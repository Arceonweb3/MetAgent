/* ──────────────────────────────────────────────────────────────
   MetAgent — Solana Address & Amount Helpers
   Loaded by the background (balance reads, bin arrays) and the
   content scripts, so keep it free of DOM code.

   A wallet's token balance lives in a separate "associated token
   account" whose address can be calculated from wallet + mint.
   Reading that account directly avoids getTokenAccountsByOwner,
   which public RPCs reject or answer in seconds.
   ────────────────────────────────────────────────────────────── */

const ALPHABET = "123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz";
const BASE58_MAP = new Int8Array(128).fill(-1);
for (let i = 0; i < ALPHABET.length; i++) BASE58_MAP[ALPHABET.charCodeAt(i)] = i;
const PDA_SUFFIX = new TextEncoder().encode("ProgramDerivedAddress");

// The token programs (normal SPL and Token-2022) and the associated-token-account program.
export const PROGRAMS = Object.freeze({
  TOKEN: "TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA",
  TOKEN_2022: "TokenzQdBNbLqP5VEhdkAS6EPFLC1PHnBqCXEpPxuEb",
  ATA: "ATokenGPvbdGVxr1b2hvZbsiqW5xWH25efTNsLJA8knL",
});

// Field prime and curve constant of ed25519
const P = 2n ** 255n - 19n;
const HALF_P_MINUS_1 = (P - 1n) / 2n;

function modPow(base, exp) {
  let result = 1n;
  let b = ((base % P) + P) % P;
  let e = exp;
  while (e > 0n) {
    if (e & 1n) result = (result * b) % P;
    b = (b * b) % P;
    e >>= 1n;
  }
  return result;
}

const modInv = (x) => modPow(x, P - 2n);
const D = ((P - 121665n) * modInv(121666n)) % P;

export function base58Decode(str) {
  if (typeof str !== "string" || !str) return null;
  let zeros = 0;
  const len = str.length;
  while (zeros < len && str.charCodeAt(zeros) === 49) zeros++;
  const size = Math.floor(((len - zeros) * 733) / 1000) + 1;
  const b256 = new Uint8Array(size);
  let length = 0;
  for (let i = zeros; i < len; i++) {
    const code = str.charCodeAt(i);
    if (code >= 128) return null;
    let carry = BASE58_MAP[code];
    if (carry < 0) return null;
    let j = 0;
    for (let k = size - 1; (carry !== 0 || j < length) && k >= 0; k--, j++) {
      carry += 58 * b256[k];
      b256[k] = carry & 255;
      carry >>>= 8;
    }
    length = j;
  }
  let start = size - length;
  while (start < size && b256[start] === 0) start++;
  const out = new Uint8Array(zeros + (size - start));
  out.set(b256.subarray(start), zeros);
  return out;
}

export function base58Encode(bytes) {
  let n = 0n;
  for (const b of bytes) n = (n << 8n) | BigInt(b);
  let out = "";
  while (n > 0n) {
    out = ALPHABET[Number(n % 58n)] + out;
    n /= 58n;
  }
  for (const b of bytes) {
    if (b !== 0) break;
    out = "1" + out;
  }
  return out;
}

// Reusable scratch buffer for isPublicKey (single-threaded JS; never escapes the function)
const PUBKEY_SCRATCH = new Uint8Array(33);

// A real public key decodes to exactly 32 bytes (anything else, like a 64-byte secret key, does not)
export function isPublicKey(str) {
  if (typeof str !== "string") return false;
  const len = str.length;
  if (len < 32 || len > 44) return false;
  let zeros = 0;
  while (zeros < len && str.charCodeAt(zeros) === 49) zeros++;
  if (zeros > 32) return false;
  PUBKEY_SCRATCH.fill(0);
  let length = 0;
  for (let i = zeros; i < len; i++) {
    const code = str.charCodeAt(i);
    if (code >= 128) return false;
    let carry = BASE58_MAP[code];
    if (carry < 0) return false;
    let j = 0;
    for (let k = 32; (carry !== 0 || j < length) && k >= 0; k--, j++) {
      carry += 58 * PUBKEY_SCRATCH[k];
      PUBKEY_SCRATCH[k] = carry & 255;
      carry >>>= 8;
    }
    if (carry !== 0) return false;
    length = j;
  }
  let start = 33 - length;
  while (start < 33 && PUBKEY_SCRATCH[start] === 0) start++;
  return zeros + (33 - start) === 32;
}

// Program-derived addresses must NOT be valid ed25519 points
function isOnCurve(bytes) {
  let y = 0n;
  for (let i = 31; i >= 0; i--) {
    y = (y << 8n) | BigInt(i === 31 ? bytes[i] & 0x7f : bytes[i]);
  }
  y %= P;
  const y2 = (y * y) % P;
  const u = (y2 - 1n + P) % P;
  if (u === 0n) return true;
  const v = (D * y2 + 1n) % P;
  // In ed25519 v is never 0 mod P, and v^(P-1) ≡ 1, so (u/v)^((P-1)/2) ≡ (u*v)^((P-1)/2) mod P:
  // skips a full 255-bit modular inversion on every bump check.
  return modPow((u * v) % P, HALF_P_MINUS_1) === 1n;
}

export async function findProgramAddress(seeds, programId) {
  let seedLen = 0;
  for (const part of seeds) seedLen += part.length;
  const data = new Uint8Array(seedLen + 1 + programId.length + PDA_SUFFIX.length);
  let offset = 0;
  for (const part of seeds) {
    data.set(part, offset);
    offset += part.length;
  }
  const bumpOffset = offset++;
  data.set(programId, offset);
  offset += programId.length;
  data.set(PDA_SUFFIX, offset);
  for (let bump = 255; bump >= 0; bump--) {
    data[bumpOffset] = bump;
    const digest = new Uint8Array(await crypto.subtle.digest("SHA-256", data));
    if (!isOnCurve(digest)) return base58Encode(digest);
  }
  return null;
}

// Both possible token accounts: one call then covers normal and Token-2022 mints
export async function deriveTokenAccounts(wallet, mint) {
  if (!isPublicKey(wallet) || !isPublicKey(mint)) return null;
  const owner = base58Decode(wallet);
  const mintBytes = base58Decode(mint);
  const ataProgram = base58Decode(PROGRAMS.ATA);
  return Promise.all([PROGRAMS.TOKEN, PROGRAMS.TOKEN_2022].map((program) =>
    findProgramAddress([owner, base58Decode(program), mintBytes], ataProgram)
  ));
}

// `accounts` is getMultipleAccounts' jsonParsed `value` array. No account means a zero balance.
export function parseTokenAccounts(accounts) {
  if (!Array.isArray(accounts)) return null;
  for (const account of accounts) {
    const amount = account?.data?.parsed?.info?.tokenAmount;
    if (amount && /^\d+$/.test(String(amount.amount)) && Number.isInteger(amount.decimals)) {
      return { raw: String(amount.amount), decimals: amount.decimals };
    }
  }
  return { raw: "0", decimals: null };
}

// Percent of a raw token amount, rounded down so a fill can never exceed the balance.
// BigInt keeps full precision (a large balance doesn't fit in a JS number).
export function percentOfRaw(raw, percent) {
  const match = /^(\d+)(?:\.(\d{1,4}))?$/.exec(String(percent));
  if (!match || !/^\d+$/.test(String(raw))) return "0";
  const scaledPercent = BigInt(match[1] + (match[2] || "").padEnd(4, "0")); // 4 decimals, so 100% = 1000000
  return ((BigInt(raw) * scaledPercent) / 1000000n).toString();
}

export function rawToDecimal(raw, decimals) {
  const digits = String(raw).padStart((decimals || 0) + 1, "0");
  if (!decimals) return digits;
  const whole = digits.slice(0, -decimals);
  const fraction = digits.slice(-decimals).replace(/0+$/, "");
  return fraction ? `${whole}.${fraction}` : whole;
}

export const solana = Object.freeze({
  PROGRAMS,
  base58Decode,
  base58Encode,
  isPublicKey,
  findProgramAddress,
  deriveTokenAccounts,
  parseTokenAccounts,
  percentOfRaw,
  rawToDecimal,
});
