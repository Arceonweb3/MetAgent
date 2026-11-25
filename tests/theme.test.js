import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { loadMetAgent, fakeStorage, ROOT } from "./load.js";

const M = loadMetAgent(["src/shared/pools.js", "src/shared/solana.js", "src/shared/store.js", "src/config.js", "src/theme.js"]);
const HEX = /^#[0-9A-F]{6}$/;

// Minimal element with the CSSOM calls paintTheme uses
function fakeEl() {
  const props = new Map();
  return { props, style: { setProperty: (k, v) => props.set(k, v), removeProperty: (k) => props.delete(k) } };
}

test("eight presets with the user's colours, default first", () => {
  const ids = Array.from(M.themePresets, (p) => p.id);
  assert.equal(ids.length, 8);
  assert.equal(ids[0], "default");
  assert.equal(new Set(ids).size, 8);
  for (const p of M.themePresets) {
    for (const c of [p.primary, p.secondary, p.tertiary]) assert.match(c, HEX, `${p.id} ${c}`);
  }
  const m = M.findThemePreset("midnight");
  assert.deepEqual([m.primary, m.secondary, m.tertiary], ["#04183B", "#2C92E5", "#ED1F9E"]);
  const d = M.findThemePreset("delta");
  assert.deepEqual([d.primary, d.secondary, d.tertiary], ["#18181B", "#2F7D5C", "#36B985"]);
});

test("every preset has its own mascot logo, shipped and web-accessible; unknown ids get Default's", () => {
  const L = loadMetAgent(["src/shared/pools.js", "src/shared/solana.js", "src/shared/store.js", "src/config.js", "src/theme.js"], { extApi: { runtime: { getURL: (p) => `ext://${p}` } } });
  assert.equal(L.themeLogo("nope"), L.themeLogo("default"));
  const logos = L.themePresets.map((p) => L.themeLogo(p.id));
  assert.equal(new Set(logos).size, 8);
  const manifest = JSON.parse(fs.readFileSync(path.join(ROOT, "src/manifest.json"), "utf8"));
  const accessible = manifest.web_accessible_resources.flatMap((r) => r.resources);
  for (const url of logos) {
    const file = url.replace("ext://", "");
    assert.ok(fs.readFileSync(path.join(ROOT, file)).subarray(1, 4).toString() === "PNG", `${file} is a PNG`);
    assert.ok(accessible.some((r) => r === file || (r.endsWith("/*.png") && file.startsWith(r.slice(0, -5)) && file.endsWith(".png"))), `${file} is web-accessible`);
  }
});

test("logo glow uses a preset colour with a bounded alpha; Default keeps the CSS fallback", () => {
  assert.equal(M.themeVars("default")["--metagent-logo-glow"], undefined);
  assert.deepEqual({ ...M.themeLogoGlow("default") }, { colour: "#FF5A1F", alpha: 0.35 });
  for (const p of M.themePresets.filter((x) => x.id !== "default")) {
    const { colour, alpha } = M.themeLogoGlow(p.id);
    assert.ok([p.primary, p.secondary, p.tertiary].includes(colour), `${p.id} ${colour}`);
    assert.ok(alpha >= 0.2 && alpha <= 0.5, `${p.id} alpha ${alpha}`);
    assert.match(M.themeVars(p.id)["--metagent-logo-glow"], /^rgba\(\d+, \d+, \d+, 0\.\d+\)$/);
  }
  // Mascot head colours: candy is cyan (primary), jungle/midnight use the secondary
  assert.equal(M.themeLogoGlow("candy").colour, "#7BDFF2");
  assert.equal(M.themeLogoGlow("midnight").colour, "#2C92E5");
});

test("unknown or tampered ids fall back to the default preset", () => {
  for (const id of [undefined, null, "", "nope", "__proto__", "constructor", 3]) {
    assert.equal(M.findThemePreset(id).id, "default");
  }
});

