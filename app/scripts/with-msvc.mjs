// Runs a command with the portable MSVC toolchain (if installed by `npm run setup:msvc`)
// and Rust's cargo on PATH. On machines with Visual Studio installed it changes nothing.
//
//   node app/scripts/with-msvc.mjs <command> [args...]
import { spawn } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";

const envFile = path.join(process.env.LOCALAPPDATA ?? os.homedir(), "Dayfold", "msvc", "env.json");
const env = { ...process.env };
const pathKey = Object.keys(env).find((k) => k.toLowerCase() === "path") ?? "PATH";
const prepend = [];

const cargoBin = path.join(os.homedir(), ".cargo", "bin");
if (existsSync(cargoBin)) prepend.push(cargoBin);

if (existsSync(envFile)) {
  const msvc = JSON.parse(readFileSync(envFile, "utf8"));
  for (const [k, v] of Object.entries(msvc)) if (k !== "PATH_PREPEND") env[k] = v;
  prepend.push(msvc.PATH_PREPEND);
}
env[pathKey] = [...prepend, env[pathKey]].filter(Boolean).join(path.delimiter);

const [cmd, ...args] = process.argv.slice(2);
if (!cmd) {
  console.error("usage: with-msvc <command> [args...]");
  process.exit(2);
}
const child = spawn(cmd, args, { stdio: "inherit", env, shell: true });
child.on("exit", (code) => process.exit(code ?? 1));
