import { execFile } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import path from "node:path";

/**
 * Keeps a secret on disk, encrypted with Windows DPAPI for the current user: only this user on this
 * PC can read it back. The secret goes to PowerShell through an environment variable, never into the
 * script text or the command line.
 */
const SCRIPT = `
Add-Type -AssemblyName System.Security
$b = [Convert]::FromBase64String($env:DAYFOLD_DATA)
$d = [Security.Cryptography.DataProtectionScope]::CurrentUser
if ($env:DAYFOLD_ACTION -eq 'protect') { [Convert]::ToBase64String([Security.Cryptography.ProtectedData]::Protect($b, $null, $d)) }
else { [Convert]::ToBase64String([Security.Cryptography.ProtectedData]::Unprotect($b, $null, $d)) }
`;
const ENCODED = Buffer.from(SCRIPT, "utf16le").toString("base64");

export type Run = (action: "protect" | "unprotect", dataB64: string) => Promise<string>;

const defaultRun: Run = (action, data) =>
  new Promise((resolve, reject) => {
    if (process.platform !== "win32")
      return reject(new Error("Saving the token securely needs Windows."));
    execFile(
      "powershell.exe",
      ["-NoProfile", "-NonInteractive", "-EncodedCommand", ENCODED],
      {
        env: { ...process.env, DAYFOLD_ACTION: action, DAYFOLD_DATA: data },
        windowsHide: true,
        timeout: 20_000,
        encoding: "utf8",
      },
      (err, stdout) =>
        err ? reject(new Error("Could not protect the token on this PC.")) : resolve(stdout.trim()),
    );
  });

export interface TokenStore {
  get(): Promise<string | undefined>;
  set(token: string): Promise<void>;
  clear(): Promise<void>;
  has(): boolean;
}

export class FileTokenStore implements TokenStore {
  constructor(
    private readonly file: string | (() => string),
    private readonly run: Run = defaultRun,
  ) {}

  private get path() {
    return typeof this.file === "function" ? this.file() : this.file;
  }

  has() {
    return existsSync(this.path);
  }

  async get() {
    if (!this.has()) return undefined;
    const enc = readFileSync(this.path, "utf8").trim();
    const plain = await this.run("unprotect", enc);
    return Buffer.from(plain, "base64").toString("utf8");
  }

  async set(token: string) {
    const enc = await this.run("protect", Buffer.from(token, "utf8").toString("base64"));
    mkdirSync(path.dirname(this.path), { recursive: true });
    writeFileSync(this.path, enc, { encoding: "utf8", mode: 0o600 });
  }

  async clear() {
    rmSync(this.path, { force: true });
  }
}
