#!/usr/bin/env node
// Builds the Dayfold "container": one self-contained folder with its own Node runtime, the built app,
// production dependencies, a data volume, an env file and a small supervisor. No Docker, WSL or admin.
//
//   node scripts/container.mjs build [--out <folder>]   (default: <repo>/container)
//
// Then, inside that folder:   dayfold up | down | ps | logs | restart | enable | disable
import { spawnSync } from "node:child_process";
import { cpSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const args = process.argv.slice(2);
if (args[0] !== "build") {
  console.log("Usage: node scripts/container.mjs build [--out <folder>]");
  process.exit(args[0] ? 1 : 0);
}
const o = args.indexOf("--out");
const out = path.resolve(o >= 0 ? args[o + 1] : path.join(root, "container"));
const fail = (t) => {
  console.error(`Dayfold container: ${t}`);
  process.exit(1);
};
const step = (t) => console.log(`- ${t}`);
const npm = (a, cwd) => spawnSync("npm.cmd", a, { cwd, stdio: "inherit", shell: true });

if (out === root || root.startsWith(out + path.sep)) fail("--out must be a separate folder.");
if (process.platform !== "win32") fail("the container is built for Windows (Outlook runs through COM).");

step("building the app");
if (npm(["run", "build"], root).status !== 0) fail("npm run build failed.");

// Replace the image, never the volume: data/ (mail cache, settings, Teams sign-in) and dayfold.env survive a rebuild.
step(`creating ${out}`);
for (const d of ["app", "runtime", "node_modules"]) rmSync(path.join(out, d), { recursive: true, force: true });
mkdirSync(path.join(out, "runtime"), { recursive: true });
for (const d of ["data", "logs", "state"]) mkdirSync(path.join(out, d), { recursive: true });

step("copying the Node runtime");
cpSync(process.execPath, path.join(out, "runtime", "node.exe"));

step("copying the app");
const skip = (src) => !/[\\/]test([\\/]|$)/.test(src) && !/e2e-server\.js(\.map)?$/.test(src);
const copy = (from, to) => cpSync(path.join(root, from), path.join(out, to), { recursive: true, filter: skip });
copy("app/dist", "app/dist");
copy("app/server/build", "app/server/build");
copy("app/server/package.json", "app/server/package.json");
copy("app/mcp-servers/outlook-local/build", "app/mcp-servers/outlook-local/build");
copy("app/mcp-servers/outlook-local/scripts", "app/mcp-servers/outlook-local/scripts");
copy("app/mcp-servers/outlook-local/package.json", "app/mcp-servers/outlook-local/package.json");

step("installing production dependencies");
const dep = (f) => JSON.parse(readFileSync(path.join(root, f), "utf8")).dependencies ?? {};
const deps = { ...dep("app/server/package.json"), ...dep("app/mcp-servers/outlook-local/package.json") };
writeFileSync(
  path.join(out, "package.json"),
  JSON.stringify({ name: "dayfold-container", version: "0.1.0", private: true, type: "module", dependencies: deps }, null, 2),
);
if (npm(["install", "--omit=dev", "--no-audit", "--no-fund", "--loglevel=error"], out).status !== 0)
  fail("npm install failed.");

step("adding the supervisor and the dayfold command");
for (const f of ["supervisor.mjs", "ctl.mjs"]) cpSync(path.join(root, "scripts", "container", f), path.join(out, f));
writeFileSync(
  path.join(out, "dayfold.cmd"),
  '@echo off\r\n"%~dp0runtime\\node.exe" "%~dp0ctl.mjs" %*\r\n',
);
const envFile = path.join(out, "dayfold.env");
if (!existsSync(envFile)) {
  writeFileSync(
    envFile,
    [
      "# Settings for the Dayfold container (like a docker env-file). Restart it after changing: dayfold restart",
      "DAYFOLD_PORT=3210",
      "# unless-stopped | on-failure | no",
      "DAYFOLD_RESTART=unless-stopped",
      "# The server is restarted if it grows past this",
      "DAYFOLD_MEMORY_LIMIT_MB=512",
      "DAYFOLD_HEALTH_INTERVAL_SEC=15",
      "DAYFOLD_HEALTH_RETRIES=3",
      "",
    ].join("\r\n"),
  );
}
writeFileSync(path.join(out, "VERSION"), `${new Date().toISOString()}\r\n`);
console.log(`\nDone. Start it with:\n  ${path.join(out, "dayfold.cmd")} up`);
