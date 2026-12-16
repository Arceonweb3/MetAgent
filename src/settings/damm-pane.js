import { h } from "../config.js";
import { $ } from "../ui/shadow.js";
import { AUTO_START_LABEL, checkDammPercent } from "../quickfill/validate.js";
import { settingsUi as sw, settingsGroup } from "./window.js";
import { switchRow } from "./strategy-fields.js";

/** @type {{ percentDraft: string | null, percentError: string | null }} */
const damm = { percentDraft: null, percentError: null };

function commitPercent() {
  if (damm.percentDraft == null) return;
  const text = damm.percentDraft.trim();
  if (checkDammPercent(text)) return;
  damm.percentDraft = damm.percentError = null;
  if (text !== sw.qf.dammPercent) sw.saveQf((s) => ({ ...s, dammPercent: text }));
}

sw.panes.damm = {
  render() {
    const id = "metagent-sw-damm-percent", value = damm.percentDraft ?? sw.qf.dammPercent;
    return [
      h("p", { class: "metagent-sw-intro", text: "Meteora DAMM v2 pool pages. Strategy hotkey 1 fills it." }),
      settingsGroup("Amount", {},
        h("div", { class: "metagent-sw-field" },
          h("label", { class: "metagent-sw-label", for: id, text: "Token amount (% of your balance)" }),
          h("input", {
            id, class: "metagent-sw-input", type: "text", inputmode: "decimal", autocomplete: "off", maxlength: "6", value,
            "aria-invalid": damm.percentError ? "true" : null, "aria-describedby": `${id}-note`,
            oninput: (e) => {
              damm.percentDraft = e.target.value;
              damm.percentError = checkDammPercent(e.target.value.trim());
              const note = $(`${id}-note`);
              if (note) { note.textContent = damm.percentError || ""; note.className = damm.percentError ? "metagent-sw-error" : "metagent-sw-hint"; }
              e.target.setAttribute("aria-invalid", damm.percentError ? "true" : "false");
            },
            onchange: commitPercent,
          }),
          h("span", { class: "metagent-sw-unit", "aria-hidden": "true", text: "%" }),
          h("p", { id: `${id}-note`, class: damm.percentError ? "metagent-sw-error" : "metagent-sw-hint", text: damm.percentError || "" })),
        !sw.qf.wallet && h("p", { class: "metagent-sw-warn metagent-sw-box-note", text: "Needs your wallet address (Settings › Wallet) to read the balance." })),
      settingsGroup("Behaviour", {},
        switchRow({ id: "metagent-sw-damm-autofill", label: "Fill automatically when a pool page opens", description: "Stops as soon as you type an amount yourself.", checked: sw.qf.dammAutoFill, onChange: (on) => sw.saveQf((s) => ({ ...s, dammAutoFill: on })) }),
        switchRow({ id: "metagent-sw-damm-autostart", label: AUTO_START_LABEL, description: "Not on page load. You still approve in your wallet.", warn: true, checked: sw.qf.dammAutoStart, onChange: (on) => sw.saveQf((s) => ({ ...s, dammAutoStart: on })) }),
        switchRow({ id: "metagent-sw-damm-risk", label: "Auto-tick Meteora's unverified-token warning", description: "Removes a safety prompt. Only turn this on if you check tokens yourself.", warn: true, checked: sw.qf.autoTickRisk, onChange: (on) => sw.saveQf((s) => ({ ...s, autoTickRisk: on })) })),
    ];
  },
  actions: () => [],
  onLeave() { commitPercent(); damm.percentDraft = damm.percentError = null; },
};
