// Control for the Dayfold container, like the `docker` command:
//   dayfold up [--no-open]    start it in the background (and open the window)
//   dayfold down              stop it
//   dayfold restart           down, then up
//   dayfold ps                status, health, uptime, restarts, memory
//   dayfold logs [-f] [-n N]  show the log (-f follows it)
//   dayfold enable|disable    start it quietly whenever you sign in
import { spawn, spawnSync } from "node:child_process";
import {
  existsSync,
  mkdirSync,
  openSync,
  readFileSync,
  readSync,
  closeSync,
  rmSync,
  statSync,
  writeFileSync,
} from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const home = path.resolve(path.dirname(fileURLToPath(import.meta.url)));
const stateFile = path.join(home, "state", "container.json");
const stopFile = path.join(home, "state", "stop");
const logFile = path.join(home, "logs", "dayfold.log");
const STARTUP_LINK = "Dayfold container.lnk";

const say = (t) => console.log(t);
const fail = (t) => {
  console.error(`dayfold: ${t}`);
  process.exit(1);
};
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function envPort() {
  try {
    const m = readFileSync(path.join(home, "dayfold.env"), "utf8").match(/^\s*DAYFOLD_PORT\s*=\s*(\d+)/m);
    return m ? Number(m[1]) : 3210;
  } catch {
    return 3210;
  }
}

const alive = (pid) => {
  if (!pid) return false;
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
};

function readState() {
  try {
    const s = JSON.parse(readFileSync(stateFile, "utf8"));
    return alive(s.supervisorPid) ? s : undefined;
  } catch {
    return undefined;
  }
}

const ago = (ms) => {
  const s = Math.max(0, Math.round(ms / 1000));
  if (s < 90) return `${s}s`;
  if (s < 5400) return `${Math.round(s / 60)}m`;
  if (s < 172800) return `${Math.round(s / 3600)}h`;
  return `${Math.round(s / 86400)}d`;
};

function ps() {
  const s = readState();
  const head = ["NAME", "STATUS", "HEALTH", "PORT", "UPTIME", "RESTARTS", "MEMORY"];
  const row = s
    ? [
        s.name,
        s.status,
        s.health,
        String(s.port),
        s.serverStartedAt ? ago(Date.now() - s.serverStartedAt) : "-",
        String(s.restarts),
        s.memoryMb ? `${s.memoryMb} MB` : "-",
      ]
    : ["dayfold", "stopped", "-", String(envPort()), "-", "-", "-"];
  const w = head.map((h, i) => Math.max(h.length, row[i].length) + 2);
  say(head.map((h, i) => h.padEnd(w[i])).join(""));
  say(row.map((c, i) => c.padEnd(w[i])).join(""));
  if (s) say(`\nhttp://localhost:${s.port}`);
}

function openWindow(port) {
  const address = `http://localhost:${port}`;
  const edges = [
    path.join(process.env["ProgramFiles(x86)"] ?? "", "Microsoft", "Edge", "Application", "msedge.exe"),
    path.join(process.env.ProgramFiles ?? "", "Microsoft", "Edge", "Application", "msedge.exe"),
  ];
  const edge = edges.find((p) => existsSync(p));
  if (edge) spawn(edge, [`--app=${address}`], { detached: true, stdio: "ignore" }).unref();
  else spawn("cmd.exe", ["/c", "start", "", address], { detached: true, stdio: "ignore", windowsHide: true }).unref();
}

async function up(flags) {
  const port = envPort();
  let s = readState();
  if (s) {
    say(`dayfold is already up at http://localhost:${s.port} (${s.status}, ${s.health}).`);
  } else {
    mkdirSync(path.dirname(logFile), { recursive: true });
    mkdirSync(path.dirname(stateFile), { recursive: true });
    rmSync(stopFile, { force: true });
    const node = path.join(home, "runtime", "node.exe");
    const runtime = existsSync(node) ? node : process.execPath;
    const out = openSync(logFile, "a");
    spawn(runtime, [path.join(home, "supervisor.mjs")], {
      cwd: home,
      detached: true,
      stdio: ["ignore", out, out],
      windowsHide: true,
    }).unref();
    for (let i = 0; i < 80; i++) {
      await sleep(500);
      s = readState();
      if (s?.health === "healthy") break;
      if (i > 4 && !s) fail(`it did not start. Run: dayfold logs`);
    }
    if (s?.health !== "healthy") fail("started, but it is not healthy yet. Run: dayfold logs");
    say(`dayfold is up at http://localhost:${port}  (stop it with: dayfold down)`);
  }
  if (!flags.includes("--no-open")) openWindow(port);
}

