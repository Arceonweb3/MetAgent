import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { MASCOT_POSES } from "../src/popup/mascot-poses.js";

const committed = (pose) => fs.readFileSync(new URL(`../assets/design/mascot/metagent-mascot-${pose}.svg`, import.meta.url), "utf8");
const afterStyle = (svg) => svg.slice(svg.indexOf("</style>")).trim();

test("the popup carries idle, wave and think, each named for screen readers", () => {
  assert.deepEqual(Object.keys(MASCOT_POSES), ["idle", "wave", "think"]);
  const names = { idle: "idle", wave: "waving", think: "thinking" };
  for (const [pose, svg] of Object.entries(MASCOT_POSES)) {
    assert.match(svg, new RegExp(`role="img" aria-label="MetAgent mascot, ${names[pose]}"`));
    assert.match(svg, /class="metagent-mascot"/);
  }
});

test("every id, class and keyframe is prefixed with its pose, so poses never clash in one page", () => {
  const ids = [];
  for (const [pose, svg] of Object.entries(MASCOT_POSES)) {
    assert.doesNotMatch(svg, /\bmg-/, `${pose}: an unprefixed name is left`);
    for (const [, id] of svg.matchAll(/\bid="([^"]+)"/g)) {
      assert.ok(id.startsWith(`metagent-mascot-${pose}-`), `${pose}: id ${id}`);
      ids.push(id);
    }
    // Reduced motion stops only the mascot, not every SVG in the popup
    assert.match(svg, /prefers-reduced-motion: reduce\) \{ \.metagent-mascot \* \{ animation: none !important; \}/);
    assert.doesNotMatch(svg, /svg \* \{ animation/);
  }
  assert.equal(new Set(ids).size, ids.length, "ids are unique across poses");
});

test("the popup's poses draw the committed designs (regenerate with node assets/design/mascot/poses.mjs)", () => {
  for (const [pose, svg] of Object.entries(MASCOT_POSES)) {
    const back = svg.replaceAll(`metagent-mascot-${pose}-`, "mg-");
    assert.equal(afterStyle(back), afterStyle(committed(pose)), `${pose} is out of date`);
  }
});
