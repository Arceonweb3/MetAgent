import test, { beforeEach } from "node:test";
import assert from "node:assert/strict";
import { tokenLogos, fillMissingLogos, jupiterLogoUrl, logoMints, resetTokenLogos } from "../src/bg/logos.js";
import { dlmmLpPosition, dlmmPoolMeta, dammLpPosition } from "../src/bg/wallet/mappers.js";

const SOL = "So11111111111111111111111111111111111111112";
const USDC = "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v";
const JUP = "JUPyiwrYJFskUPiHa7hkeR8VUtAeFoSYbKedZNsDvCN";
const icon = (m) => `https://static.datapi.jup.ag/token-icons/${m}.webp`;

/** @type {string[][]} mints of each proxy call */
let calls;
let answer; // (mints) => Response

beforeEach(() => {
  resetTokenLogos();
  calls = [];
  answer = (mints) => Response.json({ logos: Object.fromEntries(mints.map((m) => [m, icon(m)])) });
  globalThis.fetch = async (url) => {
    const u = new URL(String(url));
    assert.equal(u.pathname, "/v1/token-logos");
    const mints = u.searchParams.get("mints").split(",");
    calls.push(mints);
    return answer(mints);
  };
});

test("jupiterLogoUrl keeps only https icons on Jupiter's image host", () => {
  assert.equal(jupiterLogoUrl(`  ${icon(SOL)} `), icon(SOL));
  assert.equal(jupiterLogoUrl("https://STATIC.datapi.jup.ag/a.png"), "https://STATIC.datapi.jup.ag/a.png");
  for (const bad of [null, 3, "", "http://static.datapi.jup.ag/a.png", "https://ipfs.io/ipfs/x", "javascript:alert(1)", "data:image/png;base64,AA", "not a url"]) {
    assert.equal(jupiterLogoUrl(bad), null, String(bad));
  }
});

test("logoMints keeps distinct valid Solana addresses only", () => {
  assert.deepEqual(logoMints([SOL, SOL, "", "nope", 7, null, USDC]), [SOL, USDC]);
  assert.deepEqual(logoMints("SOL"), []);
});

test("tokenLogos asks once, then answers from memory", async () => {
  assert.deepEqual(await tokenLogos([SOL, USDC]), { [SOL]: icon(SOL), [USDC]: icon(USDC) });
  assert.deepEqual(await tokenLogos([USDC, SOL]), { [SOL]: icon(SOL), [USDC]: icon(USDC) });
  assert.equal(calls.length, 1);
});

test("tokenLogos drops logos from other hosts, even when the proxy sends them", async () => {
  answer = () => Response.json({ logos: { [SOL]: "https://evil.example/x.png", [USDC]: icon(USDC) } });
  assert.deepEqual(await tokenLogos([SOL, USDC]), { [SOL]: null, [USDC]: icon(USDC) });
});

test("tokenLogos never rejects, and a failure is asked again next time", async () => {
  answer = () => new Response("", { status: 502 });
  assert.deepEqual(await tokenLogos([SOL]), { [SOL]: null });
  globalThis.fetch = async () => { throw new TypeError("offline"); };
  assert.deepEqual(await tokenLogos([SOL]), { [SOL]: null });
  globalThis.fetch = async (url) => {
    calls.push(new URL(String(url)).searchParams.get("mints").split(","));
    return Response.json({ logos: { [SOL]: icon(SOL) } });
  };
  assert.deepEqual(await tokenLogos([SOL]), { [SOL]: icon(SOL) });
});

test("tokenLogos with no valid mints makes no request", async () => {
  assert.deepEqual(await tokenLogos(undefined), {});
  assert.deepEqual(await tokenLogos([]), {});
  assert.equal(calls.length, 0);
});

test("tokenLogos splits more than 100 mints over several calls", async () => {
  const mints = Array.from({ length: 150 }, (_, i) => `${"1".repeat(31)}${"ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz"[i % 49]}${i}`.slice(0, 44));
  const valid = logoMints(mints);
  const got = await tokenLogos(mints);
  assert.equal(Object.keys(got).length, valid.length);
  assert.ok(calls.every((c) => c.length <= 100));
  assert.equal(calls.flat().length, valid.length);
});

const dpool = (baseLogo, quoteLogo) => ({ baseMint: SOL, quoteMint: USDC, baseLogo, quoteLogo });

test("fillMissingLogos fills only sides without a CoinGecko logo", async () => {
  const cg = "https://coin-images.coingecko.com/coins/images/1/small/x.png";
  const [p] = await fillMissingLogos([dpool(cg, null)]);
  assert.equal(p.baseLogo, cg);
  assert.equal(p.quoteLogo, icon(USDC));
  assert.deepEqual(calls, [[USDC]]);
});

test("fillMissingLogos makes no call when every side has a logo", async () => {
  const pools = [dpool("https://assets.geckoterminal.com/a.png", "https://assets.geckoterminal.com/b.png")];
  assert.equal(await fillMissingLogos(pools), pools);
  assert.equal(calls.length, 0);
});

test("fillMissingLogos gives up on a slow answer and keeps the list", async () => {
  const slow = () => new Promise((resolve) => setTimeout(() => resolve({ [SOL]: icon(SOL) }), 200));
  const [p] = await fillMissingLogos([dpool(null, null)], { waitMs: 20, logos: slow });
  assert.equal(p.baseLogo, null);
  assert.equal(p.quoteLogo, null);
});

test("positions carry their token mints", () => {
  const meta = dlmmPoolMeta({ poolAddress: "p", tokenXMint: JUP, tokenX: "JUP", tokenYMint: SOL, tokenY: "SOL" });
  const dlmm = dlmmLpPosition({ positionAddress: "a" }, meta);
  assert.equal(dlmm.mintX, JUP);
  assert.equal(dlmm.mintY, SOL);
  const damm = dammLpPosition({ position_address: "b", token_x: { address: SOL, symbol: "SOL" }, token_y: { symbol: "USDC" } }, false);
  assert.equal(damm.mintX, SOL);
  assert.equal(damm.mintY, "");
});
