/* ──────────────────────────────────────────────────────────────
   MetAgent — Popup wallet drawer: the wallet switcher
   Slides in from the left and covers the whole popup, like a wallet
   app's account list. One list, "Wallets": each row shows the
   wallet's monogram, name, short address and value. On hover or
   keyboard focus the value makes way for two buttons, as in
   Solflare: Copy (the full address to the clipboard) and the three
   dots, which open a small menu with "Rename wallet" and "Delete
   wallet". "Add wallet" opens the form. A modal dialog: Tab stays
   inside, Escape closes the menu first and then the drawer, focus
   goes back to the button that opened it.
   Its look (styles/wallet-drawer.css): "Midnight grid + sheen", a
   near-black panel with a dot grid and a diagonal sheen, matching
   the Portfolio art; the chosen wallet is marked in orange.
   State lives in src/popup/portfolio-view.js; this file only draws
   it and reports what the user did (the `api` callbacks).
   ────────────────────────────────────────────────────────────── */

import { h } from "../config.js";
import { $ } from "../ui/shadow.js";
import { icon } from "../ui/icons.js";
import { money } from "../cards/wallet/format.js";
import { walletLabel, walletMonogram, shortAddress, MAX_WALLETS, NAME_MAX } from "./portfolio-store.js";

const COPIED_MS = 1500;

/**
 * A wallet's round avatar: its two-letter monogram on gray, as on the Portfolio's profile button.
 * @param {import("./portfolio-store.js").Wallet} w
 */
export function walletAvatar(w, size = 36) {
  return h("span", { class: "metagent-wd-avatar", style: `--wd-size:${size}px`, "aria-hidden": "true" },
    h("span", { class: "metagent-wd-avatar-letters", text: walletMonogram(w) }));
}

/**
 * @param {{
 *   root: () => HTMLElement,
 *   state: () => { wallets: import("./portfolio-store.js").Wallet[], selected: string, unit: "usd" | "sol", valueOf: (address: string) => number | null },
 *   select: (selected: string) => void,
 *   add: (address: string, name: string) => Promise<{ ok: boolean, error?: string }>,
 *   rename: (address: string, name: string) => Promise<{ ok: boolean, error?: string }>,
 *   remove: (address: string) => Promise<void>,
 *   changed?: () => void,
 * }} api
 */
