// MetAgent mascot poses, animated, generated from the brand logo's geometry (512 × 512 artboard).
// Run: node assets/design/mascot/poses.mjs   → writes assets/design/mascot/metagent-mascot-<pose>.svg
//
// Every pose shares the logo's parts: antenna, ears, helmet with the visor cut out, the cape (one
// smooth dome, as in metagent_logo.png) with its arched chest window, and in that window the
// Meteora-style mark: a circle cut into tapering strips. A pose adds arms (they come out from under
// the cape), eyes, signal lines or small extras. Each SVG carries its own CSS animation loop, so it
// also moves as a plain <img>; prefers-reduced-motion stops it on the pose itself.
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const OUT = path.dirname(fileURLToPath(import.meta.url));
const f = (n) => Math.round(n * 10) / 10;

// The brand gradient (top → bottom), from metagent-mascot-geometry.json
const STOPS = [
  [0, "#FC880B"], [0.075, "#FC880B"], [0.195, "#FB7E06"], [0.373, "#F9672E"],
  [0.608, "#DD339E"], [0.848, "#D315E3"], [0.928, "#C30FEF"], [1, "#C30FEF"],
];
const G = "url(#mg-grad)";

// ── Geometry ──

const HELMET = "M 215 126 L 296 126 C 313 126.5, 348 149, 348 181 L 348 262 C 348 282, 315 299.5, 289 299.5 L 222 299.5 C 196 299.5, 163 282, 163 262 L 163 181 C 163 149, 198 126.5, 215 126 Z";
const VISOR = `<rect x="172" y="164" width="167" height="110" rx="52"/>`;
// The cape: a dome from one pointed side to the other, no neck, no shoulders (traced off the logo)
const CAPE = "M 134 372 C 150 334, 200 310, 255.5 309 C 311 310, 361 334, 377 372 C 366 396, 346 415, 325 427 L 186 427 C 165 415, 145 396, 134 372 Z";
// The chest window: an arch open at the bottom
const WINDOW = "M 187 440 L 187 400 A 68.5 75 0 0 1 324 400 L 324 440 Z";

/**
 * The Meteora-style mark: a circle cut by parallel diagonal gaps into strips. Each strip ends in the
 * circle's arc at the upper right and tapers to a point at the lower left, the middle ones longest.
 */
function meteoraMark({ cx = 262, cy = 370, r = 40, n = 4, gap = 5.5, angle = 44 } = {}) {
  const a = (angle * Math.PI) / 180;
  const u = [Math.cos(a), -Math.sin(a)];  // along a strip, toward the upper right
  const v = [Math.sin(a), Math.cos(a)];   // across the strips, toward the lower right
  const at = (s, t) => [cx + u[0] * s + v[0] * t, cy + u[1] * s + v[1] * t];
  const w = (2 * r - (n - 1) * gap) / n;
  const strips = [];
  for (let k = 0; k < n; k++) {
    const t1 = -r + k * (w + gap) + (k === 0 ? 1.5 : 0);
    const t2 = -r + k * (w + gap) + w - (k === n - 1 ? 1.5 : 0);
    const reach = (t) => Math.sqrt(Math.max(0, r * r - t * t));
    const mid = (t1 + t2) / 2;
    const tail = reach(mid) * 1.18 + 6 + k * 3; // lower strips reach a little further
    const [p1, p2, tip] = [at(reach(t1), t1), at(reach(t2), t2), at(-tail, mid)];
    strips.push(`<path d="M ${f(p1[0])} ${f(p1[1])} A ${r} ${r} 0 0 1 ${f(p2[0])} ${f(p2[1])} L ${f(tip[0])} ${f(tip[1])} Z"/>`);
  }
  return strips.join("");
}

const STOP_LIST = STOPS.map(([o, c]) => `<stop offset="${o}" stop-color="${c}"/>`).join("");

