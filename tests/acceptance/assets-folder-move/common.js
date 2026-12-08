import os from "node:os";
import path from "node:path";
import fs from "node:fs";
import crypto from "node:crypto";
import { fileURLToPath } from "node:url";
export const HERE = path.dirname(fileURLToPath(import.meta.url));
export const REPO = process.env.METAGENT_REPO || path.join(os.homedir(), "MetAgent-hackathon", "MetAgent");
export const DIST = process.env.METAGENT_EXTENSION_PATH ? path.resolve(process.env.METAGENT_EXTENSION_PATH) : path.join(REPO, "dist");
export const BASE_ICONS = path.join(HERE, "baseline", "dist-icons");
export const PRESETS = ["default", "amethyst", "blaze", "candy", "jungle", "crimson", "midnight"];
export const sha = (p) => crypto.createHash("sha256").update(fs.readFileSync(p)).digest("hex");
export function listFiles(dir, prefix = "") {
  if (!fs.existsSync(dir)) return [];
  const out = [];
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    if (e.name === ".DS_Store") continue;
    const rel = prefix ? `${prefix}/${e.name}` : e.name;
    if (e.isDirectory()) out.push(...listFiles(path.join(dir, e.name), rel));
    else out.push(rel);
  }
  return out.sort();
}
