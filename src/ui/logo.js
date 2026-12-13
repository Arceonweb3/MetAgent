/* ──────────────────────────────────────────────────────────────
   MetAgent — the mascot logo in window headers
   assets/icons/logos/default.png is web-accessible, so the page can
   show it (an extension URL isn't blocked by the page's CSP).
   ────────────────────────────────────────────────────────────── */

import { extApi } from "../shared/protocol.js";

export const logoUrl = () => extApi.runtime.getURL("assets/icons/logos/default.png");