export function createWalletDrawer(api) {
  const d = {
    el: /** @type {HTMLElement | null} */ (null),
    panel: /** @type {HTMLElement | null} */ (null),
    returnTo: /** @type {HTMLElement | null} */ (null),
    /** "list", "add" (the add form) or "rename" (the rename form for `target`) */
    mode: "list",
    target: "",
    formEl: /** @type {HTMLElement | null} */ (null), // kept while open, so a repaint (a wallet's data landing) keeps what was typed
    menu: "",   // the wallet whose options menu is open
    copied: "", // the wallet whose address was just copied
    copiedTimer: 0,
  };

  const isOpen = () => !!d.el;

  function open(form = false, returnTo = null) {
    d.returnTo = returnTo || /** @type {HTMLElement | null} */ (document.activeElement);
    setMode(form ? "add" : "list");
    if (!d.el) {
      const backdrop = h("div", { class: "metagent-wd-backdrop", onclick: () => close() });
      const panel = h("div", { id: "metagent-wallet-drawer", class: "metagent-wd", role: "dialog", "aria-modal": "true", "aria-label": "Wallets" });
      panel.addEventListener("keydown", onKey);
      // A click anywhere outside the open menu closes it
      panel.addEventListener("pointerdown", (e) => {
        if (d.menu && !(/** @type {HTMLElement} */ (e.target).closest(".metagent-wd-menu, .metagent-wd-more"))) closeMenu(false);
      });
      d.panel = panel;
      const layer = h("div", { class: "metagent-wd-layer" }, backdrop, panel);
      d.el = layer;
      api.root().append(layer);
      // Next frame: the slide-in starts from off-screen
      requestAnimationFrame(() => layer.classList.add("is-open"));
      api.changed?.();
    }
    paint();
    focusFirst();
  }

  function close() {
    if (!d.el) return;
    d.el.remove();
    d.el = null;
    d.panel = null;
    setMode("list");
    clearTimeout(d.copiedTimer);
    d.copied = "";
    api.changed?.();
    const back = d.returnTo;
    d.returnTo = null;
    if (back?.isConnected) back.focus();
    else $("metagent-portfolio-wallets")?.focus();
  }

  /** Escape: closes the options menu when one is open, else the drawer */
  function back() {
    if (d.menu) closeMenu(true);
    else close();
  }

  function setMode(mode, target = "") {
    d.mode = mode;
    d.target = target;
    d.formEl = null;
    d.menu = "";
  }

  function onKey(e) {
    if (e.key === "Tab") trapTab(e);
    else if (d.menu && (e.key === "ArrowDown" || e.key === "ArrowUp" || e.key === "Home" || e.key === "End")) moveInMenu(e);
  }

  // Keeps Tab inside the dialog
  function trapTab(e) {
    if (!d.panel) return;
    const items = [...d.panel.querySelectorAll("button, input, [href], [tabindex]:not([tabindex='-1'])")]
      .filter((el) => !(/** @type {any} */ (el).disabled) && /** @type {HTMLElement} */ (el).offsetParent !== null);
    if (!items.length) return;
    const first = /** @type {HTMLElement} */ (items[0]);
    const last = /** @type {HTMLElement} */ (items[items.length - 1]);
    if (e.shiftKey && document.activeElement === first) {
      e.preventDefault();
      last.focus();
    } else if (!e.shiftKey && document.activeElement === last) {
      e.preventDefault();
      first.focus();
    }
  }

  function moveInMenu(e) {
    const items = /** @type {HTMLElement[]} */ ([...(d.panel?.querySelectorAll(".metagent-wd-menu [role='menuitem']") || [])]);
    if (!items.length) return;
    e.preventDefault();
    const at = items.indexOf(/** @type {HTMLElement} */ (document.activeElement));
    const next = e.key === "Home" ? 0 : e.key === "End" ? items.length - 1
      : (at + (e.key === "ArrowDown" ? 1 : -1) + items.length) % items.length;
    items[next].focus();
  }

  function focusFirst() {
    if (!d.panel) return;
    const target = d.mode === "add" ? d.panel.querySelector("#metagent-wd-address")
      : d.mode === "rename" ? d.panel.querySelector("#metagent-wd-rename")
        : d.panel.querySelector('[aria-current="true"]') || d.panel.querySelector(".metagent-wd-row");
    /** @type {HTMLElement | null} */ (target || d.panel.querySelector("button"))?.focus();
  }

  const moreBtnOf = (address) => /** @type {HTMLElement | null} */ (d.panel?.querySelector(`.metagent-wd-more[data-address="${address}"]`) || null);

  function openMenu(address) {
    d.menu = address;
    paint();
    /** @type {HTMLElement | null} */ (d.panel?.querySelector(".metagent-wd-menu [role='menuitem']"))?.focus();
  }

  function closeMenu(refocus) {
    const address = d.menu;
    d.menu = "";
    paint();
    if (refocus) moreBtnOf(address)?.focus();
  }

  async function copy(w) {
    try {
      await navigator.clipboard.writeText(w.address);
    } catch {
      // Older pages without the async clipboard: a hidden field and the copy command
      const field = h("textarea", { class: "metagent-wd-copy-field", "aria-hidden": "true" });
      field.value = w.address;
      d.panel?.append(field);
      field.select();
      document.execCommand("copy");
      field.remove();
    }
    d.copied = w.address;
    clearTimeout(d.copiedTimer);
    d.copiedTimer = setTimeout(() => { d.copied = ""; paint(); }, COPIED_MS);
    paint();
    /** @type {HTMLElement | null} */ (d.panel?.querySelector(`.metagent-wd-copy[data-address="${w.address}"]`))?.focus();
  }

  // ── Markup ──

  const valueText = (v, s) => (v == null ? "—" : money(v, s.unit));

  function menu(w) {
    const label = walletLabel(w);
    return h("div", { class: "metagent-wd-menu", role: "menu", "aria-label": `Options for ${label}` },
      h("button", {
        type: "button", role: "menuitem", class: "metagent-wd-menu-item",
        onclick: () => { setMode("rename", w.address); paint(); focusFirst(); },
      }, icon("pencil", { size: 15 }), h("span", { text: "Rename wallet" })),
      h("button", {
        type: "button", role: "menuitem", class: "metagent-wd-menu-item is-danger",
        onclick: async () => {
          d.menu = "";
          await api.remove(w.address);
          paint();
          focusFirst();
        },
      }, icon("trash", { size: 15 }), h("span", { text: "Delete wallet" })),
    );
  }

  function row(w, s) {
    const label = walletLabel(w);
    const current = s.selected === w.address;
    const value = valueText(s.valueOf(w.address), s);
    const menuOpen = d.menu === w.address;
    const copied = d.copied === w.address;
    return h("li", { class: `metagent-wd-item${menuOpen ? " is-menu" : ""}` },
      h("button", {
        type: "button",
        class: "metagent-wd-row",
        "aria-current": current ? "true" : null,
        "aria-label": `${label}, ${shortAddress(w.address)}, ${value}`,
        onclick: () => { api.select(w.address); close(); },
      },
        walletAvatar(w),
        h("span", { class: "metagent-wd-row-text" },
          h("span", { class: "metagent-wd-row-name", text: label }),
          h("span", { class: "metagent-wd-row-addr", text: copied ? "Copied" : shortAddress(w.address) }),
        ),
        h("span", { class: "metagent-wd-row-value", "aria-hidden": "true", text: value }),
      ),
      h("span", { class: "metagent-wd-row-tools" },
        h("button", {
          type: "button",
          class: `metagent-wd-tool metagent-wd-copy${copied ? " is-done" : ""}`,
          "data-address": w.address,
          "aria-label": `Copy address of ${label}`,
          title: copied ? "Copied" : "Copy address",
          onclick: () => copy(w),
        }, icon(copied ? "check" : "copy", { size: 18 })),
        h("button", {
          type: "button",
          class: "metagent-wd-tool metagent-wd-more",
          "data-address": w.address,
          "aria-label": `Wallet options for ${label}`,
          "aria-haspopup": "menu",
          "aria-expanded": menuOpen ? "true" : "false",
          title: "Options",
          onclick: () => (menuOpen ? closeMenu(true) : openMenu(w.address)),
        }, icon("moreVertical", { size: 18 })),
      ),
      menuOpen ? menu(w) : null,
    );
  }

  function listView(s) {
    const list = s.wallets;
    return [
      h("section", { class: "metagent-wd-section", "aria-labelledby": "metagent-wd-wallets" },
        h("div", { class: "metagent-wd-section-head" },
          h("h2", { id: "metagent-wd-wallets", class: "metagent-wd-section-title", text: "Wallets" }),
          h("span", { class: "metagent-wd-section-note", text: `${list.length}/${MAX_WALLETS}` }),
        ),
        list.length ? h("ul", { class: "metagent-wd-list", "aria-labelledby": "metagent-wd-wallets" }, ...list.map((w) => row(w, s)))
          : h("p", { class: "metagent-wd-empty", text: "Add any Solana wallet to see its open LP positions." }),
      ),
      h("p", { class: "metagent-sr-only", role: "status", text: d.copied ? "Address copied" : "" }),
      h("div", { class: "metagent-wd-actions" },
        h("button", { type: "button", class: "metagent-wd-btn is-ink", onclick: () => { setMode("add"); paint(); focusFirst(); } },
          icon("plusCircle", { size: 16 }), h("span", { text: "Add wallet" })),
      ),
    ];
  }

  function toList() {
    const was = d.target;
    setMode("list");
    paint();
    if (was) moreBtnOf(was)?.focus();
    else focusFirst();
  }

  function addForm() {
    const address = h("input", { id: "metagent-wd-address", class: "metagent-wd-input", type: "text", autocomplete: "off", spellcheck: "false", placeholder: "Solana address" });
    const name = h("input", { id: "metagent-wd-name", class: "metagent-wd-input", type: "text", autocomplete: "off", maxlength: String(NAME_MAX), placeholder: "e.g. Main" });
    const error = h("p", { class: "metagent-wd-error", role: "alert" });
    const save = h("button", { type: "submit", class: "metagent-wd-btn is-ink", text: "Save wallet" });
    const form = h("form", { class: "metagent-wd-form", novalidate: "true", "aria-labelledby": "metagent-wd-form-title" },
      h("p", { class: "metagent-wd-kicker", text: "Wallets" }),
      h("h2", { id: "metagent-wd-form-title", class: "metagent-wd-form-title", text: "Add wallet" }),
      h("p", { class: "metagent-wd-form-note", text: "Only the public address, yours or anyone's. MetAgent reads its open positions from Meteora and never asks for a key or recovery phrase." }),
      h("label", { class: "metagent-wd-label", for: "metagent-wd-address", text: "Wallet address" }),
      address,
      h("label", { class: "metagent-wd-label", for: "metagent-wd-name", text: "Name (optional)" }),
      name,
      error,
      h("div", { class: "metagent-wd-form-actions" },
        h("button", { type: "button", class: "metagent-wd-btn is-line", text: "Cancel", onclick: toList }),
        save,
      ),
    );
    form.addEventListener("submit", async (e) => {
      e.preventDefault();
      save.disabled = true;
      const res = await api.add(address.value, name.value);
      save.disabled = false;
      if (!res.ok) {
        error.textContent = res.error || "Couldn't save the wallet.";
        address.focus();
        return;
      }
      close();
    });
    return form;
  }

  function renameForm(s) {
    const w = s.wallets.find((x) => x.address === d.target);
    const name = h("input", { id: "metagent-wd-rename", class: "metagent-wd-input", type: "text", autocomplete: "off", maxlength: String(NAME_MAX), placeholder: shortAddress(d.target) });
    name.value = w?.name || "";
    const error = h("p", { class: "metagent-wd-error", role: "alert" });
    const save = h("button", { type: "submit", class: "metagent-wd-btn is-ink", text: "Save" });
    const form = h("form", { class: "metagent-wd-form", novalidate: "true", "aria-labelledby": "metagent-wd-form-title" },
      h("p", { class: "metagent-wd-kicker", text: "Wallets" }),
      h("h2", { id: "metagent-wd-form-title", class: "metagent-wd-form-title", text: "Rename wallet" }),
      h("p", { class: "metagent-wd-form-note", text: `${shortAddress(d.target)}. Leave the name empty to show the address.` }),
      h("label", { class: "metagent-wd-label", for: "metagent-wd-rename", text: "Name" }),
      name,
      error,
      h("div", { class: "metagent-wd-form-actions" },
        h("button", { type: "button", class: "metagent-wd-btn is-line", text: "Cancel", onclick: toList }),
        save,
      ),
    );
    form.addEventListener("submit", async (e) => {
      e.preventDefault();
      save.disabled = true;
      const res = await api.rename(d.target, name.value);
      save.disabled = false;
      if (!res.ok) {
        error.textContent = res.error || "Couldn't save the name.";
        name.focus();
        return;
      }
      toList();
    });
    return form;
  }

  function paint() {
    if (!d.panel) return;
    const s = api.state();
    // The wallet being renamed was removed meanwhile: back to the list
    if (d.mode === "rename" && !s.wallets.some((w) => w.address === d.target)) setMode("list");
    const head = h("div", { class: "metagent-wd-head" },
      h("p", { class: "metagent-wd-title", text: "Wallets" }),
      h("button", { type: "button", class: "metagent-wd-close", "aria-label": "Close", onclick: () => close() }, icon("close", { size: 12 })),
    );
    if (d.mode !== "list" && !d.formEl) d.formEl = d.mode === "add" ? addForm() : renameForm(s);
    // Keep focus on the control it was on: rows are rebuilt when a wallet's value lands
    const active = d.panel.contains(document.activeElement) ? /** @type {HTMLElement} */ (document.activeElement) : null;
    const keep = active && d.mode === "list" && !active.closest(".metagent-wd-form")
      ? { cls: [...active.classList].find((c) => /^metagent-wd-(row|copy|more|menu-item)$/.test(c)), address: active.dataset.address || active.closest(".metagent-wd-item")?.querySelector("[data-address]")?.getAttribute("data-address") }
      : null;
    const body = h("div", { class: "metagent-wd-body" }, ...(d.mode !== "list" && d.formEl ? [d.formEl] : listView(s)));
    d.panel.replaceChildren(head, body);
    if (keep?.cls && keep.address) {
      const item = d.panel.querySelector(`[data-address="${keep.address}"]`)?.closest(".metagent-wd-item");
      /** @type {HTMLElement | null} */ (item?.querySelector(`.${keep.cls}`) || null)?.focus();
    }
  }

  return { open, close, back, isOpen, paint };
}
