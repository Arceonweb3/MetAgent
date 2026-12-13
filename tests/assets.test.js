// One combined asset folder: runtime files live in assets/icons and assets/fonts (shipped),
// design sources in assets/design (never shipped); the old top-level folders are gone.
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { ROOT } from "./load.js";

const manifest = JSON.parse(fs.readFileSync(path.join(ROOT, "src/manifest.json"), "utf8"));
const read = (file) => fs.readFileSync(path.join(ROOT, file), "utf8");

test("icons/ and design/ only exist under assets/", () => {
  for (const old of ["icons", "design"]) assert.equal(fs.existsSync(path.join(ROOT, old)), false, old);
  for (const dir of ["assets/icons", "assets/fonts", "assets/design"]) assert.ok(fs.existsSync(path.join(ROOT, dir)), dir);
});

test("manifest icons and web-accessible images point into assets/icons", () => {
  const paths = [...Object.values(manifest.icons), ...Object.values(manifest.action.default_icon)];
  for (const p of paths) {
    assert.match(p, /^assets\/icons\//);
    assert.ok(fs.existsSync(path.join(ROOT, p)), p);
  }
  const war = manifest.web_accessible_resources.flatMap((w) => w.resources);
  assert.ok(war.includes("assets/icons/logos/default.png"));
  assert.ok(!war.some((r) => r.startsWith("icons/")));
});

test("the build ships assets/icons and assets/fonts but not assets/design", () => {
  const dirs = read("scripts/build.js").match(/STATIC_DIRS = \[([^\]]*)\]/)[1];
  assert.match(dirs, /"assets\/icons"/);
  assert.match(dirs, /"assets\/fonts"/);
  assert.doesNotMatch(dirs, /"assets"|"assets\/design"|"icons"/);
});
