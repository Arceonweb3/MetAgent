// Local PBKDF2 + AES-256-GCM encrypted account vault (zero external dependencies)
import { isObj } from "../shared/protocol.js";

export const VAULT_CONFIG = Object.freeze({
  iterations: 600_000,
  minPasswordLen: 8,
  maxPasswordLen: 128,
  autoLockOptions: Object.freeze([0, 15, 60]),
});

const enc = new TextEncoder();
const dec = new TextDecoder();
const AAD = enc.encode("metagent-vault-v1");

function b64url(bytes) {
  let s = "";
  for (const b of bytes) s += String.fromCharCode(b);
  return btoa(s).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

function fromB64url(text) {
  return Uint8Array.from(atob(text.replace(/-/g, "+").replace(/_/g, "/")), (c) => c.charCodeAt(0));
}

/** @param {unknown} pw @returns {"bad_password" | "password_short" | "password_long" | null} */
export function validatePassword(pw) {
  if (typeof pw !== "string") return "bad_password";
  if (pw.length < VAULT_CONFIG.minPasswordLen) return "password_short";
  if (pw.length > VAULT_CONFIG.maxPasswordLen) return "password_long";
  return null;
}

/** @param {any} v */
export function isVaultBlob(v) {
  return isObj(v) && v.v === 1 && isObj(v.kdf) && v.kdf.name === "PBKDF2" && v.kdf.hash === "SHA-256" &&
    Number.isInteger(v.kdf.iter) && v.kdf.iter >= 1000 && v.kdf.iter <= 2_000_000 &&
    typeof v.salt === "string" && v.salt.length >= 16 &&
    typeof v.iv === "string" && v.iv.length >= 12 &&
    typeof v.ct === "string" && v.ct.length >= 24 &&
    typeof v.accountId === "string" && !!v.accountId;
}

async function deriveRawKey(password, saltBytes, iter, subtle) {
  const ikm = await subtle.importKey("raw", enc.encode(password), "PBKDF2", false, ["deriveBits"]);
  const bits = await subtle.deriveBits(
    { name: "PBKDF2", hash: "SHA-256", salt: saltBytes, iterations: iter },
    ikm, 256
  );
  return new Uint8Array(bits);
}

/**
 * Encrypts `account` with an already-derived 256-bit AES-GCM key.
 * @param {any} account @param {Uint8Array} rawKeyBytes @param {string} saltB64 @param {number} iter @param {Crypto} [cryptoImpl]
 */
async function sealWithRawKey(account, rawKeyBytes, saltB64, iter, cryptoImpl = crypto) {
  const iv = cryptoImpl.getRandomValues(new Uint8Array(12));
  const aesKey = await cryptoImpl.subtle.importKey("raw", new Uint8Array(rawKeyBytes), { name: "AES-GCM" }, false, ["encrypt"]);
  const ct = await cryptoImpl.subtle.encrypt(
    { name: "AES-GCM", iv, additionalData: AAD, tagLength: 128 },
    aesKey, enc.encode(JSON.stringify(account))
  );
  return {
    v: 1,
    kdf: { name: "PBKDF2", hash: "SHA-256", iter },
    salt: saltB64,
    iv: b64url(iv),
    ct: b64url(new Uint8Array(ct)),
    accountId: account.accountId,
    createdAt: typeof account.createdAt === "number" && account.createdAt > 0 ? Math.floor(account.createdAt) : Date.now(),
  };
}

/**
 * Re-encrypts `account` using the unlocked session's cached derived key material.
 * @param {any} account @param {{ keyB64: string, salt: string, iter: number }} material @param {Crypto} [cryptoImpl]
 */
export function resealVault(account, material, cryptoImpl = crypto) {
  return sealWithRawKey(account, fromB64url(material.keyB64), material.salt, material.iter, cryptoImpl);
}

/**
 * Derives a key from `password` and encrypts `account` into a new vault blob.
 * @param {any} account @param {string} password @param {{ iterations?: number, cryptoImpl?: Crypto }} [opts]
 */
export async function sealVault(account, password, { iterations = VAULT_CONFIG.iterations, cryptoImpl = crypto } = {}) {
  const salt = cryptoImpl.getRandomValues(new Uint8Array(16));
  const rawKey = await deriveRawKey(password, salt, iterations, cryptoImpl.subtle);
  const saltB64 = b64url(salt);
  const vault = await sealWithRawKey(account, rawKey, saltB64, iterations, cryptoImpl);
  return { vault, sessionMaterial: { keyB64: b64url(rawKey), salt: saltB64, iter: iterations } };
}

/**
 * Decrypts a vault blob with `password`, returning `{ account, sessionMaterial }` or `null`.
 * @param {any} vault @param {string} password @param {{ cryptoImpl?: Crypto }} [opts]
 */
export async function openVault(vault, password, { cryptoImpl = crypto } = {}) {
  if (!isVaultBlob(vault) || typeof password !== "string" || !password) return null;
  try {
    const salt = fromB64url(vault.salt);
    const iv = fromB64url(vault.iv);
    const ct = fromB64url(vault.ct);
    if (iv.length !== 12) return null;
    const rawKey = await deriveRawKey(password, salt, vault.kdf.iter, cryptoImpl.subtle);
    const aesKey = await cryptoImpl.subtle.importKey("raw", rawKey, { name: "AES-GCM" }, false, ["decrypt"]);
    const pt = await cryptoImpl.subtle.decrypt(
      { name: "AES-GCM", iv, additionalData: AAD, tagLength: 128 },
      aesKey, ct
    );
    const account = JSON.parse(dec.decode(pt));
    if (!isObj(account)) return null;
    return { account, sessionMaterial: { keyB64: b64url(rawKey), salt: vault.salt, iter: vault.kdf.iter } };
  } catch {
    return null;
  }
}
