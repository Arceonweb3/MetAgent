import { fromStored } from "../shared/hotkey.js";
import { h } from "../config.js";
import { $ } from "../ui/shadow.js";
import { state } from "../state.js";
import { AUTO_START_LABEL, checkDammPercent, checkHotkey, hotkeyNote } from "../quickfill/validate.js";
import { settingsUi as sw, settingsGroup } from "./window.js";
import { switchRow } from "./strategy-fields.js";
import { renderHotkeyButton, toggleHotkeyRecorder, stopHotkeyRecorder } from "./hotkeys.js";

/** @type {{ percentDraft: string | null, percentError: string | null, hotkeyError: string | null }} */
const damm = { percentDraft: null, percentError: null, hotkeyError: null };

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
    const hk = sw.qf.dammHotkey, note = hk ? hotkeyNote(hk) : null;
    const hkId = "metagent-sw-damm-hotkey", hkToken = "damm:hotkey";
    return [
      h("p", { class: "metagent-sw-intro", text: "Meteora DAMM v2 pool pages." }),
      settingsGroup("Amount", {},
        h("div", { class: "metagent-sw-field" },
          h("label", { class: "metagent-sw-label", for: id, text: "Token amount (% of your balance)" }),
          h("input", {
            id, class: "metagent-sw-input", type: "text", inputmode: "decimal", autocomplete: "off", maxlength: "6", value,
            "aria-invalid": damm.percentError ? "true" : null, "aria-describedby": `${id}-note`,
            oninput: (e) => {
              damm.percentDraft = e.target.value;
              damm.percentError = checkDammPercent(e.target.value.trim());
              const noteEl = $(`${id}-note`);
              if (noteEl) { noteEl.textContent = damm.percentError || ""; noteEl.className = damm.percentError ? "metagent-sw-error" : "metagent-sw-hint"; }
              e.target.setAttribute("aria-invalid", damm.percentError ? "true" : "false");
            },
            onchange: commitPercent,
          }),
          h("span", { class: "metagent-sw-unit", "aria-hidden": "true", text: "%" }),
          h("p", { id: `${id}-note`, class: damm.percentError ? "metagent-sw-error" : "metagent-sw-hint", text: damm.percentError || "" })),
        !sw.qf.wallet && h("p", { class: "metagent-sw-warn metagent-sw-box-note", text: "Needs your wallet address (Settings › Wallet) to read the balance." })),
      settingsGroup("Hotkey", {},
        h("div", { class: `metagent-sw-field metagent-sw-field-hotkey${damm.hotkeyError ? " has-conflict" : ""}` },
          h("span", { class: "metagent-sw-label", text: "Fill hotkey" }),
          renderHotkeyButton({
            id: hkId, token: hkToken, label: hk?.label || "None", name: "DAMM v2 fill hotkey",
            warning: note && { badge: "Off while typing", text: note },
            onToggle: () => toggleHotkeyRecorder(hkToken, {
              id: hkId,
              async onCapture(pressed) {
                const nextHk = fromStored(pressed);
                const err = nextHk ? checkHotkey(nextHk, []) : "Press a key";
                if (err) { damm.hotkeyError = err; sw.render(); return; }
                damm.hotkeyError = null;
                await sw.saveQf((s) => ({ ...s, dammHotkey: nextHk }));
                if (state.isSettingsOpen && sw.tab === "damm") { sw.render(); $(hkId)?.focus(); }
              },
            }),
          }),
          damm.hotkeyError && h("p", { id: `${hkId}-error`, class: "metagent-sw-error", role: "alert", text: damm.hotkeyError }))),
      settingsGroup("Behaviour", {},
        switchRow({ id: "metagent-sw-damm-autofill", label: "Fill automatically when a pool page opens", description: "Stops as soon as you type an amount yourself.", checked: sw.qf.dammAutoFill, onChange: (on) => sw.saveQf((s) => ({ ...s, dammAutoFill: on })) }),
        switchRow({ id: "metagent-sw-damm-autostart", label: AUTO_START_LABEL, description: "Not on page load. You still approve in your wallet.", warn: true, checked: sw.qf.dammAutoStart, onChange: (on) => sw.saveQf((s) => ({ ...s, dammAutoStart: on })) }),
        switchRow({ id: "metagent-sw-damm-risk", label: "Auto-tick Meteora's unverified-token warning", description: "Removes a safety prompt. Only turn this on if you check tokens yourself.", warn: true, checked: sw.qf.autoTickRisk, onChange: (on) => sw.saveQf((s) => ({ ...s, autoTickRisk: on })) })),
    ];
  },
  actions: () => [],
  onLeave() { stopHotkeyRecorder(); commitPercent(); damm.percentDraft = damm.percentError = damm.hotkeyError = null; },
};
