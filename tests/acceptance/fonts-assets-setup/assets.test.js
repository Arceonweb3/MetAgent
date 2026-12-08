// fonts-assets-setup: bundled font files, license, build output, manifest
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { readWoff2, fvarAxes, cmapCodepoints } from "./woff2.js";
import { REPO, DIST, FACES, TICKER_PREFIX, splitFamilies } from "./common.js";

const SRC = path.join(REPO, "assets", "fonts");
const COVER = {
  "MonaSans.woff2": { min: 400, text: "BTC Brötchen $ ¥ € ₿ abcxyz ABCXYZ 0123456789" },
  "NotoSansSC.woff2": { min: 25000, text: "空气币赵长娥モモちゃん" },
  "NotoSansTC.woff2": { min: 18000, text: "空氣幣趙長娥" },
  "NotoSansJP.woff2": { min: 15000, text: "モモちゃん空気" },
  "NotoSansKR.woff2": { min: 15000, text: "부캉이" },
  "NotoSansThai.woff2": { min: 200, text: "น้องวัน" },
};
const WDTH = new Set(["MonaSans.woff2", "NotoSansThai.woff2"]);

test("assets/fonts holds the six fonts and the OFL license", () => {
  assert.ok(fs.existsSync(SRC), "assets/fonts/ exists");
  for (const f of FACES) assert.ok(fs.existsSync(path.join(SRC, f.file)), `${f.file} present`);
  const ofl = fs.readdirSync(SRC).filter((n) => /^OFL.*\.txt$/.test(n));
  assert.ok(ofl.length >= 1, "an OFL*.txt license file is present");
  const text = ofl.map((n) => fs.readFileSync(path.join(SRC, n), "utf8")).join("\n");
  assert.match(text, /SIL OPEN FONT LICENSE/i, "license text is the SIL OFL");
});

for (const f of FACES) {
  test(`${f.file}: real WOFF2, variable (wght${WDTH.has(f.file) ? " + wdth" : ""}), full coverage`, () => {
    const buf = fs.readFileSync(path.join(SRC, f.file));
    assert.equal(buf.subarray(0, 4).toString("latin1"), "wOF2", "starts with wOF2");
    const tables = readWoff2(buf);
    const axes = fvarAxes(tables);
    assert.ok(axes.wght, `has a wght axis (axes: ${Object.keys(axes).join(",") || "none"})`);
    assert.ok(axes.wght.min <= f.weight[0] && axes.wght.max >= f.weight[1], `wght axis ${axes.wght.min}-${axes.wght.max} covers ${f.weight.join("-")}`);
    if (WDTH.has(f.file)) {
      assert.ok(axes.wdth, "has a wdth axis");
      assert.ok(axes.wdth.min <= f.stretch[0] && axes.wdth.max >= f.stretch[1], `wdth axis ${axes.wdth.min}-${axes.wdth.max} covers ${f.stretch.join("-")}`);
    }
    const cps = cmapCodepoints(tables);
    const c = COVER[f.file];
    assert.ok(cps.size >= c.min, `not a subset: ${cps.size} code points (want >= ${c.min})`);
    const missing = [...c.text].filter((ch) => ch.trim() && !cps.has(ch.codePointAt(0)));
    assert.deepEqual(missing, [], `draws "${c.text}"`);
  });
}

test("the build copies the fonts to dist/assets/fonts/ byte for byte", () => {
  for (const f of FACES) {
    const out = path.join(DIST, "assets", "fonts", f.file);
    assert.ok(fs.existsSync(out), `dist/assets/fonts/${f.file} exists`);
    assert.ok(fs.readFileSync(out).equals(fs.readFileSync(path.join(SRC, f.file))), `${f.file} identical to source`);
  }
});

function patternToRe(p) {
  return new RegExp("^" + p.replace(/[.+?^${}()|[\]\\]/g, "\\$&").replace(/\*/g, ".*") + "$");
}
function matchCovers(warMatches, csMatch) {
  return warMatches.some((m) => m === "<all_urls>" || m === "*://*/*" || m === csMatch
    || patternToRe(m).test(csMatch.replace(/\*/g, "x")));
}

test("dist manifest makes every font web-accessible where content scripts run", () => {
  const manifest = JSON.parse(fs.readFileSync(path.join(DIST, "manifest.json"), "utf8"));
  const csMatches = [...new Set((manifest.content_scripts || []).flatMap((c) => c.matches || []))];
  for (const f of FACES) {
    const rel = `assets/fonts/${f.file}`;
    const entries = (manifest.web_accessible_resources || []).filter((w) => (w.resources || []).some((r) => patternToRe(r).test(rel)));
    assert.ok(entries.length, `${rel} is listed in web_accessible_resources`);
    const allMatches = entries.flatMap((w) => w.matches || []);
    const uncovered = csMatches.filter((m) => !matchCovers(allMatches, m));
    assert.deepEqual(uncovered, [], `${rel} accessible on every content-script page`);
  }
});

test("the build's manifest verification passes on dist", async () => {
  const { verifyManifestAssets } = await import(pathToFileURL(path.join(REPO, "scripts", "build.js")).href);
  assert.doesNotThrow(() => verifyManifestAssets(DIST));
});

test("styles/base.css defines --metagent-font-ticker with the stack in order, then emoji fonts", () => {
  const css = fs.readFileSync(path.join(REPO, "styles", "base.css"), "utf8").replace(/\/\*[\s\S]*?\*\//g, "");
  const m = css.match(/--metagent-font-ticker\s*:\s*([^;]+);/);
  assert.ok(m, "--metagent-font-ticker is declared in base.css");
  const fams = splitFamilies(m[1]);
  assert.deepEqual(fams.slice(0, TICKER_PREFIX.length), TICKER_PREFIX);
  assert.ok(fams.slice(TICKER_PREFIX.length).some((x) => /emoji/i.test(x)), `emoji fonts follow sans-serif (got: ${fams.join(", ")})`);
});
