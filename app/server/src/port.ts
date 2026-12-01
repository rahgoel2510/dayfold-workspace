import { execFileSync } from "node:child_process";

/** Dayfold's own servers answer /healthz with this header, so they can be told apart from other programs. */
export const SERVER_HEADER = "x-dayfold-server";

export interface Owner {
  pid: number;
  name: string;
}

export type Claim = { ok: true; killed?: Owner } | { ok: false; reason: string; owner?: Owner };

const run = (cmd: string, args: string[]): string => {
  try {
    return execFileSync(cmd, args, { encoding: "utf8", windowsHide: true, timeout: 8000 });
  } catch {
    return "";
  }
};

/** The process listening on a TCP port, if any. */
export function listenerOf(port: number): Owner | undefined {
  let pid: number | undefined;
  if (process.platform === "win32") {
    for (const line of run("netstat", ["-ano", "-p", "tcp"]).split(/\r?\n/)) {
      const m = line.match(/^\s*TCP\s+\S+:(\d+)\s+\S+\s+LISTENING\s+(\d+)\s*$/i);
      if (m && Number(m[1]) === port) {
        pid = Number(m[2]);
        break;
      }
    }
  } else {
    const out = run("lsof", ["-t", `-iTCP:${port}`, "-sTCP:LISTEN"])
      .trim()
      .split(/\s+/)[0];
    if (out) pid = Number(out);
  }
  if (!pid || !Number.isInteger(pid) || pid <= 0) return undefined;
  return { pid, name: processName(pid) };
}

function processName(pid: number): string {
  if (process.platform === "win32") {
    const out = run("tasklist", ["/FI", `PID eq ${pid}`, "/FO", "CSV", "/NH"]);
    return out.match(/^"([^"]+)"/m)?.[1] ?? "unknown";
  }
  return run("ps", ["-p", String(pid), "-o", "comm="]).trim() || "unknown";
}

/** True when whatever answers on this port is a Dayfold server. */
export async function isDayfold(port: number): Promise<boolean> {
  try {
    const res = await fetch(`http://127.0.0.1:${port}/healthz`, {
      signal: AbortSignal.timeout(1500),
    });
    return res.headers.get(SERVER_HEADER) === "1";
  } catch {
    return false;
  }
}

function kill(pid: number): void {
  if (process.platform === "win32") {
    run("taskkill", ["/PID", String(pid), "/F", "/T"]);
  } else {
    try {
      process.kill(pid, "SIGKILL");
    } catch {
      /* already gone */
    }
  }
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/**
 * Frees `port` so Dayfold can always use the same one.
 * - Another Dayfold server (an old window, a hidden copy): stopped automatically.
 * - Any other program: left alone unless `force` is set, so a database or another app is
 *   never killed by surprise. The reason names the program.
 */
export async function claimPort(port: number, opts: { force?: boolean } = {}): Promise<Claim> {
  const owner = listenerOf(port);
  if (!owner) return { ok: true }; // it freed itself in the meantime
  if (owner.pid === process.pid)
    return { ok: false, reason: "this process already owns the port", owner };

  const ours = await isDayfold(port);
  if (!ours && !opts.force) {
    return {
      ok: false,
      owner,
      reason: `port ${port} is used by ${owner.name} (process ${owner.pid}), which is not Dayfold. Close it, or run again with --force to stop it.`,
    };
  }

  kill(owner.pid);
  for (let i = 0; i < 25; i++) {
    await sleep(200);
    if (!listenerOf(port)) return { ok: true, killed: owner };
  }
  return {
    ok: false,
    owner,
    reason: `could not stop ${owner.name} (process ${owner.pid}) on port ${port}.`,
  };
}
