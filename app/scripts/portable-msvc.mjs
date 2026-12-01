// Installs a portable MSVC toolchain (C++ compiler, linker, Windows SDK) WITHOUT admin
// rights, into %LOCALAPPDATA%\Dayfold\msvc. Everything is downloaded from Microsoft's
// Visual Studio servers and checked against the manifest's SHA-256 hashes.
//
//   npm run setup:msvc
//
// By running this you accept the Visual Studio Build Tools license:
//   https://visualstudio.microsoft.com/license-terms/vs2022-ga-diagnosticbuildtools/
//
// Approach based on the well-known "portable-msvc" method (msiexec /a for the SDK).
import { createHash } from "node:crypto";
import { execFileSync } from "node:child_process";
import {
  cpSync,
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import os from "node:os";
import path from "node:path";

const OUT = path.join(process.env.LOCALAPPDATA ?? os.homedir(), "Dayfold", "msvc");
const TMP = path.join(os.tmpdir(), "dayfold-msvc");
const CHANNEL = "https://aka.ms/vs/17/release/channel";
const HOST = "x64";
const TARGET = "x64";

const log = (...a) => console.log(new Date().toISOString().slice(11, 19), ...a);

async function getJson(url) {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`GET ${url} -> ${res.status}`);
  return res.json();
}

async function download(payload, dir) {
  const name = payload.fileName.split("\\").pop();
  const file = path.join(dir, name);
  if (existsSync(file) && sha256(readFileSync(file)) === payload.sha256.toLowerCase()) return file;
  const res = await fetch(payload.url);
  if (!res.ok) throw new Error(`GET ${payload.url} -> ${res.status}`);
  const buf = Buffer.from(await res.arrayBuffer());
  if (payload.sha256 && sha256(buf) !== payload.sha256.toLowerCase())
    throw new Error(`Hash mismatch for ${name}`);
  writeFileSync(file, buf);
  return file;
}

const sha256 = (buf) => createHash("sha256").update(buf).digest("hex");

const cmpVersion = (a, b) => {
  const pa = a.split(".").map(Number);
  const pb = b.split(".").map(Number);
  for (let i = 0; i < Math.max(pa.length, pb.length); i++)
    if ((pa[i] ?? 0) !== (pb[i] ?? 0)) return (pa[i] ?? 0) - (pb[i] ?? 0);
  return 0;
};

if (process.platform !== "win32") throw new Error("Portable MSVC is for Windows only.");
mkdirSync(OUT, { recursive: true });
rmSync(TMP, { recursive: true, force: true });
mkdirSync(TMP, { recursive: true });

log("License: https://visualstudio.microsoft.com/license-terms/vs2022-ga-diagnosticbuildtools/");
log("Reading the Visual Studio channel manifest…");
const channel = await getJson(CHANNEL);
const vsItem = channel.channelItems.find(
  (i) => i.id === "Microsoft.VisualStudio.Manifests.VisualStudio",
);
const manifest = await getJson(vsItem.payloads[0].url);

/** id (lower-case) -> package variants */
const packages = new Map();
for (const p of manifest.packages) {
  const id = p.id.toLowerCase();
  if (!packages.has(id)) packages.set(id, []);
  packages.get(id).push(p);
}
const pick = (id) => {
  const list = packages.get(id.toLowerCase()) ?? [];
  return (
    list.find((p) => !p.language || p.language === "en-US" || p.language === "neutral") ?? list[0]
  );
};

// ---- MSVC -----------------------------------------------------------------------
const msvcVersions = [...packages.keys()]
  .map(
    (id) => id.match(/^microsoft\.vc\.(\d+\.\d+\.\d+\.\d+)\.tools\.hostx64\.targetx64\.base$/)?.[1],
  )
  .filter(Boolean)
  .sort(cmpVersion);
const msvcVer = msvcVersions.at(-1);
if (!msvcVer) throw new Error("Could not find MSVC in the manifest.");

const sdkVersions = [...packages.keys()]
  .map((id) => id.match(/^microsoft\.visualstudio\.component\.windows1[01]sdk\.(\d+)$/)?.[1])
  .filter(Boolean)
  .map(Number)
  .sort((a, b) => a - b);
const sdkBuild = sdkVersions.at(-1);
if (!sdkBuild) throw new Error("Could not find the Windows SDK in the manifest.");
log(`MSVC ${msvcVer}, Windows SDK 10.0.${sdkBuild}`);

const msvcPackages = [
  `microsoft.vc.${msvcVer}.tools.host${HOST}.target${TARGET}.base`,
  `microsoft.vc.${msvcVer}.tools.host${HOST}.target${TARGET}.res.base`,
  `microsoft.vc.${msvcVer}.crt.headers.base`,
  `microsoft.vc.${msvcVer}.crt.${TARGET}.desktop.base`,
  `microsoft.vc.${msvcVer}.crt.${TARGET}.store.base`,
  `microsoft.vc.${msvcVer}.crt.source.base`,
];

for (const id of msvcPackages) {
  const pkg = pick(id);
  if (!pkg) {
    log(`(skipping missing ${id})`);
    continue;
  }
  for (const payload of pkg.payloads ?? []) {
    log(`Downloading ${payload.fileName.split("\\").pop()}…`);
    const file = await download(payload, TMP);
    const dir = path.join(TMP, "x", path.basename(file));
    mkdirSync(dir, { recursive: true });
    // Windows' built-in tar (bsdtar) extracts zip/vsix archives.
    execFileSync("tar", ["-xf", file, "-C", dir], { stdio: "ignore" });
    if (existsSync(path.join(dir, "Contents")))
      cpSync(path.join(dir, "Contents"), OUT, { recursive: true, force: true });
    rmSync(dir, { recursive: true, force: true });
  }
}

