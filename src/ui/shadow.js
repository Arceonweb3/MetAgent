/* ──────────────────────────────────────────────────────────────
   MetAgent — Shadow host (both content-script entries)
   Every MetAgent window lives inside one shadow root per page, so
   the host page's CSS can't reach it. The host element is the only
   thing the page can still style; its inline !important styles
   win over any page rule.
   The stylesheets are loaded inside the root as <link>s to the
   extension's files (web_accessible_resources in manifest.json).
   The host stays hidden until they have loaded, so a window never
   shows unstyled for a frame.
     shadowHost(styles)  the root (created / re-attached on demand),
                         plus the sheets given
     shadowReady()       resolves once every sheet loaded
     $(id)               one of MetAgent's own elements
     $$(selector)        all of MetAgent's own matches
     activeElement()     the focused element, also inside the root
     eventTarget(e)      what was really clicked or typed in: a
                         listener on window or document only sees
                         the host in e.target
   The host page's own DOM (Quick Fill reading Meteora's forms) is
   still looked up on document.
   ────────────────────────────────────────────────────────────── */

import { extApi } from "../shared/protocol.js";

const HOST_TAG = "metagent-host";
const SHEET_TIMEOUT_MS = 4000;
const MAX_GUARD_WRITES_PER_SEC = 20;

// The sheets each entry's windows need, in cascade order (base.css first).
// tests/structure.test.js checks they are all in web_accessible_resources.
export const UI_STYLES = Object.freeze({
  scanner: [
    "styles/base.css", "styles/widget.css",
    "styles/cards/token-bar.css", "styles/cards/pool-card.css", "styles/cards/states.css",
    "styles/cards/rug.css", "styles/cards/emphasis.css", "styles/cards/wallet.css",
    "styles/filter.css",
    "styles/settings/shell.css", "styles/settings/forms.css", "styles/settings/hotkeys.css", "styles/settings/narrow.css",
    "styles/notifications/frame.css", "styles/notifications/channels.css", "styles/notifications/watchlist.css",
  ],
  quickfill: ["styles/base.css", "styles/quickfill.css"],
});

// `all: initial` cuts every inherited value from the page (font, colour, line height…).
// The host is a 0×0 fixed box on top of everything; the windows inside are position: fixed.
// pointer-events is already auto under `all: initial`; spelled out because it is the one a page broke.
const HOST_STYLE = {
  all: "initial",
  "pointer-events": "auto",
  display: "block",
  position: "fixed",
  top: "0",
  left: "0",
  width: "0",
  height: "0",
  overflow: "visible",
  "z-index": "2147483647",
};

const LEGACY_WINDOWS = "#metagent-widget, #metagent-qf, [id^='metagent-'][class~='metagent-modal-overlay']";

