/* ──────────────────────────────────────────────────────────────
   MetAgent — Colour presets
   Each preset is three colours: primary (tints the dark window
   background and the grey text), secondary (highlights, active states,
   solid accents) and tertiary (main buttons; their gradients stay within
   the tertiary's hue).
   Translucent borders, glows and washes use --metagent-glow: the secondary,
   or a tint of the primary when the secondary is near-white (white light on
   a coloured window reads as grey haze). Those near-white presets also build
   the secondary's shades (soft/light/pale/deep/deeper) from the glow, so active
   buttons and value colours keep a hue instead of turning grey or white.
   Amethyst, Blaze, Candy and Midnight also get thin outlines on tinted badges
   and chips plus a rim and lift on solid buttons (EMPHASIS below).
   Status colours (ok/warn/danger) keep their meaning but get a per-preset
   shade from STATUS below, picked to stand out from the preset's colours.
   Pool type colours follow the preset instead, like Default (where DLMM is
   the secondary): DLMM is the glow colour, DAMM v2 a lighter shade of it,
   and Top Pool the tertiary. Fewer hues keep the presets calm.
   The stylesheets read everything as var(--metagent-…, <default colour>),
   so with the default preset nothing is set and every window looks
   exactly as before.
   Loaded by both content-script entries (scanner + Meteora Quick Fill).
   ────────────────────────────────────────────────────────────── */

var MetAgent = window.MetAgent = window.MetAgent || {};

