/* ──────────────────────────────────────────────────────────────
   MetAgent — Deterministic release packager
   Builds MetAgent-v<manifest version>.zip and .zip.sha256 in the
   repo root from a clean esbuild output of the committed source +
   static assets, so end users can unzip and Load Unpacked with
   zero Node/build steps and verify the archive bit-for-bit.
   assets/design/, tests/ and node_modules/ are never included.
   Run with `npm run package`.
   ────────────────────────────────────────────────────────────── */

import { execFileSync } from "node:child_process";
import crypto from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import zlib from "node:zlib";
import { ROOT, buildExtension } from "./build.js";

// Tracked inputs that affect the packaged extension
const INPUTS = ["src", "styles", "assets/icons", "assets/fonts", "scripts", "package.json", "package-lock.json", "README.md", "RELEASE_NOTES.md", "LICENSE"];

const CRC32_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let i = 0; i < 256; i++) {
    let c = i;
    for (let k = 0; k < 8; k++) c = (c & 1) ? (0xedb88320 ^ (c >>> 1)) : (c >>> 1);
    table[i] = c >>> 0;
  }
  return table;
})();

function crc32(buf) {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) c = CRC32_TABLE[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

// DOS date/time fields in UTC (ZIP epoch starts 1980-01-01)
export function dosDateTime(unixSec) {
  const d = new Date(Math.max(315532800, Math.floor(unixSec)) * 1000);
  const year = Math.min(2107, Math.max(1980, d.getUTCFullYear()));
  const time = (d.getUTCHours() << 11) | (d.getUTCMinutes() << 5) | (d.getUTCSeconds() >> 1);
  const date = ((year - 1980) << 9) | ((d.getUTCMonth() + 1) << 5) | d.getUTCDate();
  return { time, date };
}

function listFilesSorted(rootDir, prefix = "") {
  const out = [];
  const entries = fs.readdirSync(path.join(rootDir, prefix), { withFileTypes: true })
    .sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0));
  for (const entry of entries) {
    if (entry.name === ".DS_Store" || entry.name === "Thumbs.db") continue;
    const rel = prefix ? `${prefix}/${entry.name}` : entry.name;
    if (entry.isDirectory()) out.push(...listFilesSorted(rootDir, rel));
    else if (entry.isFile()) out.push(rel);
  }
  return out;
}

// Pure-Node deterministic ZIP writer: sorted POSIX paths, fixed UTC mtime, fixed 0644 mode,
// zero extra fields/OS metadata. Produces identical bytes on macOS, Linux, and Windows.
export function createDeterministicZip(dir, { mtimeSec = 1704067200 } = {}) {
  const files = listFilesSorted(dir);
  const { time, date } = dosDateTime(mtimeSec);
  const localParts = [];
  const centralParts = [];
  let offset = 0;

  for (const rel of files) {
    const raw = fs.readFileSync(path.join(dir, rel));
    const deflated = zlib.deflateRawSync(raw, { level: 9 });
    const useDeflate = deflated.length < raw.length;
    const body = useDeflate ? deflated : raw;
    const method = useDeflate ? 8 : 0;
    const sum = crc32(raw);
    const nameBuf = Buffer.from(rel, "utf8");

    const local = Buffer.alloc(30 + nameBuf.length);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt16LE(20, 4);
    local.writeUInt16LE(0x0800, 6);
    local.writeUInt16LE(method, 8);
    local.writeUInt16LE(time, 10);
    local.writeUInt16LE(date, 12);
    local.writeUInt32LE(sum, 14);
    local.writeUInt32LE(body.length, 18);
    local.writeUInt32LE(raw.length, 22);
    local.writeUInt16LE(nameBuf.length, 26);
    local.writeUInt16LE(0, 28);
    nameBuf.copy(local, 30);

    const central = Buffer.alloc(46 + nameBuf.length);
    central.writeUInt32LE(0x02014b50, 0);
    central.writeUInt16LE((3 << 8) | 20, 4); // Unix + ZIP 2.0
    central.writeUInt16LE(20, 6);
    central.writeUInt16LE(0x0800, 8);
    central.writeUInt16LE(method, 10);
    central.writeUInt16LE(time, 12);
    central.writeUInt16LE(date, 14);
    central.writeUInt32LE(sum, 16);
    central.writeUInt32LE(body.length, 20);
    central.writeUInt32LE(raw.length, 24);
    central.writeUInt16LE(nameBuf.length, 28);
    central.writeUInt16LE(0, 30);
    central.writeUInt16LE(0, 32);
    central.writeUInt16LE(0, 34);
    central.writeUInt16LE(0, 36);
    central.writeUInt32LE((0o100644 << 16) >>> 0, 38);
    central.writeUInt32LE(offset, 42);
    nameBuf.copy(central, 46);

    localParts.push(local, body);
    centralParts.push(central);
    offset += local.length + body.length;
  }

  const centralSize = centralParts.reduce((n, b) => n + b.length, 0);
  const eocd = Buffer.alloc(22);
  eocd.writeUInt32LE(0x06054b50, 0);
  eocd.writeUInt16LE(0, 4);
  eocd.writeUInt16LE(0, 6);
  eocd.writeUInt16LE(files.length, 8);
  eocd.writeUInt16LE(files.length, 10);
  eocd.writeUInt32LE(centralSize, 12);
  eocd.writeUInt32LE(offset, 16);
  eocd.writeUInt16LE(0, 20);

  return { buffer: Buffer.concat([...localParts, ...centralParts, eocd]), files };
}

export function sha256Hex(buf) {
  return crypto.createHash("sha256").update(buf).digest("hex");
}

async function runCli() {
  const git = (...args) => execFileSync("git", args, { cwd: ROOT, encoding: "utf8" });
  const manifest = JSON.parse(fs.readFileSync(path.join(ROOT, "src/manifest.json"), "utf8"));

  const dirty = git("status", "--porcelain", "--", ...INPUTS).trim();
  if (dirty) {
    console.error(`Commit these first (the release zip is built from clean source):\n${dirty}`);
    process.exit(1);
  }

  const envEpoch = Number(process.env.SOURCE_DATE_EPOCH);
  const headEpoch = Number(git("log", "-1", "--format=%ct").trim());
  const mtimeSec = Number.isFinite(envEpoch) && envEpoch > 0 ? envEpoch
    : Number.isFinite(headEpoch) && headEpoch > 0 ? headEpoch
    : 1704067200;

  const outName = `MetAgent-v${manifest.version_name || manifest.version}.zip`;
  const outPath = path.join(ROOT, outName);
  const shaPath = `${outPath}.sha256`;
  const stageDir = fs.mkdtempSync(path.join(os.tmpdir(), "metagent-pkg-"));

  try {
    await buildExtension({ outDir: stageDir, silent: true });
    const { buffer, files } = createDeterministicZip(stageDir, { mtimeSec });
    const digest = sha256Hex(buffer);
    fs.writeFileSync(outPath, buffer);
    fs.writeFileSync(shaPath, `${digest}  ${outName}\n`, "utf8");
    const sizeKb = Math.round(buffer.length / 1024);
    console.log(`${outName}: ${files.length} files, ${sizeKb} KB`);
    console.log(`sha256: ${digest} (${path.basename(shaPath)})`);
  } finally {
    fs.rmSync(stageDir, { recursive: true, force: true });
  }
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  runCli().catch((err) => {
    console.error(err);
    process.exit(1);
  });
}
