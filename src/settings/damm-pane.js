/* ──────────────────────────────────────────────────────────────
   MetAgent — Settings Window: DAMM v2 positions pane
   Balance %, auto-fill and the risk checkbox. Like the General pane, a
   field saves on change (leaving it, Enter) and when the pane closes;
   typing only checks the value. The switches save when flipped.
   ────────────────────────────────────────────────────────────── */

var MetAgent = window.MetAgent = window.MetAgent || {};

(function() {
  const sw = MetAgent.settingsUi;
  if (!sw || sw.panes.damm) return;
  const h = MetAgent.h;
  const { switchRow } = sw;
  const { qf } = MetAgent;

  const damm = { percentDraft: null, percentError: null };

  // Saves the typed % when it is valid and new. Typing doesn't save: each save re-renders the pane.
  function commitPercent() {
    if (damm.percentDraft == null) return;
    const text = damm.percentDraft.trim();
    if (qf.checkDammPercent(text) || text === sw.qf.dammPercent) return;
    sw.saveQf((s) => ({ ...s, dammPercent: text }));
  }

  sw.panes.damm = {
    render() {
      const id = "metagent-sw-damm-percent";
      const value = damm.percentDraft ?? sw.qf.dammPercent;
      return [
        h("p", { class: "metagent-sw-intro", text: "Meteora DAMM v2 pool pages. Strategy hotkey 1 fills it." }),
        h("div", { class: "metagent-filter-card metagent-sw-card" },
          h("h3", { class: "metagent-sw-card-title", text: "Amount" }),
          h("div", { class: "metagent-sw-field metagent-sw-field-narrow" },
            h("label", { class: "metagent-sw-label", for: id, text: "Token amount (% of your balance)" }),
            h("input", {
              id,
              class: "metagent-sw-input",
              type: "text",
              inputmode: "decimal",
              autocomplete: "off",
              maxlength: "6",
              value,
              "aria-invalid": damm.percentError ? "true" : null,
              "aria-describedby": `${id}-note`,
              oninput: (e) => {
                const text = e.target.value.trim();
                damm.percentDraft = e.target.value;
                damm.percentError = qf.checkDammPercent(text);
                const note = MetAgent.$(`${id}-note`);
                if (note) {
                  note.textContent = damm.percentError || "";
                  note.className = damm.percentError ? "metagent-sw-error" : "metagent-sw-hint";
                }
                e.target.setAttribute("aria-invalid", damm.percentError ? "true" : "false");
              },
              onchange: commitPercent,
            }),
            h("p", {
              id: `${id}-note`,
              class: damm.percentError ? "metagent-sw-error" : "metagent-sw-hint",
              text: damm.percentError || "",
            }),
          ),
          !sw.qf.wallet && h("p", { class: "metagent-sw-warn", text: "Needs your wallet address (General tab) to read the balance." }),
        ),
        h("div", { class: "metagent-filter-card metagent-sw-card" },
          h("h3", { class: "metagent-sw-card-title", text: "Behaviour" }),
          switchRow({
            id: "metagent-sw-damm-autofill",
            label: "Fill automatically when a pool page opens",
            description: "Stops as soon as you type an amount yourself.",
            checked: sw.qf.dammAutoFill,
            onChange: (on) => sw.saveQf((s) => ({ ...s, dammAutoFill: on })),
          }),
          switchRow({
            id: "metagent-sw-damm-autostart",
            label: qf.AUTO_START_LABEL,
            description: "Not on page load. You still approve in your wallet.",
            warn: true,
            checked: sw.qf.dammAutoStart,
            onChange: (on) => sw.saveQf((s) => ({ ...s, dammAutoStart: on })),
          }),
          switchRow({
            id: "metagent-sw-damm-risk",
            label: "Auto-tick Meteora's unverified-token warning",
            description: "Removes a safety prompt. Only turn this on if you check tokens yourself.",
            warn: true,
            checked: sw.qf.autoTickRisk,
            onChange: (on) => sw.saveQf((s) => ({ ...s, autoTickRisk: on })),
          }),
        ),
      ];
    },
    actions() {
      return [];
    },
    onLeave() {
      commitPercent(); // closing the window or switching tabs before the field lost focus
      damm.percentDraft = null;
      damm.percentError = null;
    },
    discardAll() {
      damm.percentDraft = null;
      damm.percentError = null;
    },
  };
})();