// ---- Windows SDK ------------------------------------------------------------------
const sdkComponent = [...packages.keys()].find((id) =>
  id.match(new RegExp(`^microsoft\\.visualstudio\\.component\\.windows1[01]sdk\\.${sdkBuild}$`)),
);
const sdkPkgId = Object.keys(pick(sdkComponent).dependencies ?? {})[0];
const sdkPkg = pick(sdkPkgId);
const sdkMsis = [
  "Windows SDK for Windows Store Apps Tools-x86_en-us.msi",
  "Windows SDK for Windows Store Apps Headers-x86_en-us.msi",
  "Windows SDK for Windows Store Apps Headers OnecoreUap-x86_en-us.msi",
  "Windows SDK for Windows Store Apps Libs-x86_en-us.msi",
  "Universal CRT Headers Libraries and Sources-x86_en-us.msi",
  "Windows SDK Desktop Headers x86-x86_en-us.msi",
  `Windows SDK Desktop Headers ${TARGET}-x86_en-us.msi`,
  `Windows SDK Desktop Libs ${TARGET}-x86_en-us.msi`,
];
const sdkDir = path.join(TMP, "sdk");
mkdirSync(sdkDir, { recursive: true });
const byName = new Map((sdkPkg.payloads ?? []).map((p) => [p.fileName.toLowerCase(), p]));
const msiFiles = [];
const cabs = new Set();
for (const name of sdkMsis) {
  const payload = byName.get(`installers\\${name}`.toLowerCase());
  if (!payload) {
    log(`(skipping missing ${name})`);
    continue;
  }
  log(`Downloading ${name}…`);
  const file = await download(payload, sdkDir);
  msiFiles.push(file);
  // The MSI lists its cabinet files by name: 32 hex characters + ".cab".
  const bytes = readFileSync(file).toString("latin1");
  for (const m of bytes.matchAll(/([0-9a-f]{32}\.cab)/gi)) cabs.add(m[1].toLowerCase());
}
for (const cab of cabs) {
  const payload = byName.get(`installers\\${cab}`);
  if (payload) await download(payload, sdkDir);
}
log(`Unpacking ${msiFiles.length} SDK packages (msiexec /a, no admin needed)…`);
for (const msi of msiFiles) {
  execFileSync("msiexec.exe", ["/a", msi, "/quiet", "/qn", `TARGETDIR=${OUT}`], {
    stdio: "ignore",
  });
}
for (const f of readdirSync(OUT))
  if (f.toLowerCase().endsWith(".msi")) rmSync(path.join(OUT, f), { force: true });

// ---- environment ------------------------------------------------------------------
const vcDir = path.join(OUT, "VC", "Tools", "MSVC");
const msvcDir = path.join(vcDir, readdirSync(vcDir).sort(cmpVersion).at(-1));
const kits = path.join(OUT, "Windows Kits", "10");
const sdkVer = readdirSync(path.join(kits, "Include"))
  .filter((v) => v.startsWith("10."))
  .sort(cmpVersion)
  .at(-1);

const env = {
  VCINSTALLDIR: path.join(OUT, "VC") + "\\",
  VCToolsInstallDir: msvcDir + "\\",
  WindowsSdkDir: kits + "\\",
  WindowsSDKVersion: sdkVer + "\\",
  VSCMD_ARG_HOST_ARCH: HOST,
  VSCMD_ARG_TGT_ARCH: TARGET,
  INCLUDE: [
    path.join(msvcDir, "include"),
    ...["ucrt", "shared", "um", "winrt", "cppwinrt"].map((d) =>
      path.join(kits, "Include", sdkVer, d),
    ),
  ].join(";"),
  LIB: [
    path.join(msvcDir, "lib", TARGET),
    path.join(kits, "Lib", sdkVer, "ucrt", TARGET),
    path.join(kits, "Lib", sdkVer, "um", TARGET),
  ].join(";"),
  PATH_PREPEND: [
    path.join(msvcDir, "bin", `Host${HOST}`, TARGET),
    path.join(kits, "bin", sdkVer, TARGET),
    path.join(kits, "bin", sdkVer, TARGET, "ucrt"),
  ].join(";"),
};
writeFileSync(path.join(OUT, "env.json"), JSON.stringify(env, null, 2));
writeFileSync(
  path.join(OUT, "setup_x64.cmd"),
  [
    "@echo off",
    ...Object.entries(env)
      .filter(([k]) => k !== "PATH_PREPEND")
      .map(([k, v]) => `set "${k}=${v}"`),
    `set "PATH=${env.PATH_PREPEND};%PATH%"`,
  ].join("\r\n"),
);

const ok =
  ["cl.exe", "link.exe"].every((t) =>
    existsSync(path.join(msvcDir, "bin", `Host${HOST}`, TARGET, t)),
  ) && existsSync(path.join(kits, "bin", sdkVer, TARGET, "rc.exe"));
rmSync(TMP, { recursive: true, force: true });
log(ok ? `Done. Toolchain in ${OUT}` : `Finished with missing tools. Check ${OUT}`);
process.exit(ok ? 0 : 1);
