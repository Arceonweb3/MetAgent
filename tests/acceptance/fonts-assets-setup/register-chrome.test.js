// registerFonts with chrome.runtime available (fake), on a fake document
import test from "node:test";
import assert from "node:assert/strict";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { REPO, FACES, unquote, range } from "./common.js";
import { installFontFace, fakeDoc } from "./stubs.js";

const BASE = "chrome-extension://benchabcdefghijklmnop/";
globalThis.chrome = { runtime: { id: "benchabcdefghijklmnop", getURL: (p) => BASE + String(p).replace(/^\//, "") } };
const made = installFontFace();
const { registerFonts } = await import(pathToFileURL(path.join(REPO, "src/ui/fonts.js")).href);
const { doc, set, loadCalls } = fakeDoc();

test("registerFonts(doc) adds exactly the six families, once, also when called twice", () => {
  assert.equal(typeof registerFonts, "function", "registerFonts is exported");
  registerFonts(doc);
  const first = [...set].map((f) => unquote(f.family)).sort();
  assert.deepEqual(first, FACES.map((f) => f.family).sort(), "six faces with the exact family names");
  registerFonts(doc);
  assert.equal(set.size, 6, `second call adds no duplicates (faces: ${set.size})`);
});

test("each face points at its bundled extension URL with the right descriptors", () => {
  for (const f of FACES) {
    const face = [...set].find((x) => unquote(x.family) === f.family);
    assert.ok(face, f.family);
    const src = typeof face.source === "string" ? face.source : "(binary source)";
    assert.ok(src.includes(BASE + "assets/fonts/" + f.file), `${f.family} source uses chrome.runtime.getURL("assets/fonts/${f.file}") (got ${src})`);
    assert.deepEqual(range(face.descriptors.weight), f.weight, `${f.family} weight (got ${face.descriptors.weight})`);
    if (f.stretch) assert.deepEqual(range(face.descriptors.stretch), f.stretch, `${f.family} stretch (got ${face.descriptors.stretch})`);
  }
});

test("faces are lazy: nothing is loaded at registration", () => {
  for (const face of made) assert.equal(face.loadCalls, 0, `${face.family} load() not called`);
  for (const face of set) assert.equal(face.status, "unloaded");
  assert.equal(loadCalls.length, 0, "document.fonts.load not called");
});
