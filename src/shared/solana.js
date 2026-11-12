/* ──────────────────────────────────────────────────────────────
   MetAgent — Solana Address & Amount Helpers
   Loaded by the background (balance reads) and the Quick Fill
   content scripts, so keep it free of DOM code.

   A wallet's token balance lives in a separate "associated token
   account" whose address can be calculated from wallet + mint.
   Reading that account directly avoids getTokenAccountsByOwner,
   which public RPCs reject or answer in seconds.
   ────────────────────────────────────────────────────────────── */

var MetAgent = (typeof window !== "undefined" ? window : self).MetAgent =
  (typeof window !== "undefined" ? window : self).MetAgent || {};

MetAgent.solana = (function() {
  const ALPHABET = "123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz";
  // The token programs (normal SPL and Token-2022) and the associated-token-account program.
  // The one definition: the rug check (mint owner) and the ignore list read them from here.
  const PROGRAMS = Object.freeze({
    TOKEN: "TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA",
    TOKEN_2022: "TokenzQdBNbLqP5VEhdkAS6EPFLC1PHnBqCXEpPxuEb",
    ATA: "ATokenGPvbdGVxr1b2hvZbsiqW5xWH25efTNsLJA8knL",
  });

  // Field prime and curve constant of ed25519
  const P = 2n ** 255n - 19n;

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

  function base58Decode(str) {
    if (typeof str !== "string" || !str) return null;
    let n = 0n;
    for (const c of str) {
      const i = ALPHABET.indexOf(c);
      if (i < 0) return null;
      n = n * 58n + BigInt(i);
    }
    const bytes = [];
    while (n > 0n) {
      bytes.unshift(Number(n & 255n));
      n >>= 8n;
    }
    for (const c of str) {
      if (c !== "1") break;
      bytes.unshift(0);
    }
    return new Uint8Array(bytes);
  }

  function base58Encode(bytes) {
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

  // A real public key decodes to exactly 32 bytes (anything else, like a 64-byte secret key, does not)
  function isPublicKey(str) {
    if (typeof str !== "string" || str.length < 32 || str.length > 44) return false;
    const bytes = base58Decode(str);
    return !!bytes && bytes.length === 32;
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
    const v = (D * y2 + 1n) % P;
    const x2 = (u * modInv(v)) % P;
    if (x2 === 0n) return true;
    return modPow(x2, (P - 1n) / 2n) === 1n; // Euler's criterion: x2 has a square root
  }

  async function findProgramAddress(seeds, programId) {
    const suffix = new TextEncoder().encode("ProgramDerivedAddress");
    for (let bump = 255; bump >= 0; bump--) {
      const parts = [...seeds, new Uint8Array([bump]), programId, suffix];
      const total = parts.reduce((sum, part) => sum + part.length, 0);
      const data = new Uint8Array(total);
      let offset = 0;
      for (const part of parts) {
        data.set(part, offset);
        offset += part.length;
      }
      const digest = new Uint8Array(await crypto.subtle.digest("SHA-256", data));
      if (!isOnCurve(digest)) return base58Encode(digest);
    }
    return null;
  }

  // Both possible token accounts: one call then covers normal and Token-2022 mints
  async function deriveTokenAccounts(wallet, mint) {
    if (!isPublicKey(wallet) || !isPublicKey(mint)) return null;
    const owner = base58Decode(wallet);
    const mintBytes = base58Decode(mint);
    const ataProgram = base58Decode(PROGRAMS.ATA);
    return Promise.all([PROGRAMS.TOKEN, PROGRAMS.TOKEN_2022].map((program) =>
      findProgramAddress([owner, base58Decode(program), mintBytes], ataProgram)
    ));
  }

  // `accounts` is getMultipleAccounts' jsonParsed `value` array. No account means a zero balance.
  function parseTokenAccounts(accounts) {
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
  function percentOfRaw(raw, percent) {
    const match = /^(\d+)(?:\.(\d{1,4}))?$/.exec(String(percent));
    if (!match || !/^\d+$/.test(String(raw))) return "0";
    const scaledPercent = BigInt(match[1] + (match[2] || "").padEnd(4, "0")); // 4 decimals, so 100% = 1000000
    return ((BigInt(raw) * scaledPercent) / 1000000n).toString();
  }

  function rawToDecimal(raw, decimals) {
    const digits = String(raw).padStart((decimals || 0) + 1, "0");
    if (!decimals) return digits;
    const whole = digits.slice(0, -decimals);
    const fraction = digits.slice(-decimals).replace(/0+$/, "");
    return fraction ? `${whole}.${fraction}` : whole;
  }

  return {
    PROGRAMS,
    base58Decode,
    base58Encode,
    isPublicKey,
    isOnCurve,
    findProgramAddress,
    deriveTokenAccounts,
    parseTokenAccounts,
    percentOfRaw,
    rawToDecimal,
  };
})();