const defs = () => `
  <defs>
    <linearGradient id="mg-grad" gradientUnits="userSpaceOnUse" x1="0" y1="60" x2="0" y2="435">${STOP_LIST}</linearGradient>
    <linearGradient id="mg-shine" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#FFFFFF" stop-opacity="0.34"/><stop offset="0.5" stop-color="#FFFFFF" stop-opacity="0"/></linearGradient>
    <linearGradient id="mg-shade" x1="0" y1="0" x2="0" y2="1"><stop offset="0.45" stop-color="#1A0630" stop-opacity="0"/><stop offset="1" stop-color="#1A0630" stop-opacity="0.38"/></linearGradient>
    <clipPath id="mg-window"><path d="${WINDOW}"/></clipPath>
    <clipPath id="mg-helmet-clip"><path d="${HELMET}"/></clipPath>
    <clipPath id="mg-cape-clip"><path d="${CAPE}"/></clipPath>
    <!-- The body's outline: an arm's rim shows only where the arm lies on the body -->
    <clipPath id="mg-body-clip"><path d="${HELMET}"/><path d="${CAPE}"/><rect x="136" y="182" width="46" height="76" rx="24"/><rect x="329" y="182" width="46" height="76" rx="24"/></clipPath>
    <mask id="mg-head-mask" maskUnits="userSpaceOnUse" x="-100" y="-100" width="712" height="712">
      <rect x="-100" y="-100" width="712" height="712" fill="#FFFFFF"/>
      <g fill="#000000">${VISOR}</g>
    </mask>
    <mask id="mg-cape-mask" maskUnits="userSpaceOnUse" x="-100" y="-100" width="712" height="712">
      <rect x="-100" y="-100" width="712" height="712" fill="#FFFFFF"/>
      <path d="${WINDOW}" fill="#000000"/>
    </mask>
  </defs>`;

// Antenna, ears and helmet (visor cut out), then the cape (chest window cut out) with the mark
const body = () => `
    <g mask="url(#mg-head-mask)">
      <g class="mg-antenna">
        <rect x="249" y="98" width="13" height="38" rx="6.5" fill="${G}"/>
        <circle class="mg-orb" cx="255.5" cy="88" r="22.5" fill="${G}"/>
        <circle cx="248" cy="80" r="6.5" fill="#FFFFFF" opacity="0.55"/>
      </g>
      <rect x="136" y="182" width="46" height="76" rx="24" fill="${G}"/>
      <rect x="329" y="182" width="46" height="76" rx="24" fill="${G}"/>
      <path d="M 150 198 L 150 242 M 361 198 L 361 242" stroke="#1A0630" stroke-opacity="0.28" stroke-width="5" stroke-linecap="round"/>
      <path d="${HELMET}" fill="${G}"/>
      <rect x="163" y="126" width="185" height="174" fill="url(#mg-shine)" clip-path="url(#mg-helmet-clip)"/>
      <path d="M 192 158 Q 208 140, 236 135" stroke="#FFFFFF" stroke-opacity="0.45" stroke-width="7" stroke-linecap="round" fill="none"/>
    </g>
    <path d="M 298 180 Q 318 184, 326 202" stroke="#FFFFFF" stroke-opacity="0.16" stroke-width="6" stroke-linecap="round" fill="none"/>
    ${capePaint()}
    <g class="mg-mark" clip-path="url(#mg-window)" fill="${G}" stroke="${G}" stroke-width="4" stroke-linejoin="round">${meteoraMark()}</g>`;

// The cape's paint (colour, shade toward the edge, shine), window cut out. Drawn once for the body and
// again, faded, over each arm's root so the arm grows out of the cape with no seam.
function capePaint(mask = "", shine = true) {
  return `<g${mask ? ` mask="${mask}"` : ""}><g mask="url(#mg-cape-mask)">
      <path d="${CAPE}" fill="${G}"/>
      <rect x="130" y="305" width="252" height="125" fill="url(#mg-shade)" clip-path="url(#mg-cape-clip)"/>
      ${shine ? `<path d="M 176 336 Q 212 315, 255 313" stroke="#FFFFFF" stroke-opacity="0.22" stroke-width="6" stroke-linecap="round" fill="none"/>` : ""}
    </g></g>`;
}

