/* ──────────────────────────────────────────────────────────────
   MetAgent — Quick Fill: defaults, stored settings, backup files
   What a new install starts with, the lenient clean-up of stored
   settings and the strict check of imported files. Pure logic;
   loads in both content-script entries
   ────────────────────────────────────────────────────────────── */

var MetAgent = window.MetAgent = window.MetAgent || {};
MetAgent.qf = MetAgent.qf || {};

(function(qf) {
  const asText = qf.asText;
  const defaultHotkey = (n) => ({ code: `Digit${n}`, keyChar: String(n), alt: true, ctrl: false, shift: false, label: `Alt + ${n}` });

  // ── Defaults ──
  qf.defaultStrategies = function(kind) {
    if (kind === "dlmm") {
      return [{ name: "Spot tight", tokenPct: "0", solAmount: "0.1", rangeDown: "10", rangeUp: "10", shape: "Spot", autoStart: false }];
    }
    if (kind === "createDlmm") {
      return [{ name: "1% / 100", quote: "SOL", priceOffset: "0", feeMode: "Base + Quote", liquidityMining: false, baseFee: "1", binStep: "100" }];
    }
    return [{
      name: "Fixed 1%", quote: "SOL", basePct: "100", collection: "Base + Quote", compoundPct: "50",
      schedulerType: "Linear", initialFee: "50", dynamicFee: false, feeMode: "Fixed", feeTier: "1",
    }];
  };

  // What a newly added slot starts with: the default values under a neutral name
  qf.newStrategy = function(kind, slot) {
    const [template] = qf.defaultStrategies(kind);
    return slot === 0 ? template : { ...template, name: `Strategy ${slot + 1}` };
  };

  // Adds a strategy unless the page is full. Skips numbers already in use, which deleting can leave behind.
  qf.addStrategy = function(settings, kind) {
    const list = settings[kind];
    if (list.length >= qf.MAX_STRATEGIES[kind]) return settings;
    const taken = new Set(list.map((s) => s.name));
    let number = list.length + 1;
    while (taken.has(`Strategy ${number}`)) number++;
    return { ...settings, [kind]: [...list, qf.newStrategy(kind, number - 1)] };
  };

  // Removes one strategy; later ones move up a slot. A page always keeps at least one.
  qf.removeStrategy = function(settings, kind, slot) {
    const list = settings[kind];
    if (list.length <= 1 || !list[slot]) return settings;
    return { ...settings, [kind]: list.filter((_, i) => i !== slot) };
  };

  qf.defaultSettings = function() {
    return {
      version: qf.SETTINGS_VERSION,
      wallet: "",
      autoTickRisk: false,
      dammAutoFill: true,
      dammAutoStart: false,
      dammPercent: "100",
      hotkeys: Array.from({ length: qf.HOTKEY_SLOTS }, (_, i) => defaultHotkey(i + 1)),
      dlmm: qf.defaultStrategies("dlmm"),
      createDlmm: qf.defaultStrategies("createDlmm"),
      createDamm: qf.defaultStrategies("createDamm"),
    };
  };

  // Options added after strategies were first saved: missing means off, so older settings and backups stay valid
  const ADDED_LATER = new Set(["autoStart"]);

  // Copies only the fields a strategy has, so unknown or hostile keys can't reach storage
  function pickStrategy(kind, input) {
    const template = qf.defaultStrategies(kind)[0];
    const out = {};
    for (const key of Object.keys(template)) {
      const value = input?.[key];
      if (value === undefined && ADDED_LATER.has(key)) out[key] = template[key];
      else if (typeof template[key] === "boolean") out[key] = value;
      else out[key] = typeof value === "number" || typeof value === "string" ? asText(value) : "";
    }
    return out;
  }

  // Lenient: used on load, so one bad stored value falls back to its default instead of losing the rest
  qf.sanitizeSettings = function(input) {
    const defaults = qf.defaultSettings();
    if (!input || typeof input !== "object") return defaults;
    const out = { ...defaults };
    if (typeof input.wallet === "string" && input.wallet.trim() && !qf.checkWallet(input.wallet)) out.wallet = input.wallet.trim();
    if (typeof input.autoTickRisk === "boolean") out.autoTickRisk = input.autoTickRisk;
    if (typeof input.dammAutoFill === "boolean") out.dammAutoFill = input.dammAutoFill;
    if (typeof input.dammAutoStart === "boolean") out.dammAutoStart = input.dammAutoStart;
    if (!qf.checkDammPercent(input.dammPercent)) out.dammPercent = asText(input.dammPercent);

    for (const kind of Object.keys(qf.MAX_STRATEGIES)) {
      const list = Array.isArray(input[kind]) ? input[kind].slice(0, qf.MAX_STRATEGIES[kind]) : [];
      if (!list.length) continue;
      // A bad entry is replaced where it stands, so the strategies after it keep their hotkeys
      out[kind] = list.map((stored, slot) => {
        const picked = pickStrategy(kind, stored);
        return Object.keys(qf.validateStrategy(kind, picked)).length ? qf.newStrategy(kind, slot) : picked;
      });
    }

    if (Array.isArray(input.hotkeys)) {
      const accepted = [];
      out.hotkeys = defaults.hotkeys.map((fallback, i) => {
        const hk = MetAgent.hotkey.fromStored(input.hotkeys[i]);
        const chosen = !hk || qf.checkHotkey(hk, accepted) ? fallback : hk;
        accepted.push(chosen);
        return chosen;
      });
    }
    return out;
  };

  // ── Backup files ──
  // Strict: a file is all-or-nothing, so an invalid one changes nothing.
  // Returns { settings } or { error }.
  qf.parseImport = function(text) {
    let data;
    try {
      data = JSON.parse(text);
    } catch {
      return { error: "This file isn't valid JSON." };
    }
    if (!data || typeof data !== "object" || data.format !== qf.EXPORT_FORMAT) return { error: "This isn't a MetAgent Quick Fill backup." };
    if (data.version !== qf.SETTINGS_VERSION) return { error: "This backup is from an unsupported version." };
    return qf.checkImportedSettings(data);
  };

  // Strict check of a parsed Quick Fill settings object (the format/version marker is checked by the caller).
  // Also used by the full backup file (src/settings/backup.js). Returns { settings } or { error }.
  qf.checkImportedSettings = function(data) {
    if (!data || typeof data !== "object") return { error: "This backup has no Quick Fill settings." };
    const walletError = qf.checkWallet(data.wallet);
    if (walletError) return { error: walletError };
    if (qf.checkDammPercent(data.dammPercent)) return { error: "The DAMM percentage in this file is invalid." };
    if (typeof data.autoTickRisk !== "boolean" || typeof data.dammAutoFill !== "boolean") return { error: "This backup has invalid options." };
    // Added later: a backup from before it has none
    if (data.dammAutoStart !== undefined && typeof data.dammAutoStart !== "boolean") return { error: "This backup has invalid options." };

    for (const kind of Object.keys(qf.MAX_STRATEGIES)) {
      const list = data[kind];
      if (!Array.isArray(list) || list.length < 1 || list.length > qf.MAX_STRATEGIES[kind]) return { error: "This backup has the wrong number of strategies." };
      for (const strategy of list) {
        const errors = qf.validateStrategy(kind, pickStrategy(kind, strategy));
        const field = Object.keys(errors)[0];
        if (field) return { error: `Invalid value for "${field}" in this backup.` };
      }
    }

    if (!Array.isArray(data.hotkeys) || data.hotkeys.length !== qf.HOTKEY_SLOTS) return { error: "This backup has invalid hotkeys." };
    const seen = [];
    for (const raw of data.hotkeys) {
      const hk = MetAgent.hotkey.fromStored(raw);
      if (!hk || qf.checkHotkey(hk, seen)) return { error: "This backup has invalid hotkeys." };
      seen.push(hk);
    }
    return { settings: qf.sanitizeSettings(data) };
  };
})(MetAgent.qf);
