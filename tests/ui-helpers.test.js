import test from "node:test";
import assert from "node:assert/strict";
import { loadMetAgent } from "./load.js";

const M = loadMetAgent(["src/shared/pools.js", "src/shared/solana.js", "src/config.js", "src/ui/helpers.js"]);

// Just enough of an element for flashLabel: markup, text and the style attribute
function fakeEl(html, style = null) {
  const attrs = style == null ? {} : { style };
  return {
    innerHTML: html,
    set textContent(v) { this.innerHTML = v; },
    get textContent() { return this.innerHTML; },
    get childNodes() { const markup = this.innerHTML; return [{ markup, cloneNode() { return this; } }]; },
    replaceChildren(...nodes) { this.innerHTML = nodes.map((n) => n.markup).join(""); },
    getAttribute: (k) => (k in attrs ? attrs[k] : null),
    setAttribute: (k, v) => { attrs[k] = v; },
    removeAttribute: (k) => { delete attrs[k]; },
    attrs,
  };
}

const wait = (ms) => new Promise((r) => setTimeout(r, ms));

test("setHtml writes html`` and rawHtml() results", () => {
  const el = {};
  M.setHtml(el, M.html`<b>${"<i>"}</b>`);
  assert.equal(el.innerHTML, "<b>&lt;i&gt;</b>");
  M.setHtml(el, M.rawHtml("<svg></svg>"));
  assert.equal(el.innerHTML, "<svg></svg>");
});

test("setHtml refuses a plain string and leaves the element alone", () => {
  const el = { innerHTML: "before" };
  for (const value of ["<img src=x onerror=alert(1)>", null, undefined, { markup: "<b></b>" }]) {
    assert.throws(() => M.setHtml(el, value), { name: "TypeError" });
  }
  assert.equal(el.innerHTML, "before");
});

test("flashLabel restores a class a show function added", async () => {
  const el = fakeEl("Label");
  el.setAttribute("class", "plain");
  M.flashLabel(el, (e) => e.setAttribute("class", "plain is-copied"), 10);
  assert.equal(el.attrs.class, "plain is-copied");
  await wait(25);
  assert.equal(el.attrs.class, "plain");
});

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

// ── Title blink (src/widget/status.js) ──

function blinkPage(title) {
  const listeners = {};
  let tick = null;
  const document = {
    title, hidden: true,
    addEventListener: (type, fn) => { listeners[type] = fn; },
    removeEventListener: (type) => { delete listeners[type]; },
  };
  const Mb = loadMetAgent(["src/widget/status.js"], { globals: {
    document,
    setInterval: (fn) => { tick = fn; return 1; },
    clearInterval: () => { tick = null; },
  } });
  return { Mb, document, step: () => tick?.(), click: () => listeners.click?.(), running: () => tick != null };
}

test("the title blink gives back the page's title, also one the page changed meanwhile", () => {
  const p = blinkPage("Token A | Site");
  p.Mb.startTitleBlink();
  p.step();
  assert.equal(p.document.title, "(1) Pool Found!");
  p.click();
  assert.equal(p.document.title, "Token A | Site");
  assert.equal(p.running(), false);

  // An in-page navigation renames the tab while it blinks: the new title stays
  const q = blinkPage("Token A | Site");
  q.Mb.startTitleBlink();
  q.step();
  q.document.title = "Token B | Site";
  q.step();
  q.step();
  assert.equal(q.document.title, "(1) Pool Found!");
  q.click();
  assert.equal(q.document.title, "Token B | Site");
  // Renamed and then stopped while the new title shows: nothing is put back over it
  const r = blinkPage("Token A | Site");
  r.Mb.startTitleBlink();
  r.step();
  r.document.title = "Token C | Site";
  r.click();
  assert.equal(r.document.title, "Token C | Site");
});

test("stopping a title blink cancels its 5s auto-stop timer so a second blink isn't killed early", () => {
  const listeners = {};
  const timeouts = new Map();
  let nextTimeout = 1;
  let interval = null;
  const document = {
    title: "Token A | Site", hidden: false,
    addEventListener: (type, fn) => { listeners[type] = fn; },
    removeEventListener: (type) => { delete listeners[type]; },
  };
  const Mb = loadMetAgent(["src/widget/status.js"], { globals: {
    document,
    setInterval: (fn) => { interval = fn; return 1; },
    clearInterval: () => { interval = null; },
    setTimeout: (fn) => { const id = nextTimeout++; timeouts.set(id, fn); return id; },
    clearTimeout: (id) => { timeouts.delete(id); },
  } });

  Mb.startTitleBlink();
  const firstTimerId = [...timeouts.keys()][0];
  listeners.click();
  assert.equal(timeouts.has(firstTimerId), false, "click clears the pending auto-stop timer");

  Mb.startTitleBlink();
  assert.ok(interval != null, "second blink stays active");
  assert.equal(timeouts.size, 1, "only the second blink's auto-stop timer is scheduled");
});

test("copyText returns false cleanly when navigator.clipboard is unavailable (non-HTTPS)", async () => {
  const MnoClip = loadMetAgent(["src/shared/pools.js", "src/shared/solana.js", "src/config.js", "src/ui/helpers.js"], {
    globals: { navigator: {} },
  });
  const ok = await MnoClip.copyText("hello");
  assert.equal(ok, false);
});