// Eyes inside the visor
const EYES = {
  happy: `<g class="mg-eyes" stroke="${G}" stroke-width="13" stroke-linecap="round" fill="none"><path d="M 195 228 A 20 21 0 0 1 235 228"/><path d="M 276 228 A 20 21 0 0 1 316 228"/></g>`,
  joy: `<g class="mg-eyes" stroke="${G}" stroke-width="14" stroke-linecap="round" fill="none"><path d="M 192 232 A 23 25 0 0 1 238 232"/><path d="M 273 232 A 23 25 0 0 1 319 232"/></g>`,
  // Round eyes with a light dot; `dx`/`dy` look that way (the class animates the glance)
  round: (dx, dy) => `<g class="mg-eyes"><g class="mg-look" fill="${G}"><circle cx="${215 + dx}" cy="${222 + dy}" r="16"/><circle cx="${296 + dx}" cy="${222 + dy}" r="16"/></g><g fill="#FFFFFF" opacity="0.7"><circle cx="${210 + dx}" cy="${216 + dy}" r="4.5"/><circle cx="${291 + dx}" cy="${216 + dy}" r="4.5"/></g></g>`,
};

const SIGNAL_L = `<g class="mg-sig mg-sig-l" stroke="${G}" stroke-width="13" stroke-linecap="round"><line x1="102" y1="178" x2="122" y2="194"/><line x1="85" y1="219" x2="112" y2="219"/><line x1="122" y1="244" x2="101" y2="260"/></g>`;
const SIGNAL_R = `<g class="mg-sig mg-sig-r" stroke="${G}" stroke-width="13" stroke-linecap="round"><line x1="409" y1="178" x2="389" y2="194"/><line x1="426" y1="219" x2="399" y2="219"/><line x1="389" y1="244" x2="410" y2="260"/></g>`;

// ── Arms ──
// Every arm is the same: it starts on the cape at a fixed shoulder point, in the cape's own colour
// there; its root is covered by the cape's own paint, faded out (so the join has no seam), is ARM_LEN long and ends in the one hand (a round mitten with a
// light dot, like the antenna ball). It is drawn in front of the body and never cuts into it; where
// it lies on the body, a thin dark rim along the forearm keeps the two apart.
const ARM = "#D51CD2";              // the cape's colour at the shoulders' height (mg-grad at y 356)
const ARM_END = "#B712D6";          // deeper toward the hand, as the cape deepens toward its edge
const ARM_W = 28;
const ARM_LEN = 96;
const HAND_R = 20;
const SHOULDER = { L: [168, 356], R: [343, 356] };
const RIM = "#3A0758";

/** The hand's centre for an arm on `side` at `deg` (0 = right, -90 = up, SVG degrees) */
function handAt(side, deg) {
  const [x, y] = SHOULDER[side];
  const a = (deg * Math.PI) / 180;
  return [f(x + Math.cos(a) * ARM_LEN), f(y + Math.sin(a) * ARM_LEN)];
}

/**
 * One arm. `cls` names its animation (rotation about the shoulder: set transform-origin to the
 * shoulder). `extra(hx, hy)` draws things that belong to the hand (wave marks, a sparkle) inside
 * the arm's group, so they move with the hand in every frame.
 */
