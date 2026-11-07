const test = require("node:test");
const assert = require("node:assert/strict");
const { loadMetAgent } = require("./load");

const M = loadMetAgent(["src/config.js", "src/ui/helpers.js"]);

// Just enough of an element for flashLabel: markup, text and the style attribute
function fakeEl(html, style = null) {
  const attrs = style == null ? {} : { style };
  return {
    innerHTML: html,
    set textContent(v) { this.innerHTML = v; },
    get textContent() { return this.innerHTML; },
    getAttribute: (k) => (k in attrs ? attrs[k] : null),
    setAttribute: (k, v) => { attrs[k] = v; },
    removeAttribute: (k) => { delete attrs[k]; },
    attrs,
  };
}

const wait = (ms) => new Promise((r) => setTimeout(r, ms));

test("flashLabel restores the original label after a second click during the flash", async () => {
  const el = fakeEl("<span>7xKX…3b4R</span>");
  M.flashLabel(el, "Copied!", 30);
  await wait(10);
  M.flashLabel(el, "Copied!", 30); // second click while "Copied!" is showing
  assert.equal(el.innerHTML, "Copied!");
  await wait(50);
  assert.equal(el.innerHTML, "<span>7xKX…3b4R</span>", "the label from before the first click comes back");
});

test("flashLabel restores the inline style a show function changed", async () => {
  const el = fakeEl("addr", "color: grey");
  M.flashLabel(el, (e) => {
    e.textContent = "Copied ✓";
    e.setAttribute("style", "color: green");
  }, 20);
  assert.equal(el.getAttribute("style"), "color: green");
  await wait(40);
  assert.equal(el.innerHTML, "addr");
  assert.equal(el.getAttribute("style"), "color: grey");

  const bare = fakeEl("x");
  M.flashLabel(bare, (e) => e.setAttribute("style", "font-weight: bold"), 10);
  await wait(30);
  assert.equal(bare.getAttribute("style"), null, "an element without a style attribute gets none back");
});