test("default sets no variables, so the stylesheet fallbacks apply unchanged", () => {
  assert.deepEqual({ ...M.themeVars("default") }, {});
});

// Outline/lift variables: only on the presets that need the extra definition
const OUTLINED = ["amethyst", "blaze", "candy", "midnight", "delta"];
const EMPHASIS_VARS = ["--metagent-ring", "--metagent-btn-ring", "--metagent-lift"];
const DELTA_SURFACE_VARS = [
  "--metagent-bg-s", "--metagent-bg-text-s", "--metagent-bg-muted-s", "--metagent-bg-icon-s",
  "--metagent-bg-glow-h", "--metagent-bg-glow-s", "--metagent-bg-mid-s", "--metagent-bg-end-s",
];
const OPTIONAL_VARS = [...EMPHASIS_VARS, ...DELTA_SURFACE_VARS];

test("every other preset sets the same complete set of valid variables", () => {
  const names = Object.keys(M.themeVars("amethyst")).filter((k) => !OPTIONAL_VARS.includes(k)).sort();
  assert.ok(names.includes("--metagent-secondary") && names.includes("--metagent-on-tertiary"));
  for (const p of M.themePresets.slice(1)) {
    const vars = M.themeVars(p.id);
    assert.deepEqual(Object.keys(vars).filter((k) => !OPTIONAL_VARS.includes(k)).sort(), names);
    for (const k of DELTA_SURFACE_VARS) {
      assert.equal(k in vars, p.id === "delta", `${p.id} ${k}`);
    }
    for (const [k, v] of Object.entries(vars)) {
      if (EMPHASIS_VARS.includes(k)) continue;
      if (k === "--metagent-bg-h" || k === "--metagent-bg-glow-h") assert.ok(+v >= 0 && +v < 360, `${p.id} hue ${k}=${v}`);
      else if (k === "--metagent-bg-glow" || DELTA_SURFACE_VARS.includes(k)) assert.match(v, /^\d+(\.\d+)?%$/, `${p.id} pct ${k}=${v}`);
      else if (k === "--metagent-logo-glow") assert.match(v, /^rgba\(/, `${p.id} logo glow ${v}`);
      else assert.match(v, HEX, `${p.id} ${k}`);
    }
    assert.equal(vars["--metagent-secondary"], p.secondary);
    assert.equal(vars["--metagent-tertiary"], p.tertiary);
  }
});

test("button text is readable on every preset's secondary and tertiary", () => {
  for (const p of M.themePresets.slice(1)) {
    const v = M.themeVars(p.id);
    assert.ok(M.themeContrast(v["--metagent-on-tertiary"], p.tertiary) >= 3, `${p.id} on-tertiary`);
    assert.ok(M.themeContrast(v["--metagent-on-secondary"], p.secondary) >= 3, `${p.id} on-secondary`);
  }
  // Light accents get dark text
  assert.notEqual(M.themeVars("blaze")["--metagent-on-tertiary"], "#FFFFFF");
  assert.notEqual(M.themeVars("amethyst")["--metagent-on-secondary"], "#FFFFFF");
});

test("button text is readable on both stops of every button gradient", () => {
  for (const p of M.themePresets.slice(1)) {
    const v = M.themeVars(p.id);
    assert.ok(M.themeContrast(v["--metagent-on-tertiary"], v["--metagent-accent"]) >= 3, `${p.id} on-tertiary vs accent`);
    for (const k of ["--metagent-secondary-deep", "--metagent-secondary-deeper"]) {
      assert.ok(M.themeContrast(v["--metagent-on-secondary"], v[k]) >= 3, `${p.id} on-secondary vs ${k}`);
    }
  }
});

test("near-white secondaries build their shades from the glow, not grey", () => {
  for (const id of ["amethyst", "blaze", "candy"]) {
    const v = M.themeVars(id);
    const glow = v["--metagent-glow"];
    for (const k of ["--metagent-secondary-soft", "--metagent-secondary-deep", "--metagent-secondary-deeper"]) {
      assert.ok(hueDist(v[k], glow) <= 6, `${id} ${k} ${v[k]} follows the glow ${glow}`);
      // The old grey shades (#D6D9D9, #B0B3B3) sit near 0.01
      assert.ok(hueSat(v[k]).s >= 0.2, `${id} ${k} ${v[k]} is not grey`);
    }
  }
  // Real-colour secondaries are unchanged: shades still come from the secondary
  assert.equal(M.themeVars("crimson")["--metagent-secondary-deep"], "#C31C44");
  assert.equal(M.themeVars("jungle")["--metagent-secondary-soft"], "#73D5AE");
});

test("outline and lift variables only on the presets that need them", () => {
  for (const p of M.themePresets) {
    const keys = Object.keys(M.themeVars(p.id));
    for (const k of EMPHASIS_VARS) {
      assert.equal(keys.includes(k), OUTLINED.includes(p.id), `${p.id} ${k}`);
    }
  }
  // Amethyst carries every variable, so switching to Default/Jungle/Crimson clears the outlines
  const el = fakeEl();
  M.applyTheme("amethyst");
  M.paintTheme(el);
  assert.ok(el.props.has("--metagent-ring"));
  M.applyTheme("jungle");
  M.paintTheme(el);
  assert.ok(!el.props.has("--metagent-ring"));
  M.applyTheme("default");
});

test("accent stays in the tertiary's hue instead of blending with the secondary", () => {
  const hueOf = (hex) => {
    const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255);
    const max = Math.max(r, g, b), d = max - Math.min(r, g, b);
    if (!d) return null;
    const h = max === r ? (g - b) / d + (g < b ? 6 : 0) : max === g ? (b - r) / d + 2 : (r - g) / d + 4;
    return h * 60;
  };
  for (const p of M.themePresets.slice(1)) {
    const a = hueOf(M.themeVars(p.id)["--metagent-accent"]), t = hueOf(p.tertiary);
    const diff = Math.min(Math.abs(a - t), 360 - Math.abs(a - t));
    assert.ok(diff < 3, `${p.id} accent hue ${a} vs tertiary ${t}`);
  }
});

