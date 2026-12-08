// Bundled fonts (assets/fonts/, src/ui/fonts.js): files, manifest wiring, the CSS variable,
// and registerFonts() against a stub FontFaceSet (lazy, no duplicates, no runtime = no-op).
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { ROOT } from "./load.js";

const FILES = ["MonaSans", "NotoSansSC", "NotoSansTC", "NotoSansJP", "NotoSansKR", "NotoSansThai"];
const FAMILIES = ["Mona Sans", "Noto Sans SC", "Noto Sans TC", "Noto Sans JP", "Noto Sans KR", "Noto Sans Thai"]
  .map((n) => `MetAgent ${n}`);

class StubFontFace {
  constructor(family, source, desc) {
    Object.assign(this, { family, source, ...desc, status: "unloaded" });
  }
  load() { throw new Error("registerFonts must not load faces"); }
}
const stubDoc = () => {
  const faces = [];
  return { faces, fonts: { add: (f) => faces.push(f), forEach: (cb) => faces.forEach(cb) } };
};

// protocol.js reads `chrome` when it is first imported, so the stub must exist before that
globalThis.chrome = { runtime: { id: "test", getURL: (p) => `chrome-extension://test/${p}` } };
globalThis.FontFace = /** @type {any} */ (StubFontFace);
const { registerFonts } = await import("../src/ui/fonts.js");

test("every bundled font is a WOFF2 file with its SIL OFL licence beside it", () => {
  const dir = path.join(ROOT, "assets/fonts");
  for (const name of FILES) {
    const head = fs.readFileSync(path.join(dir, `${name}.woff2`)).subarray(0, 4).toString("latin1");
    assert.equal(head, "wOF2", name);
  }
  const licences = fs.readdirSync(dir).filter((f) => /^OFL.*\.txt$/.test(f));
  assert.ok(licences.length >= 1);
  for (const f of licences) assert.match(fs.readFileSync(path.join(dir, f), "utf8"), /SIL Open Font License, Version 1\.1/);
});

test("the fonts are web-accessible and copied and packaged with the build", () => {
  const manifest = JSON.parse(fs.readFileSync(path.join(ROOT, "src/manifest.json"), "utf8"));
  const war = manifest.web_accessible_resources.flatMap((w) => w.resources);
  assert.ok(war.includes("assets/fonts/*.woff2"));
  assert.match(fs.readFileSync(path.join(ROOT, "scripts/build.js"), "utf8"), /STATIC_DIRS = \[[^\]]*"assets\/fonts"/);
  assert.match(fs.readFileSync(path.join(ROOT, "scripts/package.js"), "utf8"), /INPUTS = \[[^\]]*"assets\/fonts"/);
});

test("--metagent-font-ticker lists the bundled families in order, then system and emoji fonts", () => {
  const css = fs.readFileSync(path.join(ROOT, "styles/base.css"), "utf8");
  const m = css.match(/--metagent-font-ticker:([^;]+);/);
  assert.ok(m, "variable defined in base.css");
  const stack = m[1].split(",").map((s) => s.trim().replace(/^"|"$/g, ""));
  assert.deepEqual(stack.slice(0, 6), FAMILIES);
  assert.ok(stack.includes("sans-serif") && stack.includes("Apple Color Emoji"));
});

test("registerFonts adds the six lazy faces once, from extension URLs", () => {
  const doc = stubDoc();
  assert.equal(registerFonts(/** @type {any} */ (doc)), true);
  assert.deepEqual(doc.faces.map((f) => f.family), FAMILIES);
  assert.ok(doc.faces.every((f) => f.status === "unloaded"));
  assert.match(doc.faces[0].source, /chrome-extension:\/\/test\/assets\/fonts\/MonaSans\.woff2/);
  assert.equal(doc.faces[0].stretch, "75% 125%");
  registerFonts(/** @type {any} */ (doc));
  assert.equal(doc.faces.length, 6, "second call adds nothing");
});

test("registerFonts skips families already on the document (scanner + Quick Fill bundles)", () => {
  const doc = stubDoc();
  doc.faces.push(new StubFontFace("MetAgent Mona Sans", "x", {}));
  registerFonts(/** @type {any} */ (doc));
  assert.equal(doc.faces.filter((f) => f.family === "MetAgent Mona Sans").length, 1);
  assert.equal(doc.faces.length, 6);
});

test("registerFonts is a no-op without a FontFaceSet", () => {
  assert.equal(registerFonts(/** @type {any} */ ({})), false);
  assert.equal(registerFonts(/** @type {any} */ (null)), false);
});
