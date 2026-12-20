import { execFileSync } from "node:child_process";
import crypto from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import zlib from "node:zlib";
import { ROOT, buildExtension } from "./build.js";

const INPUTS = ["src", "styles", "assets/icons", "assets/fonts", "scripts", "package.json", "package-lock.json", "README.md", "RELEASE_NOTES.md", "PRIVACY.md", "LICENSE"];

const CRC32_TABLE = Array.from({ length: 256 }, (_, i) => {
  let c = i;
  for (let k = 0; k < 8; k++) c = (c & 1) ? (0xedb88320 ^ (c >>> 1)) : (c >>> 1);
  return c >>> 0;
});

function crc32(buf) {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) c = CRC32_TABLE[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

export function dosDateTime(unixSec) {
  const d = new Date(Math.max(315532800, Math.floor(unixSec)) * 1000);
  const year = Math.min(2107, Math.max(1980, d.getUTCFullYear()));
  return {
    time: (d.getUTCHours() << 11) | (d.getUTCMinutes() << 5) | (d.getUTCSeconds() >> 1),
    date: ((year - 1980) << 9) | ((d.getUTCMonth() + 1) << 5) | d.getUTCDate(),
  };
}

function listFilesSorted(rootDir, prefix = "") {
  const entries = fs.readdirSync(path.join(rootDir, prefix), { withFileTypes: true })
    .sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0));
  return entries.flatMap((entry) => {
    if (entry.name === ".DS_Store" || entry.name === "Thumbs.db") return [];
    const rel = prefix ? `${prefix}/${entry.name}` : entry.name;
    return entry.isDirectory() ? listFilesSorted(rootDir, rel) : entry.isFile() ? [rel] : [];
  });
}

function writeFields(buf, specs) {
  for (const [size, val, offset] of specs) {
    if (size === 2) buf.writeUInt16LE(val, offset);
    else buf.writeUInt32LE(val >>> 0, offset);
  }
}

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
    writeFields(local, [
      [4, 0x04034b50, 0], [2, 20, 4], [2, 0x0800, 6], [2, method, 8], [2, time, 10],
      [2, date, 12], [4, sum, 14], [4, body.length, 18], [4, raw.length, 22], [2, nameBuf.length, 26],
    ]);
    nameBuf.copy(local, 30);

    const central = Buffer.alloc(46 + nameBuf.length);
    writeFields(central, [
      [4, 0x02014b50, 0], [2, (3 << 8) | 20, 4], [2, 20, 6], [2, 0x0800, 8], [2, method, 10],
      [2, time, 12], [2, date, 14], [4, sum, 16], [4, body.length, 20], [4, raw.length, 24],
      [2, nameBuf.length, 28], [4, 0o100644 << 16, 38], [4, offset, 42],
    ]);
    nameBuf.copy(central, 46);

    localParts.push(local, body);
    centralParts.push(central);
    offset += local.length + body.length;
  }

  const centralSize = centralParts.reduce((n, b) => n + b.length, 0);
  const eocd = Buffer.alloc(22);
  writeFields(eocd, [
    [4, 0x06054b50, 0], [2, files.length, 8], [2, files.length, 10], [4, centralSize, 12], [4, offset, 16],
  ]);

  return { buffer: Buffer.concat([...localParts, ...centralParts, eocd]), files };
}

export function sha256Hex(buf) {
  return crypto.createHash("sha256").update(buf).digest("hex");
}

function copySourceTree(src, dest) {
  if (fs.statSync(src).isDirectory()) {
    fs.mkdirSync(dest, { recursive: true });
    for (const entry of fs.readdirSync(src)) {
      if (entry !== ".DS_Store" && entry !== "Thumbs.db") copySourceTree(path.join(src, entry), path.join(dest, entry));
    }
    return;
  }
  fs.mkdirSync(path.dirname(dest), { recursive: true });
  fs.copyFileSync(src, dest);
}

async function writeTargetZip(target, version, mtimeSec) {
  const suffix = target === "universal" ? "" : `-${target}`;
  const outName = `MetAgent-v${version}${suffix}.zip`;
  const outPath = path.join(ROOT, outName);
  const shaPath = `${outPath}.sha256`;
  const stageDir = fs.mkdtempSync(path.join(os.tmpdir(), "metagent-pkg-"));
  try {
    if (target === "firefox-source") {
      for (const rel of INPUTS) {
        const src = path.join(ROOT, rel);
        if (fs.existsSync(src)) copySourceTree(src, path.join(stageDir, rel));
      }
    } else {
      await buildExtension({ outDir: stageDir, silent: true, target });
    }
    const { buffer, files } = createDeterministicZip(stageDir, { mtimeSec });
    const digest = sha256Hex(buffer);
    fs.writeFileSync(outPath, buffer);
    fs.writeFileSync(shaPath, `${digest}  ${outName}\n`, "utf8");
    console.log(`${outName}: ${files.length} files, ${Math.round(buffer.length / 1024)} KB`);
    console.log(`sha256: ${digest} (${path.basename(shaPath)})`);
  } finally {
    fs.rmSync(stageDir, { recursive: true, force: true });
  }
}

async function runCli() {
  const args = process.argv.slice(2);
  const targetArg = args.find((a) => a.startsWith("--target="))?.slice("--target=".length) || "universal";
  const allowDirty = args.includes("--allow-dirty");
  const targets = targetArg === "stores" ? ["chrome", "firefox", "firefox-source"] : [targetArg];
  for (const t of targets) {
    if (!["universal", "chrome", "firefox", "firefox-source"].includes(t)) {
      console.error(`Unknown target: ${t}`);
      process.exit(1);
    }
  }

  const git = (...a) => execFileSync("git", a, { cwd: ROOT, encoding: "utf8" });
  const manifest = JSON.parse(fs.readFileSync(path.join(ROOT, "src/manifest.json"), "utf8"));
  if (!allowDirty) {
    const dirty = git("status", "--porcelain", "--", ...INPUTS).trim();
    if (dirty) {
      console.error(`Commit these first (the release zip is built from clean source):\n${dirty}`);
      process.exit(1);
    }
  }
  const envEpoch = Number(process.env.SOURCE_DATE_EPOCH);
  const headEpoch = Number(git("log", "-1", "--format=%ct").trim());
  const mtimeSec = Number.isFinite(envEpoch) && envEpoch > 0 ? envEpoch : Number.isFinite(headEpoch) && headEpoch > 0 ? headEpoch : 1704067200;
  const version = manifest.version_name || manifest.version;
  for (const t of targets) await writeTargetZip(t, version, mtimeSec);
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  runCli().catch((err) => { console.error(err); process.exit(1); });
}
