import { execFile } from "node:child_process";
import { readFileSync } from "node:fs";
import type { EmailSummary, OutlookBackend } from "./backend.js";
import { BackendUnavailableError } from "./backend.js";

/**
 * Talks to classic Outlook for Windows through COM automation, driven by
 * Windows PowerShell 5.1 (present on every Windows install).
 *
 * Caller-supplied values never enter the script text. They are passed as
 * environment variables, so there is no quoting or injection surface.
 * "New Outlook" (the WebView-based client) has no COM API and is not supported.
 */
const SCRIPT = readFileSync(new URL("../scripts/outlook.ps1", import.meta.url), "utf8");

const ENCODED = Buffer.from(SCRIPT, "utf16le").toString("base64");
const TIMEOUT_MS = 60_000;

export type Exec = (
  file: string,
  args: string[],
  opts: { env: NodeJS.ProcessEnv; timeout: number; windowsHide: boolean; maxBuffer: number },
) => Promise<{ stdout: string; stderr: string }>;

const defaultExec: Exec = (file, args, opts) =>
  new Promise((resolve, reject) => {
    execFile(file, args, { ...opts, encoding: "utf8" }, (err, stdout, stderr) => {
      if (err) {
        const detail = stderr?.trim() || err.message;
        reject(new BackendUnavailableError(`Outlook automation failed: ${detail}`));
      } else {
        resolve({ stdout, stderr });
      }
    });
  });

export class WindowsOutlookBackend implements OutlookBackend {
  constructor(private readonly exec: Exec = defaultExec) {}

  private async run<T>(
    action: string,
    params: Record<string, string | number> = {},
    timeout = TIMEOUT_MS,
  ): Promise<T> {
    const env: NodeJS.ProcessEnv = { ...process.env, DAYFOLD_ACTION: action };
    for (const [k, v] of Object.entries(params)) env[`DAYFOLD_${k.toUpperCase()}`] = String(v);
    const { stdout } = await this.exec(
      "powershell.exe",
      ["-NoProfile", "-NonInteractive", "-EncodedCommand", ENCODED],
      { env, timeout, windowsHide: true, maxBuffer: 64 * 1024 * 1024 },
    );
    try {
      return JSON.parse(stdout) as T;
    } catch {
      throw new BackendUnavailableError("Outlook returned unreadable output.");
    }
  }

  listUnread(limit: number, previewChars: number) {
    return this.run<EmailSummary[]>("list_unread", { limit, chars: previewChars });
  }

  /** Inbox emails received in the last `days` days, read and unread, newest first. */
  listRecent(days: number, limit: number, previewChars: number) {
    return this.run<EmailSummary[]>(
      "list_recent",
      { days, limit, chars: previewChars },
      5 * 60_000,
    );
  }

  search(query: string, limit: number, previewChars: number) {
    return this.run<EmailSummary[]>("search", { query, limit, chars: previewChars });
  }

  getEmail(entryId: string, maxChars: number) {
    return this.run<EmailSummary>("get", { entry_id: entryId, chars: maxChars });
  }

  async markRead(entryId: string) {
    await this.run("mark_read", { entry_id: entryId });
  }

  /** Opens the actual item in the Outlook desktop client. */
  async openItem(entryId: string) {
    await this.run("display", { entry_id: entryId });
  }
}
