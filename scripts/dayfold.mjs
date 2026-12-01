#!/usr/bin/env node
// Runs Dayfold on this PC without a terminal window: no Docker, no WSL, no admin rights.
//
//   node scripts/dayfold.mjs start [--no-open]   start in the background and open it
//   node scripts/dayfold.mjs stop                stop it
//   node scripts/dayfold.mjs status              is it running?
//   node scripts/dayfold.mjs autostart on|off    start it quietly whenever you sign in
//   node scripts/dayfold.mjs shortcut            put a "Dayfold" shortcut on your desktop
//
// Also available as `npm run app -- <command>` and by double-clicking Dayfold.cmd.
import { spawn, spawnSync } from "node:child_process";
import { existsSync, mkdirSync, openSync, rmSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const port = Number(process.env.DAYFOLD_PORT ?? 3210);
const address = `http://localhost:${port}`;
const serverJs = path.join(root, "app", "server", "build", "index.js");
const portJs = path.join(root, "app", "server", "build", "port.js");
const distHtml = path.join(root, "app", "dist", "index.html");
const logFile = path.join(root, "app", ".local", "server.log");
const icon = path.join(root, "app", "src-tauri", "icons", "icon.ico");
const self = path.join(root, "scripts", "dayfold.mjs");

const STARTUP_NAME = "Dayfold (background).lnk";
const DESKTOP_NAME = "Dayfold.lnk";

const say = (text) => console.log(text);
const fail = (text) => {
  console.error(`Dayfold: ${text}`);
  process.exit(1);
};
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/** PowerShell with values passed through the environment, so nothing is pasted into a command. */
function powershell(script, env = {}) {
  const r = spawnSync("powershell.exe", ["-NoProfile", "-NonInteractive", "-Command", script], {
    encoding: "utf8",
    windowsHide: true,
    env: { ...process.env, ...env },
  });
  if (r.status !== 0) throw new Error((r.stderr || r.stdout || "PowerShell failed").trim());
  return r.stdout.trim();
}

function folder(kind) {
  if (kind === "startup") {
    return (
      process.env.DAYFOLD_STARTUP_DIR ??
      path.join(process.env.APPDATA ?? "", "Microsoft", "Windows", "Start Menu", "Programs", "Startup")
    );
  }
  if (process.env.DAYFOLD_DESKTOP_DIR) return process.env.DAYFOLD_DESKTOP_DIR;
  try {
    return powershell("[Environment]::GetFolderPath('Desktop')") || path.join(os.homedir(), "Desktop");
  } catch {
    return path.join(os.homedir(), "Desktop");
  }
}

async function ports() {
  if (!existsSync(portJs)) return undefined;
  return import(pathToFileURL(portJs).href);
}

async function running() {
  const p = await ports();
  return p ? p.isDayfold(port) : false;
}

function ensureBuilt() {
  if (existsSync(serverJs) && existsSync(distHtml)) return;
  say("First run: building Dayfold (about a minute)...");
  const r = spawnSync("npm.cmd", ["run", "build"], { cwd: root, stdio: "inherit", shell: true });
  if (r.status !== 0 || !existsSync(serverJs)) fail("the build failed. Run `npm run build` to see why.");
}

function openWindow() {
  // Edge's app mode gives Dayfold its own window without tabs or an address bar.
  const edges = [
    path.join(process.env["ProgramFiles(x86)"] ?? "", "Microsoft", "Edge", "Application", "msedge.exe"),
    path.join(process.env.ProgramFiles ?? "", "Microsoft", "Edge", "Application", "msedge.exe"),
  ];
  const edge = edges.find((p) => existsSync(p));
  if (edge) {
    spawn(edge, [`--app=${address}`], { detached: true, stdio: "ignore" }).unref();
  } else {
    spawn("cmd.exe", ["/c", "start", "", address], { detached: true, stdio: "ignore", windowsHide: true }).unref();
  }
}

async function start(flags) {
  if (await running()) {
    say(`Dayfold is already running at ${address}`);
  } else {
    ensureBuilt();
    mkdirSync(path.dirname(logFile), { recursive: true });
    const log = openSync(logFile, "a");
    const child = spawn(process.execPath, [serverJs], {
      cwd: root,
      detached: true,
      stdio: ["ignore", log, log],
      windowsHide: true,
    });
    child.unref();
    let up = false;
    for (let i = 0; i < 60 && !up; i++) {
      await sleep(500);
      up = await running();
    }
    if (!up) fail(`it did not start. See ${logFile}`);
    say(`Dayfold is running at ${address} (in the background; stop it with: npm run app -- stop)`);
  }
  if (!flags.includes("--no-open")) openWindow();
}

async function stop() {
  const p = await ports();
  if (!p) return say("Dayfold is not running.");
  const owner = p.listenerOf(port);
  if (!owner) return say("Dayfold is not running.");
  if (!(await p.isDayfold(port))) {
    return fail(`port ${port} is used by ${owner.name} (process ${owner.pid}), which is not Dayfold. Left alone.`);
  }
  spawnSync("taskkill", ["/PID", String(owner.pid), "/F", "/T"], { windowsHide: true });
  for (let i = 0; i < 25; i++) {
    await sleep(200);
    if (!p.listenerOf(port)) return say("Dayfold stopped.");
  }
  fail(`could not stop process ${owner.pid}.`);
}

async function status() {
  const p = await ports();
  const owner = p?.listenerOf(port);
  if (owner && (await p.isDayfold(port))) {
    say(`Dayfold is running at ${address} (process ${owner.pid}).`);
  } else if (owner) {
    say(`Dayfold is not running. Port ${port} is used by ${owner.name}.`);
  } else {
    say("Dayfold is not running.");
  }
  const startup = path.join(folder("startup"), STARTUP_NAME);
  say(`Starts at sign-in: ${existsSync(startup) ? "yes" : "no"}`);
}

function makeShortcut(file, args, description, windowStyle) {
  mkdirSync(path.dirname(file), { recursive: true });
  powershell(
    `$s = (New-Object -ComObject WScript.Shell).CreateShortcut($env:LNK_FILE);
     $s.TargetPath = $env:LNK_TARGET; $s.Arguments = $env:LNK_ARGS;
     $s.WorkingDirectory = $env:LNK_DIR; $s.Description = $env:LNK_DESC;
     $s.WindowStyle = [int]$env:LNK_STYLE;
     if (Test-Path $env:LNK_ICON) { $s.IconLocation = $env:LNK_ICON };
     $s.Save()`,
    {
      LNK_FILE: file,
      LNK_TARGET: process.execPath,
      LNK_ARGS: args,
      LNK_DIR: root,
      LNK_DESC: description,
      LNK_STYLE: String(windowStyle),
      LNK_ICON: icon,
    },
  );
}

function autostart(mode) {
  const file = path.join(folder("startup"), STARTUP_NAME);
  if (mode === "on") {
    if (!existsSync(serverJs)) ensureBuilt();
    // Style 7 starts minimised, so nothing pops up; the launcher exits as soon as the server is up.
    makeShortcut(file, `"${self}" start --no-open`, "Starts Dayfold in the background", 7);
    say(`Dayfold will start in the background when you sign in.\n  ${file}`);
  } else if (mode === "off") {
    if (existsSync(file)) rmSync(file);
    say("Dayfold will no longer start when you sign in.");
  } else {
    fail("use: autostart on  or  autostart off");
  }
}

function shortcut() {
  const file = path.join(folder("desktop"), DESKTOP_NAME);
  makeShortcut(file, `"${self}" start`, "Open Dayfold", 7);
  say(`Added a Dayfold shortcut to your desktop.\n  ${file}`);
}

const [command, ...rest] = process.argv.slice(2);
switch (command) {
  case "start":
    await start(rest);
    break;
  case "stop":
    await stop();
    break;
  case "status":
    await status();
    break;
  case "autostart":
    autostart(rest[0]);
    break;
  case "shortcut":
    shortcut();
    break;
  default:
    say("Usage: dayfold <start [--no-open] | stop | status | autostart on|off | shortcut>");
    process.exit(command ? 1 : 0);
}
