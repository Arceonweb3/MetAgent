import { extApi, MSG, tell } from "../shared/protocol.js";
import { isMeteoraPoolUrl } from "../shared/pools.js";
import { UI_STYLES } from "./style-list.js";

const FONT_FACES = Object.freeze([
  { family: "MetAgent Mona Sans", file: "MonaSans.woff2", weight: "200 900", stretch: "75% 125%" },
  { family: "MetAgent Noto Sans SC", file: "NotoSansSC.woff2", weight: "100 900", stretch: "100%" },
  { family: "MetAgent Noto Sans TC", file: "NotoSansTC.woff2", weight: "100 900", stretch: "100%" },
  { family: "MetAgent Noto Sans JP", file: "NotoSansJP.woff2", weight: "100 900", stretch: "100%" },
  { family: "MetAgent Noto Sans KR", file: "NotoSansKR.woff2", weight: "100 900", stretch: "100%" },
  { family: "MetAgent Noto Sans Thai", file: "NotoSansThai.woff2", weight: "100 900", stretch: "62.5% 100%" },
]);
const registeredDocs = new WeakSet();

export function registerFonts(doc = globalThis.document) {
  const fonts = doc?.fonts;
  if (!fonts || typeof globalThis.FontFace !== "function") return false;
  if (registeredDocs.has(doc)) return true;
  let getURL;
  try { getURL = extApi?.runtime?.getURL?.bind(extApi.runtime); } catch { getURL = null; }
  if (!getURL) return false;
  const present = new Set();
  fonts.forEach((face) => present.add(face.family.replace(/^["']|["']$/g, "")));
  try {
    for (const f of FONT_FACES) {
      if (present.has(f.family)) continue;
      fonts.add(new FontFace(f.family, `url("${getURL(`assets/fonts/${f.file}`)}") format("woff2")`, {
        weight: f.weight, stretch: f.stretch, style: "normal", display: "swap",
      }));
    }
  } catch { return false; }
  registeredDocs.add(doc);
  return true;
}

export function notePoolOpen(url) {
  if (isMeteoraPoolUrl(url)) tell({ type: MSG.STATS_POOL_OPEN });
}

function countPoolOpens(root) {
  const onLinkClick = (e) => {
    if ((e.type === "auxclick" && e.button !== 1) || (e.type === "click" && e.button !== 0)) return;
    for (const el of e.composedPath()) if (el instanceof HTMLAnchorElement) { notePoolOpen(el.href); return; }
  };
  root.addEventListener("click", onLinkClick, true);
  root.addEventListener("auxclick", onLinkClick, true);
}

export { UI_STYLES };

const HOST_TAG = "metagent-host";
const SHEET_TIMEOUT_MS = 4000;
const MAX_GUARD_WRITES_PER_SEC = 20;
const HOST_STYLE = {
  all: "initial", "pointer-events": "auto", display: "block", position: "fixed",
  top: "0", left: "0", width: "0", height: "0", overflow: "visible", "z-index": "2147483647",
};
const LEGACY_WINDOWS = "#metagent-widget, #metagent-qf, [id^='metagent-'][class~='metagent-modal-overlay']";

function createShadowSingleton() {
  /** @type {HTMLElement | null} */ let host = null;
  /** @type {ShadowRoot | null} */ let root = null;
  const linked = new Set();
  /** @type {Map<string, CSSStyleSheet>} */ const adopted = new Map();
  let ready = Promise.resolve(), documentMode = false, ownCss = "", guardCount = 0, guardWindowStart = 0;
  /** @type {string | null} */ let hostVisibility = null;

  function writeHostStyle() {
    if (!host) return;
    host.removeAttribute("style");
    const style = hostVisibility ? { ...HOST_STYLE, visibility: hostVisibility } : HOST_STYLE;
    for (const [k, v] of Object.entries(style)) host.style.setProperty(k, v, "important");
    ownCss = host.style.cssText;
  }

  function createHost() {
    host = document.createElement(HOST_TAG);
    writeHostStyle();
    root = host.attachShadow({ mode: "open" });
    registerFonts(document);
    countPoolOpens(root);
    new MutationObserver(() => {
      if (!host) return;
      const needsStyle = host.style.cssText !== ownCss, needsInert = host.hasAttribute("inert"), needsHidden = host.hasAttribute("hidden");
      if (!needsStyle && !needsInert && !needsHidden) return;
      const now = Date.now();
      if (now - guardWindowStart > 1000) { guardWindowStart = now; guardCount = 0; }
      if (++guardCount > MAX_GUARD_WRITES_PER_SEC) return;
      if (needsStyle) writeHostStyle();
      if (needsInert) host.removeAttribute("inert");
      if (needsHidden) host.removeAttribute("hidden");
    }).observe(host, { attributes: true, attributeFilter: ["style", "inert", "hidden"] });
  }

  function adoptBundles(styles, entries) {
    if (!root || !Array.isArray(entries) || typeof CSSStyleSheet !== "function" || !("adoptedStyleSheets" in root)) return false;
    const keys = [styles[0] || "base", styles.slice(1).join("|") || "extra"];
    if (!entries.some((t) => typeof t === "string" && t.length > 0)) return false;
    try {
      let changed = false;
      for (let i = 0; i < entries.length; i++) {
        const text = entries[i], key = keys[i] || `bundle:${i}`;
        if (!text || adopted.has(key)) continue;
        const sheet = new CSSStyleSheet();
        sheet.replaceSync(text);
        adopted.set(key, sheet);
        changed = true;
      }
      if (changed) {
        const baseKey = keys[0], base = adopted.get(baseKey);
        /** @type {CSSStyleSheet[]} */
        const ordered = base ? [base] : [];
        for (const [k, s] of adopted) if (k !== baseKey) ordered.push(s);
        root.adoptedStyleSheets = ordered;
      }
      for (const f of styles) linked.add(f);
      return true;
    } catch { return false; }
  }

  function addSheets(files) {
    const shadow = root;
    if (!shadow) return;
    const missing = files.filter((file) => !linked.has(file));
    if (!missing.length) return;
    const firstWindow = [...shadow.children].find((el) => el.tagName !== "LINK");
    const loads = missing.map((file) => {
      linked.add(file);
      const link = document.createElement("link");
      link.rel = "stylesheet";
      link.href = extApi.runtime.getURL(file);
      /** @type {Promise<void>} */
      const loaded = new Promise((resolve) => {
        const timer = setTimeout(resolve, SHEET_TIMEOUT_MS);
        const done = () => { clearTimeout(timer); resolve(); };
        link.addEventListener("load", done, { once: true });
        link.addEventListener("error", () => { console.warn("[MetAgent] Could not load stylesheet:", file); done(); }, { once: true });
      });
      shadow.insertBefore(link, firstWindow || null);
      return loaded;
    });
    hostVisibility = "hidden";
    writeHostStyle();
    const mine = ready = Promise.all([ready, ...loads]).then(() => {});
    mine.then(() => { if (ready === mine) { hostVisibility = "visible"; writeHostStyle(); } });
  }

  /** @param {string[]} [styles] @param {string[] | null} [bundles] @returns {ShadowRoot} */
  function shadowHost(styles = [], bundles = null) {
    if (documentMode) return /** @type {any} */ (document.body);
    if (!host) createHost();
    if (host && !host.isConnected) (document.body || document.documentElement).appendChild(host);
    if (styles.length && !styles.every((f) => linked.has(f)) && !adoptBundles(styles, bundles)) addSheets(styles);
    return /** @type {ShadowRoot} */ (root);
  }

  return {
    shadowHost,
    shadowReady: () => ready,
    removeStaleHosts() {
      document.querySelectorAll(HOST_TAG).forEach((el) => { if (el !== host) el.remove(); });
      document.querySelectorAll(LEGACY_WINDOWS).forEach((el) => el.remove());
    },
    useDocumentRoot() {
      documentMode = true;
      root = /** @type {any} */ (document);
      registerFonts(document);
    },
    /** @type {(id: string) => any} */ $: (id) => root?.getElementById(id) ?? null,
    /** @type {(selector: string) => any[]} */ $$: (selector) => (root ? [...root.querySelectorAll(selector)] : []),
    activeElement() {
      let el = document.activeElement;
      while (el?.shadowRoot?.activeElement) el = el.shadowRoot.activeElement;
      return el;
    },
    eventTarget: (e) => e.composedPath?.()[0] ?? e.target,
  };
}

const singleton = globalThis.__METAGENT_SHADOW__ || (globalThis.__METAGENT_SHADOW__ = createShadowSingleton());
export const { shadowHost, shadowReady, removeStaleHosts, useDocumentRoot, $, $$, activeElement, eventTarget } = singleton;
