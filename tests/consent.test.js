import assert from "node:assert/strict";
import test from "node:test";

let granted = /** @type {any} */ ([]), prompts = [], answer = true, base = "moz-extension://id/";
globalThis.browser = /** @type {any} */ ({
  runtime: { id: "x", getURL: () => base },
  permissions: {
    getAll: async () => { if (granted === "fail") throw new Error("x"); return granted ? { permissions: [], data_collection: granted } : { permissions: [] }; },
    request: async (what) => { prompts.push(what); return answer; },
  },
});
const { DATA, dataAllowed, requestData } = await import("../src/shared/consent.js");

test("Firefox: optional data is sent only when granted, and any doubt counts as no", async () => {
  for (const [state, want] of [[[], false], [[DATA.auth], true], [[DATA.technical], false], [null, false], ["fail", false]]) {
    granted = state;
    assert.equal(await dataAllowed(DATA.auth), want, String(state));
  }
  const asked = requestData(DATA.auth);
  assert.deepEqual(prompts, [{ data_collection: ["authenticationInfo"] }]); // before any await: Firefox needs the click
  assert.equal(await asked, true);
  answer = false;
  assert.equal(await requestData(DATA.technical), false);
});

test("Chromium: always allowed and never asked", async () => {
  base = "chrome-extension://id/"; granted = null; prompts = [];
  assert.equal(await dataAllowed(DATA.auth), true);
  assert.equal(await requestData(DATA.auth), true);
  assert.equal(prompts.length, 0);
});