function createShadowSingleton() {
  /** @type {HTMLElement | null} */
  let host = null;
  /** @type {ShadowRoot | null} */
  let root = null;
  const linked = new Set();
  let ready = Promise.resolve();

  /** @type {string | null} */
  let hostVisibility = null; // Set by addSheet while sheets load
  let ownCss = ""; // The host's inline style as MetAgent last wrote it
  let guardCount = 0;
  let guardWindowStart = 0;

  function writeHostStyle() {
    if (!host) return;
    host.removeAttribute("style");
    const style = hostVisibility ? { ...HOST_STYLE, visibility: hostVisibility } : HOST_STYLE;
    for (const [name, value] of Object.entries(style)) host.style.setProperty(name, value, "important");
    ownCss = host.style.cssText;
  }

  function setHostVisibility(value) {
    hostVisibility = value;
    writeHostStyle();
  }

  // Some pages change the host's own inline style at runtime (axiom.trade left it on
  // pointer-events: none, so every click went through MetAgent to the page until a reload).
  // Put it back whenever it differs from what MetAgent wrote, rate-limited so a page with a
  // competing observer can't trap the tab in an infinite rewrite loop.
  function guardHost() {
    if (!host) return;
    new MutationObserver(() => {
      if (!host) return;
      const needsStyle = host.style.cssText !== ownCss;
      const needsInert = host.hasAttribute("inert");
      const needsHidden = host.hasAttribute("hidden");
      if (!needsStyle && !needsInert && !needsHidden) return;
      const now = Date.now();
      if (now - guardWindowStart > 1000) {
        guardWindowStart = now;
        guardCount = 0;
      }
      if (++guardCount > MAX_GUARD_WRITES_PER_SEC) return;
      if (needsStyle) writeHostStyle();
      if (needsInert) host.removeAttribute("inert");
      if (needsHidden) host.removeAttribute("hidden");
    }).observe(host, { attributes: true, attributeFilter: ["style", "inert", "hidden"] });
  }

  function createHost() {
    host = document.createElement(HOST_TAG);
    writeHostStyle();
    root = host.attachShadow({ mode: "open" });
    guardHost();
  }

  // One <link> per sheet. Hides the host until every sheet asked for so far has loaded (or failed).
  function addSheet(file) {
    if (!root || linked.has(file)) return;
    linked.add(file);
    const link = document.createElement("link");
    link.rel = "stylesheet";
    link.href = extApi.runtime.getURL(file);
    /** @type {Promise<void>} */
    const loaded = new Promise((resolve) => {
      const timer = setTimeout(resolve, SHEET_TIMEOUT_MS);
      const done = () => { clearTimeout(timer); resolve(); };
      link.addEventListener("load", done, { once: true });
      link.addEventListener("error", () => {
        console.warn("[MetAgent] Could not load stylesheet:", file);
        done();
      }, { once: true });
    });
    // Sheets stay ahead of the windows, in the order they were asked for
    const firstWindow = [...root.children].find((el) => el.tagName !== "LINK");
    root.insertBefore(link, firstWindow || null);

    setHostVisibility("hidden");
    const mine = ready = Promise.all([ready, loaded]).then(() => {});
    mine.then(() => { if (ready === mine) setHostVisibility("visible"); });
  }

  // The shadow root, created on first use. A host the page removed (an SPA re-rendering
  // <body>) is attached again, with everything inside it still in place.
  /** @param {string[]} [styles] @returns {ShadowRoot} */
  function shadowHost(styles = []) {
    if (!host) createHost();
    if (host && !host.isConnected) (document.body || document.documentElement).appendChild(host);
    styles.forEach(addSheet);
    return /** @type {ShadowRoot} */ (root);
  }

  const shadowReady = () => ready;

  // Windows left behind by an older copy of the scripts (e.g. after the extension was reloaded):
  // its shadow host, and windows from versions that still mounted them on the page itself
  function removeStaleHosts() {
    document.querySelectorAll(HOST_TAG).forEach((el) => { if (el !== host) el.remove(); });
    document.querySelectorAll(LEGACY_WINDOWS).forEach((el) => el.remove());
  }

  /** @type {(id: string) => any} */
  const $ = (id) => root?.getElementById(id) ?? null;
  /** @type {(selector: string) => any[]} */
  const $$ = (selector) => (root ? [...root.querySelectorAll(selector)] : []);

  // document.activeElement is the host while focus is inside the root: follow it in
  function activeElement() {
    let el = document.activeElement;
    while (el?.shadowRoot?.activeElement) el = el.shadowRoot.activeElement;
    return el;
  }

  // composedPath() is only filled while the event is being dispatched, so call this inside the handler
  const eventTarget = (e) => e.composedPath?.()[0] ?? e.target;

  return { shadowHost, shadowReady, removeStaleHosts, $, $$, activeElement, eventTarget };
}

// Both content-script bundles (scanner + Quick Fill) can run in the same page on meteora.ag;
// sharing one singleton keeps one shadow host and prevents removeStaleHosts() from deleting it.
const singleton = globalThis.__METAGENT_SHADOW__ || (globalThis.__METAGENT_SHADOW__ = createShadowSingleton());

export const { shadowHost, shadowReady, removeStaleHosts, $, $$, activeElement, eventTarget } = singleton;
