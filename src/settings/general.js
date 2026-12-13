/* ──────────────────────────────────────────────────────────────
   MetAgent — Settings Window: the General pages
   Two small pages, each a row of the Settings list: Window
   position (src/widget/position.js) and Wallet (public address,
   read-only use: token balances).
   ────────────────────────────────────────────────────────────── */

import { h, WIDGET_CORNERS } from "../config.js";
import { $ } from "../ui/shadow.js";
import { getWidgetCorner, saveWidgetCorner } from "../widget/position.js";
import { checkWallet } from "../quickfill/validate.js";
import { settingsUi as sw, settingsGroup } from "./window.js";

/** @type {{ walletNote: { text: string, kind: string } | null }} */
const local = {
  walletNote: null,     // { text, kind } below the wallet field
};

// ── Window position: a 2×2 radio group; arrows move across the grid like the corners on screen ──
const CORNER_LABELS = {
  "top-left": "Top left",
  "top-right": "Top right",
  "bottom-left": "Bottom left",
  "bottom-right": "Bottom right",
};

function renderCorner() {
  const current = getWidgetCorner();
  const group = h("div", {
    class: "metagent-sw-corner-grid",
    role: "radiogroup",
    "aria-labelledby": "metagent-sw-corner-title",
    onkeydown: onCornerKey,
  }, WIDGET_CORNERS.map((corner) => {
    const checked = corner === current;
    return h("button", {
      type: "button",
      id: `metagent-sw-corner-${corner}`,
      class: "metagent-sw-corner",
      role: "radio",
      "aria-checked": String(checked),
      tabindex: checked ? "0" : "-1",
      "data-corner": corner,
      onclick: () => selectCorner(corner),
    },
      h("span", { class: "metagent-sw-corner-screen", "aria-hidden": "true" }),
      h("span", { class: "metagent-sw-corner-name", text: CORNER_LABELS[corner] }),
    );
  }));
  return settingsGroup("Corner", { id: "metagent-sw-corner-title", hint: "Bottom right by default. Collapsing folds the window toward its edge: up at the top, down at the bottom." }, group);
}

function selectCorner(corner, { focus = false } = {}) {
  saveWidgetCorner(corner);
  const group = sw.root?.querySelector(".metagent-sw-corner-grid");
  if (!group) return;
  for (const btn of group.querySelectorAll(".metagent-sw-corner")) {
    const on = btn.dataset.corner === corner;
    btn.setAttribute("aria-checked", String(on));
    btn.tabIndex = on ? 0 : -1;
    if (on && focus) btn.focus();
  }
}

// Left/Right switch the side, Up/Down the edge, Home/End jump to the first/last corner
function onCornerKey(e) {
  const at = e.target.dataset?.corner;
  if (!WIDGET_CORNERS.includes(at)) return;
  let [edge, side] = at.split("-");
  if (e.key === "ArrowLeft" || e.key === "ArrowRight") side = side === "left" ? "right" : "left";
  else if (e.key === "ArrowUp" || e.key === "ArrowDown") edge = edge === "top" ? "bottom" : "top";
  else if (e.key === "Home") [edge, side] = WIDGET_CORNERS[0].split("-");
  else if (e.key === "End") [edge, side] = (WIDGET_CORNERS.at(-1) || "bottom-right").split("-");
  else return;
  e.preventDefault();
  selectCorner(`${edge}-${side}`, { focus: true });
}

function renderWallet() {
  const id = "metagent-sw-wallet";
  const note = local.walletNote || {
    text: "Public address only. Never paste a private key or seed phrase.",
    kind: "hint",
  };
  return settingsGroup("Address", {},
    h("div", { class: "metagent-sw-field metagent-sw-field-stack" },
      h("label", { class: "metagent-sw-label", for: id, text: "Wallet address (public)" }),
      h("input", {
        id,
        class: "metagent-sw-input metagent-sw-input-mono",
        type: "text",
        spellcheck: "false",
        autocomplete: "off",
        placeholder: "Your public Solana address",
        value: sw.qf.wallet,
        "aria-describedby": `${id}-note`,
        "aria-invalid": note.kind === "error" ? "true" : null,
        onchange: onWalletChange,
      }),
      h("p", { id: `${id}-note`, class: note.kind === "error" ? "metagent-sw-error" : "metagent-sw-hint", text: note.text }),
    ),
  );
}

async function onWalletChange(e) {
  const value = e.target.value.trim();
  const error = checkWallet(value);
  if (error) {
    // A pasted secret must not stay on screen, in the field or in storage. The message never echoes it.
    e.target.value = sw.qf.wallet;
    local.walletNote = { text: error, kind: "error" };
    sw.render();
    return;
  }
  const saved = await sw.saveQf((s) => ({ ...s, wallet: value }));
  if (!saved) return;
  local.walletNote = { text: value ? "Saved." : "Wallet removed.", kind: "hint" };
  sw.render();
}

const noActions = () => [];

sw.panes.position = { render: () => [renderCorner()], actions: noActions };
sw.panes.wallet = {
  render: () => [renderWallet()],
  actions: noActions,
  onLeave() {
    const walletInput = /** @type {HTMLInputElement | null} */ ($("metagent-sw-wallet"));
    const value = walletInput ? walletInput.value.trim() : null;
    if (value !== null && value !== sw.qf.wallet && !checkWallet(value)) {
      sw.saveQf((s) => ({ ...s, wallet: value }));
    }
    local.walletNote = null;
  },
};