test("primary sets the background hue", () => {
  assert.ok(Math.abs(+M.themeVars("jungle")["--metagent-bg-h"] - 160) < 2);
  assert.ok(Math.abs(+M.themeVars("blaze")["--metagent-bg-h"] - 20) < 2);
});

// ── Status & type colours ───────────────────────────────────────────
function rgbOf(hex) {
  return [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255);
}
function hueSat(hex) {
  const [r, g, b] = rgbOf(hex);
  const max = Math.max(r, g, b), min = Math.min(r, g, b), d = max - min;
  const l = (max + min) / 2;
  const s = d === 0 ? 0 : d / (1 - Math.abs(2 * l - 1));
  if (!d) return { h: 0, s: 0 };
  const h = max === r ? (g - b) / d + (g < b ? 6 : 0) : max === g ? (b - r) / d + 2 : (r - g) / d + 4;
  return { h: h * 60, s };
}
const hueDist = (a, b) => {
  const d = Math.abs(hueSat(a).h - hueSat(b).h);
  return Math.min(d, 360 - d);
};
// Card background as the stylesheets draw it: hsl(bgH bgS 11%)
function cardBg(h, s = 0.5) {
  const l = 0.11, c = (1 - Math.abs(2 * l - 1)) * s, x = c * (1 - Math.abs(((h / 60) % 2) - 1)), m = l - c / 2;
  const [r, g, b] = h < 60 ? [c, x, 0] : h < 120 ? [x, c, 0] : h < 180 ? [0, c, x] : h < 240 ? [0, x, c] : h < 300 ? [x, 0, c] : [c, 0, x];
  return "#" + [r, g, b].map((v) => Math.round((v + m) * 255).toString(16).padStart(2, "0")).join("").toUpperCase();
}
function lightness(hex) {
  const [r, g, b] = rgbOf(hex);
  return (Math.max(r, g, b) + Math.min(r, g, b)) / 2;
}
const BANDS = { ok: [80, 175], warn: [25, 60], danger: [335, 15] };
const inBand = (h, [lo, hi]) => (lo <= hi ? h >= lo && h <= hi : h >= lo || h <= hi);
const role = (p, r) => M.themeVars(p.id)[`--metagent-${r}`];