async function down() {
  const s = readState();
  if (!s) return say("dayfold is not running.");
  writeFileSync(stopFile, "stop");
  for (let i = 0; i < 40; i++) {
    await sleep(250);
    if (!alive(s.supervisorPid)) return say("dayfold stopped.");
  }
  spawnSync("taskkill", ["/PID", String(s.supervisorPid), "/F", "/T"], { windowsHide: true });
  rmSync(stateFile, { force: true });
  say("dayfold stopped (forced).");
}

function tailLines(n) {
  if (!existsSync(logFile)) return [];
  const size = statSync(logFile).size;
  const len = Math.min(size, 256 * 1024);
  const buf = Buffer.alloc(len);
  const fd = openSync(logFile, "r");
  readSync(fd, buf, 0, len, size - len);
  closeSync(fd);
  return buf.toString("utf8").split(/\r?\n/).filter(Boolean).slice(-n);
}

async function logs(flags) {
  const i = flags.indexOf("-n");
  const n = i >= 0 ? Number(flags[i + 1]) || 50 : 50;
  const lines = tailLines(n);
  if (!lines.length) say("(no log yet)");
  else say(lines.join("\n"));
  if (!flags.includes("-f")) return;
  let pos = existsSync(logFile) ? statSync(logFile).size : 0;
  for (;;) {
    await sleep(700);
    if (!existsSync(logFile)) continue;
    const size = statSync(logFile).size;
    if (size < pos) pos = 0; // rotated
    if (size > pos) {
      const fd = openSync(logFile, "r");
      const buf = Buffer.alloc(size - pos);
      readSync(fd, buf, 0, buf.length, pos);
      closeSync(fd);
      process.stdout.write(buf.toString("utf8"));
      pos = size;
    }
  }
}

function startupDir() {
  return (
    process.env.DAYFOLD_STARTUP_DIR ??
    path.join(process.env.APPDATA ?? "", "Microsoft", "Windows", "Start Menu", "Programs", "Startup")
  );
}

function enable(on) {
  const file = path.join(startupDir(), STARTUP_LINK);
  if (!on) {
    rmSync(file, { force: true });
    return say("dayfold will no longer start when you sign in.");
  }
  mkdirSync(path.dirname(file), { recursive: true });
  const r = spawnSync(
    "powershell.exe",
    [
      "-NoProfile",
      "-NonInteractive",
      "-Command",
      `$s=(New-Object -ComObject WScript.Shell).CreateShortcut($env:L_FILE);$s.TargetPath=$env:L_TARGET;$s.Arguments=$env:L_ARGS;$s.WorkingDirectory=$env:L_DIR;$s.WindowStyle=7;$s.Save()`,
    ],
    {
      encoding: "utf8",
      windowsHide: true,
      env: {
        ...process.env,
        L_FILE: file,
        L_TARGET: path.join(home, "dayfold.cmd"),
        L_ARGS: "up --no-open",
        L_DIR: home,
      },
    },
  );
  if (r.status !== 0) fail(r.stderr.trim() || "could not create the startup shortcut");
  say(`dayfold will start in the background when you sign in.\n  ${file}`);
}

const [cmd, ...rest] = process.argv.slice(2);
switch (cmd) {
  case "up":
  case "start":
    await up(rest);
    break;
  case "down":
  case "stop":
    await down();
    break;
  case "restart":
    await down();
    await up(rest);
    break;
  case "ps":
  case "status":
    ps();
    break;
  case "logs":
    await logs(rest);
    break;
  case "enable":
    enable(true);
    break;
  case "disable":
    enable(false);
    break;
  default:
    say("Usage: dayfold <up [--no-open] | down | restart | ps | logs [-f] [-n N] | enable | disable>");
    process.exit(cmd ? 1 : 0);
}
