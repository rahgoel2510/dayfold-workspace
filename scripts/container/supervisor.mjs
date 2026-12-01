// The "container runtime": keeps the Dayfold server running like `docker run --restart unless-stopped`.
// Restarts it when it crashes (with backoff), when its health check fails, or when it exceeds the memory limit.
// Started by ctl.mjs (`dayfold up`); not meant to be run by hand.
import { spawn, spawnSync } from "node:child_process";
import {
  appendFileSync,
  existsSync,
  mkdirSync,
  readFileSync,
  renameSync,
  rmSync,
  statSync,
  writeFileSync,
} from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const home = path.resolve(path.dirname(fileURLToPath(import.meta.url)));
const dataDir = path.join(home, "data");
const stateDir = path.join(home, "state");
const logDir = path.join(home, "logs");
const logFile = path.join(logDir, "dayfold.log");
const stateFile = path.join(stateDir, "container.json");
for (const d of [dataDir, stateDir, logDir]) mkdirSync(d, { recursive: true });

/** dayfold.env: KEY=VALUE lines, like a docker env-file. */
function readEnvFile() {
  const out = {};
  const file = path.join(home, "dayfold.env");
  if (!existsSync(file)) return out;
  for (const line of readFileSync(file, "utf8").split(/\r?\n/)) {
    const m = line.match(/^\s*([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*?)\s*$/);
    if (m && !line.trim().startsWith("#")) out[m[1]] = m[2];
  }
  return out;
}

const cfg = readEnvFile();
const port = Number(cfg.DAYFOLD_PORT ?? 3210);
const memoryLimitMb = Number(cfg.DAYFOLD_MEMORY_LIMIT_MB ?? 512);
const policy = cfg.DAYFOLD_RESTART ?? "unless-stopped"; // unless-stopped | on-failure | no
const checkEverySec = Number(cfg.DAYFOLD_HEALTH_INTERVAL_SEC ?? 15);
const checkRetries = Number(cfg.DAYFOLD_HEALTH_RETRIES ?? 3);

// A container sees only what it is given. The server gets a short allow-list of the user's
// environment (Outlook needs the user profile) plus the env file, never the rest of the shell.
const PASS = [
  "SystemRoot", "SystemDrive", "windir", "ComSpec", "PATHEXT", "PATH", "Path",
  "USERNAME", "USERDOMAIN", "USERPROFILE", "HOMEDRIVE", "HOMEPATH", "APPDATA", "LOCALAPPDATA",
  "ProgramData", "ProgramFiles", "ProgramFiles(x86)", "CommonProgramFiles", "TEMP", "TMP",
  "COMPUTERNAME", "NUMBER_OF_PROCESSORS", "PROCESSOR_ARCHITECTURE", "OS",
];
function containerEnv() {
  const env = {};
  for (const k of PASS) if (process.env[k] !== undefined) env[k] = process.env[k];
  Object.assign(env, cfg, {
    DAYFOLD_DATA_DIR: dataDir,
    DAYFOLD_PORT: String(port),
    NODE_ENV: "production",
  });
  return env;
}

const state = {
  name: "dayfold",
  status: "starting",
  health: "starting",
  supervisorPid: process.pid,
  serverPid: undefined,
  port,
  startedAt: Date.now(),
  serverStartedAt: undefined,
  restarts: 0,
  lastExit: undefined,
  memoryMb: undefined,
};
const save = () => {
  try {
    writeFileSync(stateFile, JSON.stringify(state, null, 2));
  } catch {}
};

function log(source, text) {
  const stamp = new Date().toISOString();
  try {
    if (existsSync(logFile) && statSync(logFile).size > 2 * 1024 * 1024) {
      for (let i = 2; i >= 1; i--) {
        const from = i === 1 ? logFile : `${logFile}.${i - 1}`;
        if (existsSync(from)) renameSync(from, `${logFile}.${i}`);
      }
    }
    for (const line of String(text).split(/\r?\n/).filter(Boolean))
      appendFileSync(logFile, `${stamp} [${source}] ${line}\n`);
  } catch {}
}

let child;
let stopping = false;
let healthFails = 0;
let backoffMs = 1000;

function launch() {
  state.status = "starting";
  state.health = "starting";
  healthFails = 0;
  const entry = path.join(home, "app", "server", "build", "index.js");
  child = spawn(process.execPath, [`--max-old-space-size=${Math.max(64, memoryLimitMb - 64)}`, entry], {
    cwd: home,
    env: containerEnv(),
    windowsHide: true,
    stdio: ["ignore", "pipe", "pipe"],
  });
  state.serverPid = child.pid;
  state.serverStartedAt = Date.now();
  save();
  log("supervisor", `started server (pid ${child.pid}) on port ${port}`);
  child.stdout.on("data", (d) => log("server", d));
  child.stderr.on("data", (d) => log("server", d));
  const started = Date.now();
  child.on("exit", (code, signal) => {
    state.lastExit = { code, signal, at: Date.now() };
    state.serverPid = undefined;
    child = undefined;
    log("supervisor", `server exited (code ${code ?? "-"}, signal ${signal ?? "-"})`);
    if (stopping) return;
    const failed = code !== 0;
    const again = policy === "unless-stopped" || (policy === "on-failure" && failed);
    if (!again) {
      state.status = "exited";
      state.health = "none";
      save();
      return void finish(0);
    }
    if (Date.now() - started > 60_000) backoffMs = 1000;
    state.status = "restarting";
    state.restarts += 1;
    save();
    log("supervisor", `restarting in ${Math.round(backoffMs / 1000)}s`);
    setTimeout(() => !stopping && launch(), backoffMs);
    backoffMs = Math.min(backoffMs * 2, 30_000);
  });
}

function killServer(reason) {
  if (!child) return;
  log("supervisor", `stopping server: ${reason}`);
  spawnSync("taskkill", ["/PID", String(child.pid), "/F", "/T"], { windowsHide: true });
}

async function healthy() {
  try {
    const res = await fetch(`http://127.0.0.1:${port}/healthz`, { signal: AbortSignal.timeout(3000) });
    return res.ok && res.headers.get("x-dayfold-server") === "1";
  } catch {
    return false;
  }
}

function memoryMb(pid) {
  const r = spawnSync("tasklist", ["/FI", `PID eq ${pid}`, "/FO", "CSV", "/NH"], {
    encoding: "utf8",
    windowsHide: true,
  });
  const m = r.stdout.match(/"([\d.,\s]+)\s*K"\s*$/m);
  return m ? Math.round(Number(m[1].replace(/[^\d]/g, "")) / 1024) : undefined;
}

async function tick() {
  if (stopping || !child || state.status === "restarting") return;
  if (await healthy()) {
    healthFails = 0;
    state.health = "healthy";
    state.status = "running";
  } else if (Date.now() - (state.serverStartedAt ?? 0) > 20_000) {
    healthFails += 1;
    state.health = "unhealthy";
    if (healthFails >= checkRetries) return killServer(`health check failed ${healthFails} times`);
  }
  if (child) {
    state.memoryMb = memoryMb(child.pid);
    if (state.memoryMb && state.memoryMb > memoryLimitMb)
      return killServer(`memory ${state.memoryMb} MB is over the ${memoryLimitMb} MB limit`);
  }
  save();
}

function finish(code) {
  try {
    rmSync(stateFile, { force: true });
  } catch {}
  process.exit(code);
}

function shutdown(reason) {
  if (stopping) return;
  stopping = true;
  state.status = "stopping";
  save();
  log("supervisor", `shutting down (${reason})`);
  if (child) {
    child.once("exit", () => finish(0));
    killServer("shutdown");
    setTimeout(() => finish(0), 5000).unref();
  } else finish(0);
}

process.on("SIGINT", () => shutdown("SIGINT"));
process.on("SIGTERM", () => shutdown("SIGTERM"));
process.on("SIGBREAK", () => shutdown("SIGBREAK"));
// `dayfold down` drops this file; it is how a stop reaches us without killing us mid-write.
setInterval(() => {
  if (existsSync(path.join(stateDir, "stop"))) {
    rmSync(path.join(stateDir, "stop"), { force: true });
    shutdown("dayfold down");
  }
}, 500);

log("supervisor", `container starting (restart=${policy}, memory limit=${memoryLimitMb} MB)`);
launch();
setInterval(() => void tick(), checkEverySec * 1000);
setTimeout(() => void tick(), 2000);
