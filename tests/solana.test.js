import test from "node:test";
import assert from "node:assert/strict";
import { loadMetAgent } from "./load.js";

const { solana } = loadMetAgent(["src/shared/solana.js"]);

const WALLET = "86xCnPeV69n6t3DnyGvkKobf9FdN2H9oiVDdaMpo2MMY";
const USDC = "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v";

test("deriveTokenAccounts matches the account that exists on chain", async () => {
  // The classic account was read from mainnet with this address and returned a real USDC balance
  const accounts = await solana.deriveTokenAccounts(WALLET, USDC);
  assert.equal(accounts[0], "9SHQTA66Ekh7ZgMnKWsjxXk6DwXku8przs45E8bcEe38");
  assert.equal(accounts[1], "HdHncTSeFk9foNEBum22x4NfEGrcN3W5dxd1uPXmUKkg");
});

test("deriveTokenAccounts rejects invalid addresses", async () => {
  assert.equal(await solana.deriveTokenAccounts("nope", USDC), null);
  assert.equal(await solana.deriveTokenAccounts(WALLET, ""), null);
});

test("base58 round trip keeps leading zero bytes and handles long data and invalid input", () => {
  const bytes = solana.base58Decode("11" + "2");
  assert.equal(solana.base58Encode(bytes), "112");
  assert.equal(solana.base58Decode("0OIl"), null);
  assert.equal(solana.base58Decode("é"), null);
  assert.equal(solana.base58Decode(""), null);
  // Long instruction-sized payload (96 bytes with leading zeros)
  const payload = new Uint8Array(96);
  payload[0] = 0;
  payload[1] = 0;
  for (let i = 2; i < payload.length; i++) payload[i] = (i * 73 + 19) & 0xff;
  const encoded = solana.base58Encode(payload);
  assert.deepEqual(Array.from(solana.base58Decode(encoded)), Array.from(payload));
});

test("isPublicKey accepts 32-byte keys only", () => {
  assert.equal(solana.isPublicKey(WALLET), true);
  assert.equal(solana.isPublicKey("So11111111111111111111111111111111111111112"), true);
  assert.equal(solana.isPublicKey("1".repeat(32)), true);
  assert.equal(solana.isPublicKey("1".repeat(33)), false);
  assert.equal(solana.isPublicKey("z".repeat(44)), false); // > 2^256 - 1
  assert.equal(solana.isPublicKey("abc"), false);
  assert.equal(solana.isPublicKey("5".repeat(88)), false);
  assert.equal(solana.isPublicKey("é".repeat(32)), false);
  assert.equal(solana.isPublicKey(null), false);
});

test("parseTokenAccounts reads a jsonParsed account and treats no account as zero", () => {
  const account = { data: { parsed: { info: { tokenAmount: { amount: "561397867", decimals: 6 } } } } };
  assert.equal(solana.parseTokenAccounts([account, null]).raw, "561397867");
  assert.equal(solana.parseTokenAccounts([null, account]).decimals, 6);
  assert.equal(solana.parseTokenAccounts([null, null]).raw, "0");
  assert.equal(solana.parseTokenAccounts("bad"), null);
});

test("percentOfRaw rounds down and never exceeds the balance", () => {
  assert.equal(solana.percentOfRaw("1000", "100"), "1000");
  assert.equal(solana.percentOfRaw("1000", "50"), "500");
  assert.equal(solana.percentOfRaw("1001", "50"), "500");
  assert.equal(solana.percentOfRaw("3", "33.33"), "0");
  assert.equal(solana.percentOfRaw("1000", "0"), "0");
});

test("percentOfRaw keeps precision above the JS number limit", () => {
  // 2^53 is about 9.007e15: this balance would lose digits as a number
  assert.equal(solana.percentOfRaw("123456789012345678901", "100"), "123456789012345678901");
  assert.equal(solana.percentOfRaw("123456789012345678901", "50"), "61728394506172839450");
});

test("percentOfRaw returns 0 for invalid input", () => {
  assert.equal(solana.percentOfRaw("1000", "-5"), "0");
  assert.equal(solana.percentOfRaw("1000", "1e5"), "0");
  assert.equal(solana.percentOfRaw("abc", "50"), "0");
});

test("rawToDecimal places the decimal point and trims zeros", () => {
  assert.equal(solana.rawToDecimal("561397867", 6), "561.397867");
  assert.equal(solana.rawToDecimal("500000", 6), "0.5");
  assert.equal(solana.rawToDecimal("1000000", 6), "1");
  assert.equal(solana.rawToDecimal("5", 9), "0.000000005");
  assert.equal(solana.rawToDecimal("42", 0), "42");
});
