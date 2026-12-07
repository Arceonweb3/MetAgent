/* ──────────────────────────────────────────────────────────────
   MetAgent — The mascot as inline SVG (popup Stats tab)
   Drawn from the brand file metagent-mascot.svg (512 × 512). Its
   gradient follows the theme preset (--metagent-secondary →
   --metagent-tertiary) and falls back to the brand colours on
   Default. Parts carry classes so CSS can animate them
   (styles/popup.css; still with prefers-reduced-motion).
   ────────────────────────────────────────────────────────────── */

// A fixed string written here, never page or user data
const MASCOT_SVG = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="60 50 392 400" fill="none" class="metagent-mascot" role="img" aria-label="MetAgent mascot">
  <defs>
    <linearGradient id="metagent-mascot-grad" gradientUnits="userSpaceOnUse" x1="0" y1="60" x2="0" y2="435">
      <stop offset="0" style="stop-color: var(--metagent-secondary, #FC880B)"/>
      <stop offset="0.37" style="stop-color: var(--metagent-secondary-light, #F9672E)"/>
      <stop offset="0.85" style="stop-color: var(--metagent-tertiary, #D315E3)"/>
      <stop offset="1" style="stop-color: var(--metagent-tertiary, #C30FEF)"/>
    </linearGradient>
    <mask id="metagent-mascot-mask" maskUnits="userSpaceOnUse" x="0" y="0" width="512" height="512">
      <rect width="512" height="512" fill="#FFFFFF"/>
      <path d="M 187 434 L 187 400 A 68.5 75 0 0 1 324 400 L 324 434 Z" fill="#000000"/>
      <rect x="172" y="164" width="167" height="110" rx="52" fill="#000000"/>
    </mask>
  </defs>
  <g mask="url(#metagent-mascot-mask)">
    <g class="metagent-mascot-antenna">
      <rect x="249" y="98" width="13" height="38" rx="6.5" fill="url(#metagent-mascot-grad)"/>
      <circle class="metagent-mascot-bulb" cx="255.5" cy="88" r="22.5" fill="url(#metagent-mascot-grad)"/>
    </g>
    <rect x="136" y="182" width="46" height="76" rx="24" fill="url(#metagent-mascot-grad)"/>
    <rect x="329" y="182" width="46" height="76" rx="24" fill="url(#metagent-mascot-grad)"/>
    <path d="M 215 126 L 296 126 C 313 126.5, 348 149, 348 181 L 348 262 C 348 282, 315 299.5, 289 299.5 L 222 299.5 C 196 299.5, 163 282, 163 262 L 163 181 C 163 149, 198 126.5, 215 126 Z" fill="url(#metagent-mascot-grad)"/>
    <path d="M 206 307.5 C 214 310.5, 234 313.2, 255.5 313.6 C 277 313.2, 297 310.5, 305 307.5 Q 315 306.5, 320 312 C 346 314, 375 347, 379 376 C 377 398, 339 426, 325 429 L 186 429 C 172 426, 134 398, 132 376 C 136 347, 165 314, 191 312 Q 196 306.5, 206 307.5 Z" fill="url(#metagent-mascot-grad)"/>
  </g>
  <g stroke="url(#metagent-mascot-grad)" stroke-width="13" stroke-linecap="round" fill="none">
    <path d="M 195 228 A 20 21 0 0 1 235 228"/>
    <path d="M 276 228 A 20 21 0 0 1 316 228"/>
  </g>
  <g stroke="url(#metagent-mascot-grad)" stroke-width="17" stroke-linecap="round">
    <line x1="256" y1="342" x2="212" y2="387"/>
    <line x1="282" y1="350" x2="220" y2="413"/>
    <line x1="294" y1="366" x2="239" y2="421"/>
  </g>
  <g class="metagent-mascot-signals" stroke="url(#metagent-mascot-grad)" stroke-width="13" stroke-linecap="round">
    <line x1="102" y1="178" x2="122" y2="194"/>
    <line x1="85" y1="219" x2="112" y2="219"/>
    <line x1="122" y1="244" x2="101" y2="260"/>
    <line x1="409" y1="178" x2="389" y2="194"/>
    <line x1="426" y1="219" x2="399" y2="219"/>
    <line x1="389" y1="244" x2="410" y2="260"/>
  </g>
</svg>`;

/** @returns {Element} a fresh mascot element */
export function mascot() {
  const doc = new DOMParser().parseFromString(MASCOT_SVG, "image/svg+xml");
  return document.importNode(doc.documentElement, true);
}