test("every preset sets base, text and deep colours for each status role", () => {
  for (const p of M.themePresets.slice(1)) {
    const v = M.themeVars(p.id);
    for (const r of M.STATUS_ROLES) {
      for (const suffix of ["", "-text", "-deep"]) assert.match(v[`--metagent-${r}${suffix}`] || "", HEX, `${p.id} ${r}${suffix}`);
    }
    assert.equal(v["--metagent-top"], p.tertiary, `${p.id} Top Pool follows the tertiary`);
  }
});

test("status colours keep their meaning (green ok, amber warn, red danger)", () => {
  for (const p of M.themePresets.slice(1)) {
    for (const [r, band] of Object.entries(BANDS)) {
      for (const suffix of ["", "-text"]) {
        const c = M.themeVars(p.id)[`--metagent-${r}${suffix}`];
        assert.ok(inBand(hueSat(c).h, band), `${p.id} ${r}${suffix} ${c} hue ${hueSat(c).h.toFixed(0)}`);
      }
    }
  }
});

test("status text is readable on the preset's card background", () => {
  for (const p of M.themePresets.slice(1)) {
    const vars = M.themeVars(p.id);
    const s = vars["--metagent-bg-s"] ? parseFloat(vars["--metagent-bg-s"]) / 100 : 0.5;
    const bg = cardBg(+vars["--metagent-bg-h"], s);
    for (const r of M.STATUS_ROLES) {
      const c = vars[`--metagent-${r}-text`];
      assert.ok(M.themeContrast(c, bg) >= 4.5, `${p.id} ${r}-text ${c} on ${bg}`);
    }
  }
});

test("status colours stand out from the preset's own colours", () => {
  for (const p of M.themePresets.slice(1)) {
    for (const r of ["ok", "warn", "danger"]) {
      const c = role(p, r);
      for (const theme of [p.primary, p.secondary]) {
        if (hueSat(theme).s < 0.2 || hueSat(theme).s === 0) continue; // white/grey: no hue to clash with
        const ok = hueDist(c, theme) >= 25 || M.themeContrast(c, theme) >= 1.8;
        assert.ok(ok, `${p.id} ${r} ${c} too close to ${theme}`);
      }
    }
  }
});

test("status and type colours are distinct from each other", () => {
  const deltaEmeraldRoles = new Set(["dlmm", "damm", "ok", "top"]);
  for (const p of M.themePresets.slice(1)) {
    for (const group of [["dlmm", "top"], ["damm", "top"], ["ok", "warn", "danger", "top"]]) {
      for (let i = 0; i < group.length; i++) {
        for (let j = i + 1; j < group.length; j++) {
          const rA = group[i], rB = group[j];
          const a = role(p, rA), b = role(p, rB);
          // Delta stays monochrome emerald across DLMM/V4, DAMM/V3, ok and TOP: check lightness separation there
          if (p.id === "delta" && deltaEmeraldRoles.has(rA) && deltaEmeraldRoles.has(rB)) {
            assert.ok(Math.abs(lightness(a) - lightness(b)) >= 0.12 && M.themeContrast(a, b) >= 1.35,
              `${p.id} ${rA} ${a} vs ${rB} ${b} lightness/contrast separation`);
          } else {
            assert.ok(hueDist(a, b) >= 20, `${p.id} ${rA} ${a} vs ${rB} ${b}`);
          }
        }
      }
    }
  }
});

