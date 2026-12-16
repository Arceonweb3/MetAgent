import { h } from "../config.js";
import { $ } from "../ui/shadow.js";
import { icon } from "../ui/icons.js";
import { money } from "../cards/wallet/format.js";
import { copyAddress } from "./menus.js";
import { walletLabel, walletMonogram, shortAddress, MAX_WALLETS, NAME_MAX } from "./portfolio-store.js";

const walletAvatar = (w, size = 36) => h("span", { class: "metagent-wd-avatar", style: `--wd-size:${size}px`, "aria-hidden": "true" },
  h("span", { class: "metagent-wd-avatar-letters", text: walletMonogram(w) }));

/** @param {{ root: () => HTMLElement, state: () => { wallets: import("./portfolio-store.js").Wallet[], selected: string, unit: "usd" | "sol", valueOf: (address: string) => number | null }, select: (selected: string) => void, add: (address: string, name: string) => Promise<{ ok: boolean, error?: string }>, rename: (address: string, name: string) => Promise<{ ok: boolean, error?: string }>, remove: (address: string) => Promise<void>, changed?: () => void }} api */
export function createWalletDrawer(api) {
  const d = { el: /** @type {HTMLElement | null} */ (null), panel: /** @type {HTMLElement | null} */ (null), returnTo: /** @type {HTMLElement | null} */ (null), mode: "list", target: "", formEl: /** @type {HTMLElement | null} */ (null), menu: "" };
  const isOpen = () => !!d.el;
  const setMode = (mode, target = "") => { Object.assign(d, { mode, target, formEl: null, menu: "" }); };
  const moreBtnOf = (address) => /** @type {HTMLElement | null} */ (d.panel?.querySelector(`.metagent-wd-more[data-address="${address}"]`) || null);

  function open(form = false, returnTo = null) {
    d.returnTo = returnTo || /** @type {HTMLElement | null} */ (document.activeElement);
    setMode(form ? "add" : "list");
    if (!d.el) {
      const backdrop = h("div", { class: "metagent-wd-backdrop", onclick: close });
      const panel = h("div", { id: "metagent-wallet-drawer", class: "metagent-wd", role: "dialog", "aria-modal": "true", "aria-label": "Wallets" });
      panel.addEventListener("keydown", onKey);
      panel.addEventListener("pointerdown", (e) => {
        if (d.menu && !(/** @type {HTMLElement} */ (e.target).closest(".metagent-wd-menu, .metagent-wd-more"))) closeMenu(false);
      });
      d.panel = panel;
      const layer = h("div", { class: "metagent-wd-layer" }, backdrop, panel);
      d.el = layer;
      api.root().append(layer);
      requestAnimationFrame(() => layer.classList.add("is-open"));
      api.changed?.();
    }
    paint();
    focusFirst();
  }

  function close() {
    if (!d.el) return;
    d.el.remove();
    d.el = d.panel = null;
    setMode("list");
    api.changed?.();
    const backEl = d.returnTo;
    d.returnTo = null;
    (backEl?.isConnected ? backEl : $("metagent-portfolio-wallets"))?.focus();
  }

  const back = () => { if (d.menu) closeMenu(true); else close(); };

  function onKey(e) {
    if (e.key === "Tab" && d.panel) {
      const items = [...d.panel.querySelectorAll("button, input, [href], [tabindex]:not([tabindex='-1'])")]
        .filter((el) => !(/** @type {any} */ (el).disabled) && /** @type {HTMLElement} */ (el).offsetParent !== null);
      if (!items.length) return;
      const first = /** @type {HTMLElement} */ (items[0]), last = /** @type {HTMLElement} */ (items[items.length - 1]);
      if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); }
      else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
    } else if (d.menu && ["ArrowDown", "ArrowUp", "Home", "End"].includes(e.key)) {
      const items = /** @type {HTMLElement[]} */ ([...(d.panel?.querySelectorAll(".metagent-wd-menu [role='menuitem']") || [])]);
      if (!items.length) return;
      e.preventDefault();
      const at = items.indexOf(/** @type {HTMLElement} */ (document.activeElement));
      items[e.key === "Home" ? 0 : e.key === "End" ? items.length - 1 : (at + (e.key === "ArrowDown" ? 1 : -1) + items.length) % items.length].focus();
    }
  }

  function focusFirst() {
    if (!d.panel) return;
    const sel = d.mode === "add" ? "#metagent-wd-address" : d.mode === "rename" ? "#metagent-wd-rename" : '[aria-current="true"]';
    /** @type {HTMLElement | null} */ (d.panel.querySelector(sel) || d.panel.querySelector(".metagent-wd-row") || d.panel.querySelector("button"))?.focus();
  }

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

  function menu(w) {
    return h("div", { class: "metagent-wd-menu", role: "menu", "aria-label": `Options for ${walletLabel(w)}` },
      h("button", { type: "button", role: "menuitem", class: "metagent-wd-menu-item", "data-action": "rename", onclick: () => { setMode("rename", w.address); paint(); focusFirst(); } },
        icon("pencil", { size: 15 }), h("span", { text: "Rename wallet" })),
      h("button", {
        type: "button", role: "menuitem", class: "metagent-wd-menu-item is-danger", "data-action": "delete",
        onclick: async () => { d.menu = ""; await api.remove(w.address); paint(); focusFirst(); },
      }, icon("trash", { size: 15 }), h("span", { text: "Delete wallet" })));
  }

  function row(w, s) {
    const label = walletLabel(w), v = s.valueOf(w.address), value = v == null ? "—" : money(v, s.unit), menuOpen = d.menu === w.address;
    return h("li", { class: `metagent-wd-item${menuOpen ? " is-menu" : ""}` },
      h("button", {
        type: "button", class: "metagent-wd-row", "aria-current": s.selected === w.address ? "true" : null,
        "aria-label": `${label}, ${shortAddress(w.address)}, ${value}`, onclick: () => { api.select(w.address); close(); },
      }, walletAvatar(w),
        h("span", { class: "metagent-wd-row-text" }, h("span", { class: "metagent-wd-row-name", text: label }), h("span", { class: "metagent-wd-row-addr", text: shortAddress(w.address) })),
        h("span", { class: "metagent-wd-row-value", "aria-hidden": "true", text: value })),
      h("span", { class: "metagent-wd-row-tools" },
        h("button", { type: "button", class: "metagent-wd-tool metagent-wd-copy", "data-address": w.address, "aria-label": `Copy address of ${label}`, title: "Copy address", onclick: () => copyAddress(w.address) }, icon("copy", { size: 18 })),
        h("button", { type: "button", class: "metagent-wd-tool metagent-wd-more", "data-address": w.address, "aria-label": `Wallet options for ${label}`, "aria-haspopup": "menu", "aria-expanded": menuOpen ? "true" : "false", title: "Options", onclick: () => (menuOpen ? closeMenu(true) : openMenu(w.address)) }, icon("moreVertical", { size: 18 }))),
      menuOpen ? menu(w) : null);
  }

  function listView(s) {
    const list = s.wallets;
    return [
      h("section", { class: "metagent-wd-section", "aria-labelledby": "metagent-wd-wallets" },
        h("div", { class: "metagent-wd-section-head" }, h("h2", { id: "metagent-wd-wallets", class: "metagent-wd-section-title", text: "Wallets" }), h("span", { class: "metagent-wd-section-note", text: `${list.length}/${MAX_WALLETS}` })),
        list.length ? h("ul", { class: "metagent-wd-list", "aria-labelledby": "metagent-wd-wallets" }, ...list.map((w) => row(w, s)))
          : h("p", { class: "metagent-wd-empty", text: "Add any Solana wallet to see its open LP positions." })),
      h("div", { class: "metagent-wd-actions" },
        h("button", { type: "button", class: "metagent-wd-btn is-ink", "data-action": "add", onclick: () => { setMode("add"); paint(); focusFirst(); } },
          icon("plusCircle", { size: 16 }), h("span", { text: "Add wallet" }))),
    ];
  }

  function toList() {
    const was = d.target;
    setMode("list");
    paint();
    if (was) moreBtnOf(was)?.focus(); else focusFirst();
  }

  function walletForm({ title, noteText, fields, submitLabel, submitFail, focusOnFail, onSubmit, onDone }) {
    const error = h("p", { class: "metagent-wd-error", role: "alert" });
    const save = h("button", { type: "submit", class: "metagent-wd-btn is-ink", text: submitLabel });
    const form = h("form", { class: "metagent-wd-form", novalidate: "true", "aria-labelledby": "metagent-wd-form-title" },
      h("p", { class: "metagent-wd-kicker", text: "Wallets" }),
      h("h2", { id: "metagent-wd-form-title", class: "metagent-wd-form-title", text: title }),
      h("p", { class: "metagent-wd-form-note", text: noteText }),
      ...fields, error,
      h("div", { class: "metagent-wd-form-actions" }, h("button", { type: "button", class: "metagent-wd-btn is-line", text: "Cancel", onclick: toList }), save));
    form.addEventListener("submit", async (e) => {
      e.preventDefault();
      save.disabled = true;
      const res = await onSubmit();
      save.disabled = false;
      if (!res.ok) { error.textContent = res.error || submitFail; focusOnFail().focus(); return; }
      onDone();
    });
    return form;
  }

  function addForm() {
    const address = /** @type {HTMLInputElement} */ (h("input", { id: "metagent-wd-address", class: "metagent-wd-input", type: "text", autocomplete: "off", spellcheck: "false", placeholder: "Solana address" }));
    const name = /** @type {HTMLInputElement} */ (h("input", { id: "metagent-wd-name", class: "metagent-wd-input", type: "text", autocomplete: "off", maxlength: String(NAME_MAX), placeholder: "e.g. Main" }));
    return walletForm({
      title: "Add wallet",
      noteText: "Only the public address, yours or anyone's. MetAgent reads its open positions from Meteora and never asks for a key or recovery phrase.",
      fields: [h("label", { class: "metagent-wd-label", for: "metagent-wd-address", text: "Wallet address" }), address, h("label", { class: "metagent-wd-label", for: "metagent-wd-name", text: "Name (optional)" }), name],
      submitLabel: "Save wallet", submitFail: "Couldn't save the wallet.", focusOnFail: () => address,
      onSubmit: () => api.add(address.value, name.value), onDone: close,
    });
  }

  function renameForm(s) {
    const w = s.wallets.find((x) => x.address === d.target);
    const name = /** @type {HTMLInputElement} */ (h("input", { id: "metagent-wd-rename", class: "metagent-wd-input", type: "text", autocomplete: "off", maxlength: String(NAME_MAX), placeholder: shortAddress(d.target) }));
    name.value = w?.name || "";
    return walletForm({
      title: "Rename wallet", noteText: `${shortAddress(d.target)}. Leave the name empty to show the address.`,
      fields: [h("label", { class: "metagent-wd-label", for: "metagent-wd-rename", text: "Name" }), name],
      submitLabel: "Save", submitFail: "Couldn't save the name.", focusOnFail: () => name,
      onSubmit: () => api.rename(d.target, name.value), onDone: toList,
    });
  }

  function paint() {
    if (!d.panel) return;
    const s = api.state();
    if (d.mode === "rename" && !s.wallets.some((w) => w.address === d.target)) setMode("list");
    const head = h("div", { class: "metagent-wd-head" }, h("p", { class: "metagent-wd-title", text: "Wallets" }),
      h("button", { type: "button", class: "metagent-wd-close", "data-action": "close", "aria-label": "Close", onclick: close }, icon("close", { size: 12 })));
    if (d.mode !== "list" && !d.formEl) d.formEl = d.mode === "add" ? addForm() : renameForm(s);
    const active = d.panel.contains(document.activeElement) ? /** @type {HTMLElement} */ (document.activeElement) : null;
    const keep = active && !active.closest(".metagent-wd-form") ? {
      action: active.dataset.action || "",
      cls: [...active.classList].find((c) => /^metagent-wd-(row|copy|more|menu-item|close)$/.test(c)) || "",
      address: active.dataset.address || active.closest(".metagent-wd-item")?.querySelector("[data-address]")?.getAttribute("data-address") || "",
    } : null;
    d.panel.replaceChildren(head, h("div", { class: "metagent-wd-body" }, ...(d.mode !== "list" && d.formEl ? [d.formEl] : listView(s))));
    if (keep) {
      let target = /** @type {Element | null} */ (null);
      if (keep.address) {
        const item = d.panel.querySelector(`[data-address="${keep.address}"]`)?.closest(".metagent-wd-item");
        target = keep.action ? item?.querySelector(`[data-action="${keep.action}"]`) || null : keep.cls ? item?.querySelector(`.${keep.cls}`) || null : null;
      } else if (keep.action) target = d.panel.querySelector(`[data-action="${keep.action}"]`);
      else if (keep.cls) target = d.panel.querySelector(`.${keep.cls}`);
      /** @type {HTMLElement | null} */ (target)?.focus();
    }
  }

  return { open, close, back, isOpen, paint };
}