function arm(cls, side, deg, extra = null) {
  const [sx, sy] = SHOULDER[side];
  const [hx, hy] = handAt(side, deg);
  const fx = f(sx + (hx - sx) * 0.45);
  const fy = f(sy + (hy - sy) * 0.45);
  const gid = `mg-arm-${cls}-${side}`;
  // Shine along the arm's upper side, like the cape's: offset across the arm, toward the top
  const len = Math.hypot(hx - sx, hy - sy);
  let [nx, ny] = [-(hy - sy) / len, (hx - sx) / len];
  if (ny > 0 || (ny === 0 && nx > 0)) [nx, ny] = [-nx, -ny];
  [nx, ny] = [nx * ARM_W * 0.22, ny * ARM_W * 0.22];
  return `
    <g clip-path="url(#mg-body-clip)"><g class="${cls}">
      <line x1="${fx}" y1="${fy}" x2="${hx}" y2="${hy}" stroke="${RIM}" stroke-opacity="0.55" stroke-width="${ARM_W + 7}" stroke-linecap="round"/>
      <circle cx="${hx}" cy="${hy}" r="${HAND_R + 3.5}" fill="${RIM}" fill-opacity="0.55"/>
    </g></g>
    <g class="${cls}">
      <defs><linearGradient id="${gid}" gradientUnits="userSpaceOnUse" x1="${sx}" y1="${sy}" x2="${hx}" y2="${hy}">
        <stop offset="0" stop-color="${ARM}"/><stop offset="1" stop-color="${ARM_END}"/></linearGradient></defs>
      <line x1="${sx}" y1="${sy}" x2="${hx}" y2="${hy}" stroke="url(#${gid})" stroke-width="${ARM_W}" stroke-linecap="round"/>
      <line x1="${f(sx + (hx - sx) * 0.28 + nx)}" y1="${f(sy + (hy - sy) * 0.28 + ny)}" x2="${f(sx + (hx - sx) * 0.7 + nx)}" y2="${f(sy + (hy - sy) * 0.7 + ny)}" stroke="#FFFFFF" stroke-opacity="0.22" stroke-width="5" stroke-linecap="round"/>
      <circle cx="${hx}" cy="${hy}" r="${HAND_R}" fill="${ARM_END}"/>
      <circle cx="${f(hx - 6)}" cy="${f(hy - 7)}" r="5" fill="#FFFFFF" opacity="0.5"/>${extra ? extra(hx, hy) : ""}
    </g>
    <defs>
      <radialGradient id="mg-root-fade-${side}" gradientUnits="userSpaceOnUse" cx="${sx}" cy="${sy}" r="${ARM_W + 4}">
        <stop offset="0.45" stop-color="#FFFFFF"/><stop offset="1" stop-color="#FFFFFF" stop-opacity="0"/></radialGradient>
      <mask id="mg-root-${side}" maskUnits="userSpaceOnUse" x="-100" y="-100" width="712" height="712">
        <circle cx="${sx}" cy="${sy}" r="${ARM_W + 4}" fill="url(#mg-root-fade-${side})"/></mask>
    </defs>
    ${capePaint(`url(#mg-root-${side})`, false)}`;
}
const origin = (side) => `${SHOULDER[side][0]}px ${SHOULDER[side][1]}px`;

// Arcs around a point, facing `deg` (wave marks)
const arcsAround = (x, y, deg, radii) => radii.map((r) => {
  const a1 = ((deg - 32) * Math.PI) / 180;
  const a2 = ((deg + 32) * Math.PI) / 180;
  return `<path d="M ${f(x + Math.cos(a1) * r)} ${f(y + Math.sin(a1) * r)} A ${r} ${r} 0 0 1 ${f(x + Math.cos(a2) * r)} ${f(y + Math.sin(a2) * r)}"/>`;
}).join("");

// ── Animation ──
// Shared loops: bob, blink, signal pulse (the antenna stays lit, no glow loop). Pose-specific loops are added per pose.
// transform-origin values are in the 512 × 512 user space (transform-box: view-box).
const BASE_CSS = `
    svg .mg-all { animation: mg-bob 3.2s ease-in-out infinite; }
    svg .mg-eyes { transform-origin: 255.5px 224px; animation: mg-blink 4.6s infinite; }
    svg .mg-sig-l { transform-origin: 130px 219px; animation: mg-sig 1.8s ease-in-out infinite; }
    svg .mg-sig-r { transform-origin: 381px 219px; animation: mg-sig 1.8s ease-in-out infinite 0.9s; }
    @keyframes mg-bob { 0%, 100% { transform: translateY(0); } 50% { transform: translateY(-7px); } }
    @keyframes mg-blink { 0%, 93%, 100% { transform: scaleY(1); } 96% { transform: scaleY(0.12); } }
    @keyframes mg-sig { 0%, 100% { opacity: 1; transform: scale(1); } 50% { opacity: 0.35; transform: scale(1.12); } }`;

const svg = (name, inner, { css = "", tilt = 0 } = {}) => `<svg xmlns="http://www.w3.org/2000/svg" width="512" height="512" viewBox="0 0 512 512" fill="none" role="img" aria-label="MetAgent mascot, ${name}">
  <style>${BASE_CSS}${css}
    @media (prefers-reduced-motion: reduce) { svg * { animation: none !important; } }
  </style>${defs()}
  <g${tilt ? ` transform="rotate(${tilt} 256 290)"` : ""}>
  <g class="mg-all">${inner}
  </g>
  </g>
</svg>
`;

// ── Poses ──
const WAVE_DEG = -62;
const POSES = {
  // The logo, breathing: bob, glowing antenna, blinking, signal lines pulsing outward
  idle: () => svg("idle", body() + EYES.happy + SIGNAL_L + SIGNAL_R),

  // Right arm up, waving; the wave marks are part of the hand, so they swing with it
  wave: () => svg("waving", body() + EYES.happy + SIGNAL_L + arm("mg-wave", "R", WAVE_DEG, (hx, hy) => `
      <g class="mg-marks" stroke="${ARM}" stroke-width="8" stroke-linecap="round" fill="none">${arcsAround(hx, hy, WAVE_DEG + 20, [36, 52])}</g>`), {
    css: `
    svg .mg-wave { transform-origin: ${origin("R")}; animation: mg-wave 2s ease-in-out infinite; }
    svg .mg-marks { animation: mg-marks 1s ease-in-out infinite alternate; }
    @keyframes mg-wave { 0%, 100% { transform: rotate(-12deg); } 50% { transform: rotate(14deg); } }
    @keyframes mg-marks { from { opacity: 0.35; } to { opacity: 1; } }`,
  }),

  // "Here it is": the right arm held out, a sparkle above the hand (moves with it), eyes glancing there
  point: () => svg("presenting", body() + EYES.round(10, -2) + SIGNAL_L + arm("mg-present", "R", -14, (hx, hy) => `
      <path class="mg-spark" d="M ${hx} ${hy - 66} l 6 18 l 18 6 l -18 6 l -6 18 l -6 -18 l -18 -6 l 18 -6 Z" fill="${G}"/>
      <circle class="mg-spark mg-spark2" cx="${hx + 28}" cy="${hy - 70}" r="5" fill="${G}"/>`), {
    css: `
    svg .mg-present { transform-origin: ${origin("R")}; animation: mg-offer 2.2s ease-in-out infinite; }
    svg .mg-spark { transform-box: fill-box; transform-origin: center; animation: mg-spark 2.2s ease-in-out infinite; }
    svg .mg-spark2 { animation-delay: -1.1s; }
    svg .mg-look { animation: mg-glance 2.8s ease-in-out infinite; }
    @keyframes mg-offer { 0%, 100% { transform: rotate(0); } 45% { transform: rotate(-7deg); } }
    @keyframes mg-spark { 0%, 100% { transform: scale(0.55) rotate(0); opacity: 0.5; } 45% { transform: scale(1.1) rotate(45deg); opacity: 1; } }
    @keyframes mg-glance { 0%, 100% { transform: translateX(0); } 40%, 70% { transform: translateX(4px); } }`,
  }),

  // Left hand to the chin, in front of the body (the body stays whole underneath), tapping;
  // eyes glance away, thought dots rise one by one
  think: () => svg("thinking", body() + EYES.round(14, -12) + arm("mg-chin", "L", -47) + `
    <g fill="${G}"><circle class="mg-dot mg-dot1" cx="354" cy="118" r="9"/><circle class="mg-dot mg-dot2" cx="388" cy="86" r="14"/><circle class="mg-dot mg-dot3" cx="432" cy="48" r="20"/></g>`, {
    css: `
    svg .mg-all { animation-duration: 4.4s; }
    svg .mg-dot { transform-box: fill-box; transform-origin: center; animation: mg-think 2.4s ease-in-out infinite both; }
    svg .mg-dot2 { animation-delay: 0.3s; } svg .mg-dot3 { animation-delay: 0.6s; }
    svg .mg-look { animation: mg-ponder 4.4s ease-in-out infinite; }
    svg .mg-chin { transform-origin: ${origin("L")}; animation: mg-tap 2.2s ease-in-out infinite; }
    @keyframes mg-think { 0%, 15% { transform: scale(0); opacity: 0; } 35%, 75% { transform: scale(1); opacity: 1; } 95%, 100% { transform: scale(0.4); opacity: 0; } }
    @keyframes mg-ponder { 0%, 100% { transform: translate(0, 0); } 30%, 45% { transform: translate(-18px, 0); } 65%, 85% { transform: translate(0, 0); } }
    @keyframes mg-tap { 0%, 100% { transform: rotate(0); } 50% { transform: rotate(-7deg); } }`,
  }),

  // Leaning into the flight (to the right): flickering thruster, arms swept back, speed lines streaming
  fly: () => svg("flying", `
    <g class="mg-flame"><path d="M 216 444 Q 255.5 540, 295 444 Z" fill="${G}" opacity="0.92"/><path d="M 235 444 Q 255.5 502, 276 444 Z" fill="#FFD27A"/></g>` +
    body() + EYES.happy + arm("mg-wing-l", "L", 152) + arm("mg-wing-r", "R", 28) + `
    <g class="mg-speed" stroke="${G}" stroke-width="9" stroke-linecap="round"><line class="mg-s1" x1="40" y1="176" x2="98" y2="176"/><line class="mg-s2" x1="18" y1="238" x2="92" y2="238"/><line class="mg-s3" x1="44" y1="300" x2="104" y2="300"/></g>`, {
    tilt: 10,
    css: `
    svg .mg-all { animation: mg-hover 1.6s ease-in-out infinite; }
    svg .mg-flame { transform-origin: 255.5px 444px; animation: mg-flame 0.24s ease-in-out infinite alternate; }
    svg .mg-wing-l { transform-origin: ${origin("L")}; animation: mg-flap 1.6s ease-in-out infinite; }
    svg .mg-wing-r { transform-origin: ${origin("R")}; animation: mg-flap-r 1.6s ease-in-out infinite; }
    svg .mg-speed line { animation: mg-stream 0.9s linear infinite; }
    svg .mg-speed .mg-s2 { animation-delay: -0.3s; } svg .mg-speed .mg-s3 { animation-delay: -0.6s; }
    @keyframes mg-hover { 0%, 100% { transform: translateY(0); } 50% { transform: translateY(-12px); } }
    @keyframes mg-flame { from { transform: scaleY(0.82); opacity: 0.85; } to { transform: scaleY(1.08); opacity: 1; } }
    @keyframes mg-flap { 0%, 100% { transform: rotate(0); } 50% { transform: rotate(10deg); } }
    @keyframes mg-flap-r { 0%, 100% { transform: rotate(0); } 50% { transform: rotate(-10deg); } }
    @keyframes mg-stream { from { transform: translateX(18px); opacity: 0; } 30% { opacity: 1; } to { transform: translateX(-34px); opacity: 0; } }`,
  }),

  // Both arms pumping, joyful eyes, the body bouncing, confetti falling and turning
  celebrate: () => svg("celebrating", body() + EYES.joy + arm("mg-pump-l", "L", -124) + arm("mg-pump-r", "R", -56) + `
    <g fill="${G}">
      <rect class="mg-c mg-c1" x="66" y="112" width="16" height="9" rx="3"/>
      <rect class="mg-c mg-c2" x="438" y="124" width="16" height="9" rx="3"/>
      <rect class="mg-c mg-c3" x="170" y="44" width="14" height="8" rx="3"/>
      <rect class="mg-c mg-c4" x="330" y="36" width="14" height="8" rx="3"/>
      <circle class="mg-c mg-c5" cx="118" cy="78" r="7"/><circle class="mg-c mg-c6" cx="400" cy="76" r="7"/>
      <circle class="mg-c mg-c7" cx="58" cy="188" r="5"/><circle class="mg-c mg-c8" cx="458" cy="192" r="5"/>
    </g>`, {
    css: `
    svg .mg-all { transform-origin: 255.5px 427px; animation: mg-bounce 1.6s ease-in-out infinite; }
    svg .mg-pump-l { transform-origin: ${origin("L")}; animation: mg-pump 1.6s ease-in-out infinite; }
    svg .mg-pump-r { transform-origin: ${origin("R")}; animation: mg-pump-r 1.6s ease-in-out infinite; }
    svg .mg-c { transform-box: fill-box; transform-origin: center; animation: mg-fall 3.4s linear infinite; }
    svg .mg-c2 { animation-delay: -0.4s; } svg .mg-c3 { animation-delay: -0.9s; } svg .mg-c4 { animation-delay: -1.3s; }
    svg .mg-c5 { animation-delay: -1.7s; } svg .mg-c6 { animation-delay: -2.1s; } svg .mg-c7 { animation-delay: -0.6s; } svg .mg-c8 { animation-delay: -1.5s; }
    @keyframes mg-bounce { 0%, 100% { transform: translateY(0) scale(1, 1); } 40% { transform: translateY(-7px) scale(0.99, 1.01); } 80% { transform: translateY(0) scale(1.015, 0.985); } }
    @keyframes mg-pump { 0%, 100% { transform: rotate(0); } 40% { transform: rotate(-7deg); } }
    @keyframes mg-pump-r { 0%, 100% { transform: rotate(0); } 40% { transform: rotate(7deg); } }
    @keyframes mg-fall { from { transform: translateY(-10px) rotate(0); opacity: 0; } 15% { opacity: 1; } 85% { opacity: 1; } to { transform: translateY(70px) rotate(300deg); opacity: 0; } }`,
  }),
};

for (const [name, build] of Object.entries(POSES)) {
  fs.writeFileSync(path.join(OUT, `metagent-mascot-${name}.svg`), build());
}
console.log(`Wrote ${Object.keys(POSES).length} poses to ${path.relative(process.cwd(), OUT) || "."}`);

// ── The popup's copy (src/popup/mascot-poses.js) ──
// The popup inlines its poses in one HTML document, where ids, classes, keyframes and <style> rules
// are shared, so every name gets the pose's own prefix, the reduced-motion rule is scoped to the
// mascot, and the frame is cropped to the figure.
const POPUP_POSES = ["idle", "wave", "think"];
const POPUP_VIEWBOX = "60 40 392 410";
const forPopup = (name) => POSES[name]()
  .replace(/\bmg-/g, `metagent-mascot-${name}-`)
  .replace("svg * { animation: none !important; }", ".metagent-mascot * { animation: none !important; }")
  .replace(' width="512" height="512" viewBox="0 0 512 512"', ` viewBox="${POPUP_VIEWBOX}" class="metagent-mascot" data-pose="${name}"`)
  .trim();
const popupFile = path.join(OUT, "../../../src/popup/mascot-poses.js");
fs.writeFileSync(popupFile, `/* Generated by assets/design/mascot/poses.mjs from the committed poses: do not edit by hand. */

/** The popup's mascot poses as SVG markup: fixed strings written here, never page or user data. */
export const MASCOT_POSES = {
${POPUP_POSES.map((n) => `  ${n}: ${JSON.stringify(forPopup(n))},`).join("\n")}
};
`);
console.log(`Wrote ${POPUP_POSES.join(", ")} to src/popup/mascot-poses.js`);
