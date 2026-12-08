// registerFonts without chrome.runtime (plain node / unit sandbox)
import test from "node:test";
import assert from "node:assert/strict";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { REPO } from "./common.js";
import { installFontFace, fakeDoc } from "./stubs.js";

const url = pathToFileURL(path.join(REPO, "src/ui/fonts.js")).href;

test("importing and calling registerFonts() in plain node does not throw", async () => {
  delete globalThis.chrome; delete globalThis.browser;
  const mod = await import(url);
  assert.equal(typeof mod.registerFonts, "function");
  assert.doesNotThrow(() => mod.registerFonts());
});

test("registerFonts(doc) without chrome.runtime does not throw and makes no load", async () => {
  delete globalThis.chrome; delete globalThis.browser;
  const made = installFontFace();
  const { registerFonts } = await import(url);
  const { doc, loadCalls } = fakeDoc();
  assert.doesNotThrow(() => registerFonts(doc));
  assert.doesNotThrow(() => registerFonts(doc));
  for (const face of made) assert.equal(face.loadCalls, 0);
  assert.equal(loadCalls.length, 0);
});

test("registerFonts with chrome present but chrome.runtime missing does not throw", async () => {
  globalThis.chrome = {};
  installFontFace();
  const { registerFonts } = await import(url + "?nr");
  const { doc } = fakeDoc();
  assert.doesNotThrow(() => registerFonts(doc));
});