test("pool type colours follow the preset: DLMM is the glow colour, DAMM v2 a visibly lighter shade", () => {
  for (const p of M.themePresets.slice(1)) {
    const v = M.themeVars(p.id), g = v["--metagent-glow"];
    assert.equal(v["--metagent-dlmm"], g, `${p.id} DLMM follows the glow colour`);
    for (const c of [v["--metagent-damm"], v["--metagent-dlmm-text"], v["--metagent-damm-text"]]) {
      if (hueSat(g).s < 0.2) continue;
      assert.ok(hueDist(c, g) < 6, `${p.id} ${c} stays in the hue of ${g}`);
    }
    assert.ok(M.themeContrast(v["--metagent-dlmm"], v["--metagent-damm"]) >= 1.3, `${p.id} DLMM vs DAMM v2 base`);
  }
});

test("glow is the secondary, or a primary tint when the secondary is near-white", () => {
  for (const p of M.themePresets.slice(1)) {
    const g = M.themeVars(p.id)["--metagent-glow"];
    if (p.secondary === "#FCFFFF") {
      assert.ok(hueDist(g, p.primary) < 6 && hueSat(g).s >= 0.3, `${p.id} glow ${g} tints the primary ${p.primary}`);
    } else {
      assert.equal(g, p.secondary, `${p.id} glow is the secondary`);
    }
  }
});

test("paintTheme sets a preset's variables and clears them again for default", () => {
  const T = loadMetAgent(["src/shared/pools.js", "src/shared/solana.js", "src/shared/store.js", "src/config.js", "src/theme.js"]);
  const el = fakeEl();
  T.paintTheme(el);
  assert.equal(el.props.size, 0);
  const vars = T.themeVars("crimson");
  T.applyTheme("crimson"); // no document in the sandbox: only the current id changes
  T.paintTheme(el);
  assert.equal(el.props.get("--metagent-secondary"), vars["--metagent-secondary"]);
  T.applyTheme("default");
  T.paintTheme(el);
  assert.equal(el.props.size, 0);
});

test("startTheme applies the saved preset and follows later changes; saveTheme stores a known id", async () => {
  const fake = fakeStorage({ metagent_theme: "jungle" });
  const T = loadMetAgent(["src/shared/pools.js", "src/shared/solana.js", "src/shared/store.js", "src/config.js", "src/theme.js"], { extApi: { storage: fake.storage } });
  T.startTheme();
  await new Promise((r) => setTimeout(r, 20));
  assert.equal(T.getThemeId(), "jungle");

  await T.saveTheme("crimson");
  assert.equal(T.getThemeId(), "crimson");
  assert.equal(fake.data.metagent_theme, "crimson");

  // Another tab saved something this version doesn't know: Default
  await fake.storage.local.set({ metagent_theme: "<b>neon</b>" });
  assert.equal(T.getThemeId(), "default");
});

test("stopTheme detaches the storage watcher so later storage writes are ignored", async () => {
  const listeners = [];
  const fake = fakeStorage({ metagent_theme: "delta" });
  fake.storage.onChanged = {
    addListener: (fn) => listeners.push(fn),
    removeListener: (fn) => {
      const idx = listeners.indexOf(fn);
      if (idx >= 0) listeners.splice(idx, 1);
    },
  };
  const T = loadMetAgent(["src/shared/pools.js", "src/shared/solana.js", "src/shared/store.js", "src/config.js", "src/theme.js"], { extApi: { storage: fake.storage } });
  T.startTheme();
  await new Promise((r) => setTimeout(r, 20));
  assert.equal(T.getThemeId(), "delta");
  assert.equal(listeners.length, 1);

  T.stopTheme();
  assert.equal(listeners.length, 0);
  await fake.storage.local.set({ metagent_theme: "blaze" });
  assert.equal(T.getThemeId(), "delta", "detached watcher ignores subsequent updates");
});
