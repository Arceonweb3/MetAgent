import test from "node:test";
import assert from "node:assert/strict";
import { loadMetAgent, CORE } from "./load.js";

const M = loadMetAgent(CORE);

test("escapeHtml neutralizes HTML in token names", () => {
  assert.equal(
    M.escapeHtml(`<img src=x onerror="alert(1)">'&`),
    "&lt;img src=x onerror=&quot;alert(1)&quot;&gt;&#39;&amp;"
  );
});

test("escapeHtml handles null, numbers and plain text", () => {
  assert.equal(M.escapeHtml(null), "");
  assert.equal(M.escapeHtml(undefined), "");
  assert.equal(M.escapeHtml(25), "25");
  assert.equal(M.escapeHtml("POPCAT"), "POPCAT");
});

test("formatUSD uses K/M/B suffixes", () => {
  assert.equal(M.formatUSD(1500), "$1.50K");
  assert.equal(M.formatUSD(2_500_000), "$2.50M");
  assert.equal(M.formatUSD(3_000_000_000), "$3.00B");
  assert.equal(M.formatUSD(null), "—");
});

test("formatUSD keeps the sign of a negative amount", () => {
  assert.equal(M.formatUSD(-1500), "-$1.50K");
  assert.equal(M.formatUSD(-12.5), "-$12.50");
  assert.equal(M.formatUSD(-0.005), "-<$0.01");
  assert.equal(M.formatUSD(-0.0001), "$0.00", "too small to show a sign");
  assert.equal(M.formatUSD("-3"), "-$3.00");
});

test("truncateAddr keeps first and last 4 characters on Solana and 6+4 with ellipsis on EVM", () => {
  assert.equal(M.truncateAddr("EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v"), "EPjF...Dt1v");
  assert.equal(M.truncateAddr("0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913"), "0x8335…2913");
});

test("formatFeeRate supports optional allowZero", () => {
  assert.equal(M.formatFeeRate(0), "—");
  assert.equal(M.formatFeeRate(0, { allowZero: true }), "0.00%");
  assert.equal(M.formatFeeRate(-1, { allowZero: true }), "—");
});

test("IGNORE_EVM_ADDRESSES_LOWER contains sentinel EVM addresses", () => {
  assert.equal(M.IGNORE_EVM_ADDRESSES_LOWER.has("0x0000000000000000000000000000000000000000"), true);
  assert.equal(M.IGNORE_EVM_ADDRESSES_LOWER.has("0x000000000000000000000000000000000000dead"), true);
  assert.equal(M.IGNORE_EVM_ADDRESSES_LOWER.has("0xeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeee"), true);
  assert.equal(M.IGNORE_EVM_ADDRESSES_LOWER.has("0xca11bde05977b3631167028862be2a173976ca11"), true);
});

test("html`` escapes every value but keeps nested html``, arrays of it and rawHtml", () => {
  const evil = `<img src=x onerror="alert(1)">`;
  const out = String(M.html`<b title="${evil}">${evil}</b>${[M.html`<i>${"a&b"}</i>`, "<u>"]}${M.rawHtml("<hr>")}${null}${false}${0}`);
  assert.equal(out, `<b title="&lt;img src=x onerror=&quot;alert(1)&quot;&gt;">&lt;img src=x onerror=&quot;alert(1)&quot;&gt;</b><i>a&amp;b</i>&lt;u&gt;<hr>0`);
  // Works like a string where one is expected
  assert.equal(`${M.html`<p>${"x"}</p>`}`, "<p>x</p>");
});

test("formatUSD handles rounding boundaries without $1000.00 or $1000.00K, and formatPctChange avoids -0.0%", () => {
  assert.equal(M.formatUSD(999.999), "$1.00K");
  assert.equal(M.formatUSD(-999.999), "-$1.00K");
  assert.equal(M.formatUSD(999_999.999), "$1.00M");
  assert.equal(M.formatUSD(999_999_999.999), "$1.00B");
  assert.equal(M.formatPctChange(-0.02), `<span class="metagent-green">+0.0%</span>`);
});

test("formatters reject empty strings and non-finite values cleanly", () => {
  assert.equal(M.formatUSD(""), "—");
  assert.equal(M.formatUSD(Infinity), "—");
  assert.equal(M.formatUSD(-Infinity), "—");
  assert.equal(M.formatFeeRate(""), "—");
  assert.equal(M.formatFeeRate(Infinity), "—");
  assert.equal(M.formatPctChange(Infinity), "");
  assert.equal(M.formatPctChange(-Infinity), "");
});