(function() {
  if (MetAgent.applyTheme) return;

  const STORAGE_KEY = "metagent_theme";
  const DEFAULT_ID = "default";
  // Every top-level MetAgent window (each must call MetAgent.paintTheme when created)
  const ROOTS = [
    "#metagent-widget",
    "#metagent-modal-overlay",
    "#metagent-notifications-overlay",
    "#metagent-settings-overlay",
    "#metagent-qf",
  ];
  const WHITE = "#FFFFFF";
  const DARK = "#0B0718";

  MetAgent.THEME_STORAGE_KEY = STORAGE_KEY;
  MetAgent.themePresets = Object.freeze([
    { id: DEFAULT_ID, name: "Default", primary: "#251648", secondary: "#8B5CF6", tertiary: "#FF5A1F" },
    { id: "amethyst", name: "Amethyst", primary: "#723CD6", secondary: "#FCFFFF", tertiary: "#EDB158" },
    { id: "blaze", name: "Blaze", primary: "#EE5001", secondary: "#FCFFFF", tertiary: "#C8FD03" },
    { id: "candy", name: "Candy", primary: "#7BDFF2", secondary: "#FCFFFF", tertiary: "#F2B5D4" },
    { id: "jungle", name: "Jungle", primary: "#012B1D", secondary: "#01B36C", tertiary: "#FEB192" },
    { id: "crimson", name: "Crimson", primary: "#6D0317", secondary: "#E52150", tertiary: "#F4EB06" },
    { id: "midnight", name: "Midnight", primary: "#04183B", secondary: "#2C92E5", tertiary: "#ED1F9E" },
  ].map(Object.freeze));

  // Status colours per preset: [base (fill/border/dot), text].
  // Green stays green, red stays red, amber stays amber; only the shade moves
  // away from the preset's colours. On green Jungle, "ok" is a light mint in
  // the secondary's own hue (not lime), so the window keeps one green family;
  // its lightness still sets it apart from the emerald.
  // Top Pool follows the tertiary, so warn avoids the tertiary's hue.
  const STATUS = Object.freeze({
    amethyst: { ok: ["#10B981", "#34D399"], warn: ["#FFF200", "#FFF68F"], danger: ["#F43F5E", "#FDA4AF"] },
    blaze: { ok: ["#10B981", "#34D399"], warn: ["#FACC15", "#FDE047"], danger: ["#FF3D7F", "#FF9EBF"] },
    candy: { ok: ["#22C55E", "#4ADE80"], warn: ["#F59E0B", "#FCD34D"], danger: ["#FF4A33", "#FF9C8F"] },
    jungle: { ok: ["#76E9BB", "#A7F3D0"], warn: ["#F59E0B", "#FCD34D"], danger: ["#F43F5E", "#FDA4AF"] },
    crimson: { ok: ["#10B981", "#34D399"], warn: ["#FB923C", "#FDBA74"], danger: ["#FF8FA3", "#FFD6DE"] },
    midnight: { ok: ["#22C55E", "#4ADE80"], warn: ["#F59E0B", "#FCD34D"], danger: ["#FF4A33", "#FF9C8F"] },
  });
  MetAgent.STATUS_ROLES = Object.freeze(["ok", "warn", "danger", "dlmm", "damm", "top"]);

  // Presets that get thin outlines on tinted badges/chips and a lift under solid
  // buttons (Default, Jungle and Crimson already read well without them).
  // The stylesheets read these as var(--metagent-ring, none) etc., so an unset
  // variable leaves a preset exactly as it was.
  const OUTLINED = new Set(["amethyst", "blaze", "candy", "midnight"]);
  const EMPHASIS = Object.freeze({
    "--metagent-ring": "1px solid color-mix(in srgb, currentColor 55%, transparent)",
    "--metagent-btn-ring": "1px solid rgba(0, 0, 0, 0.35)",
    "--metagent-lift": "drop-shadow(0 2px 4px rgba(0, 0, 0, 0.55))",
  });

  // Unknown or tampered ids fall back to the default preset
  MetAgent.findThemePreset = function(id) {
    return MetAgent.themePresets.find((p) => p.id === id) || MetAgent.themePresets[0];
  };

  // ── Colour math (sRGB hex only; preset values are fixed, never user input) ──
  function toRgb(hex) {
    const n = parseInt(hex.slice(1), 16);
    return [n >> 16, (n >> 8) & 255, n & 255];
  }
  function toHex(rgb) {
    return "#" + rgb.map((c) => Math.round(c).toString(16).padStart(2, "0")).join("").toUpperCase();
  }
  // weight = share of colour a
  function mix(a, b, weight) {
    const ca = toRgb(a), cb = toRgb(b);
    return toHex(ca.map((c, i) => c * weight + cb[i] * (1 - weight)));
  }
  function hue(hex) {
    const [r, g, b] = toRgb(hex).map((c) => c / 255);
    const max = Math.max(r, g, b), min = Math.min(r, g, b), d = max - min;
    if (d === 0) return 0;
    let h;
    if (max === r) h = (g - b) / d + (g < b ? 6 : 0);
    else if (max === g) h = (b - r) / d + 2;
    else h = (r - g) / d + 4;
    return Math.round(h * 600) / 10;
  }
  function luminance(hex) {
    const [r, g, b] = toRgb(hex).map((c) => {
      const s = c / 255;
      return s <= 0.03928 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
    });
    return 0.2126 * r + 0.7152 * g + 0.0722 * b;
  }
  function contrast(a, b) {
    const la = luminance(a), lb = luminance(b);
    return (Math.max(la, lb) + 0.05) / (Math.min(la, lb) + 0.05);
  }
  // Text colour (white or near-black) that reads best on every given background
  function readableOn(backgrounds) {
    const worst = (fg) => Math.min(...backgrounds.map((bg) => contrast(fg, bg)));
    return worst(WHITE) >= worst(DARK) ? WHITE : DARK;
  }
  MetAgent.themeContrast = contrast;

  // Colour of translucent borders, glows and washes. A near-white secondary
  // would light the window grey, so those presets use a light tint of the
  // primary instead (lavender on Amethyst).
  function glowOf(p) {
    const rgb = toRgb(p.secondary);
    const nearWhite = luminance(p.secondary) > 0.8 && Math.max(...rgb) - Math.min(...rgb) < 26;
    return nearWhite ? mix(p.primary, WHITE, 0.6) : p.secondary;
  }
  MetAgent.themeGlow = (id) => glowOf(MetAgent.findThemePreset(id));

  // CSS variables for a preset; empty for the default (the stylesheets' fallbacks apply)
  MetAgent.themeVars = function(id) {
    const p = MetAgent.findThemePreset(id);
    if (p.id === DEFAULT_ID) return {};
    const s = p.secondary, t = p.tertiary;
    // Gradient partner of the tertiary: a slightly lighter tertiary, not a blend
    // with the secondary (that blend made a muddy third hue on most presets)
    const accent = mix(t, WHITE, 0.8);
    const g = glowOf(p);
    // Base of the secondary's shades. A near-white secondary would turn active
    // buttons into grey blocks and value colours plain white, so those presets
    // build the shades from the glow instead (the secondary itself stays white).
    const sb = g === s ? s : g;
    const deep = mix(sb, "#000000", 0.85);
    const deeper = mix(sb, "#000000", 0.7);
    const status = {
      ...STATUS[p.id],
      dlmm: [g, mix(g, WHITE, 0.45)],
      // Lighter shade of the glow; a glow that's already pale (Candy) gets a darker one
      damm: luminance(g) > 0.5 ? [mix(g, "#000000", 0.6), mix(g, WHITE, 0.8)] : [mix(g, WHITE, 0.4), mix(g, WHITE, 0.15)],
      top: [t, mix(t, WHITE, 0.6)],
    };
    const statusVars = {};
    for (const role of MetAgent.STATUS_ROLES) {
      const [base, text] = status[role];
      statusVars[`--metagent-${role}`] = base;
      statusVars[`--metagent-${role}-text`] = text;
      // Second gradient stop of tinted boxes
      statusVars[`--metagent-${role}-deep`] = mix(base, "#000000", 0.85);
    }
    return {
      ...statusVars,
      "--metagent-bg-h": String(hue(p.primary)),
      // Lightness of the window's top glow; dimmer than Default's so the
      // background keeps the preset's colour instead of a bright spotlight
      "--metagent-bg-glow": "12.5%",
      "--metagent-secondary": s,
      "--metagent-glow": g,
      "--metagent-secondary-soft": mix(sb, WHITE, 0.55),
      "--metagent-secondary-light": mix(sb, WHITE, 0.75),
      "--metagent-secondary-pale": mix(sb, WHITE, 0.3),
      "--metagent-secondary-deep": deep,
      "--metagent-secondary-deeper": deeper,
      "--metagent-tertiary": t,
      "--metagent-tertiary-soft": mix(t, WHITE, 0.6),
      "--metagent-accent": accent,
      "--metagent-on-secondary": readableOn([s, deep, deeper]),
      "--metagent-on-tertiary": readableOn([t, accent]),
      ...(OUTLINED.has(p.id) ? EMPHASIS : {}),
    };
  };

  // Every variable a preset can set, so switching back to Default clears them all
  const VAR_NAMES = Object.keys(MetAgent.themeVars("amethyst"));

  let currentId = DEFAULT_ID;
  MetAgent.getThemeId = () => currentId;

  // Sets the variables inline on one MetAgent root window (CSSOM: not blocked by
  // the host page's CSP, unlike an injected <style>). Called when a root is
  // created and on every theme change; children inherit the variables.
  MetAgent.paintTheme = function(el) {
    if (!el?.style) return;
    const vars = MetAgent.themeVars(currentId);
    for (const name of VAR_NAMES) {
      if (vars[name]) el.style.setProperty(name, vars[name]);
      else el.style.removeProperty(name);
    }
  };

  MetAgent.applyTheme = function(id) {
    currentId = MetAgent.findThemePreset(id).id;
    if (typeof document === "undefined") return; // test sandbox
    document.querySelectorAll(ROOTS.join(",")).forEach(MetAgent.paintTheme);
  };

  // Saves the choice; every tab (and Meteora) re-applies it through storage.onChanged
  MetAgent.saveTheme = function(id) {
    const preset = MetAgent.findThemePreset(id);
    MetAgent.applyTheme(preset.id);
    try {
      return MetAgent.extApi?.storage?.local?.set({ [STORAGE_KEY]: preset.id });
    } catch (e) {
      return undefined;
    }
  };

  const storage = MetAgent.extApi?.storage;
  try {
    storage?.local?.get([STORAGE_KEY], (res) => {
      const id = res?.[STORAGE_KEY];
      if (id) MetAgent.applyTheme(id);
    });
    storage?.onChanged?.addListener((changes, area) => {
      if (area === "local" && changes[STORAGE_KEY]) MetAgent.applyTheme(changes[STORAGE_KEY].newValue);
    });
  } catch (e) {
    // Extension context gone (reloaded extension): keep the default colours
  }
})();
