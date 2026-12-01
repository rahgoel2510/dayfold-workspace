import { execFile } from "node:child_process";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import type { TeamsPendingInput } from "./triage.js";

/**
 * Microsoft Teams through the Teams desktop app already running on this PC, not through Microsoft 365.
 * The app's chat list is read with Windows UI Automation (the same accessibility interface screen
 * readers use). There is no sign-in, nothing leaves this PC, and nothing is written to Teams.
 *
 * What it can see: the chat list, so who has unread messages and when. It cannot read message text
 * unless a chat is open. The Teams window must be open on the Chat tab.
 */
const SCRIPT = readFileSync(new URL("../scripts/teams-ui.ps1", import.meta.url), "utf8");
const ENCODED = Buffer.from(SCRIPT, "utf16le").toString("base64");
const TIMEOUT_MS = 30_000;

export class TeamsDesktopError extends Error {}

export type Exec = (
  file: string,
  args: string[],
  opts: { env: NodeJS.ProcessEnv; timeout: number; windowsHide: boolean; maxBuffer: number },
) => Promise<{ stdout: string; stderr: string }>;

const defaultExec: Exec = (file, args, opts) =>
  new Promise((resolve, reject) => {
    execFile(file, args, { ...opts, encoding: "utf8" }, (err, stdout, stderr) => {
      if (err)
        reject(new TeamsDesktopError(`Teams automation failed: ${stderr?.trim() || err.message}`));
      else resolve({ stdout, stderr });
    });
  });

// ---- reading one chat-list entry ----

export type ChatKind = "Chat" | "Group" | "Meeting" | "Channel";

export interface ChatEntry {
  kind: ChatKind;
  title: string;
  unread: boolean;
  muted: boolean;
  /** Unix seconds of the last message, as far as the list says. */
  at: number;
}

const PRESENCE =
  /\s*[-–]?\s*(Available|Away|Busy|Do not disturb|Be right back|Offline|Out of office|Presence unknown|In a call|In a meeting|Focusing|Appear[a-z ]*)(,.*)?$/i;
const WEEKDAYS = ["sun", "mon", "tue", "wed", "thu", "fri", "sat"];
const TIME =
  /\s+(\d{1,2}:\d{2}\s?[AP]M|\d{1,2}\/\d{1,2}(?:\/\d{2,4})?|Yesterday|Mon|Tue|Wed|Thu|Fri|Sat|Sun)\s*$/i;

/** "1:03 PM", "11/29", "Yesterday" or "Tue" to Unix seconds, relative to `now`. */
export function parseWhen(text: string, now: Date): number {
  const t = text.trim();
  const clock = t.match(/^(\d{1,2}):(\d{2})\s?([AP])M$/i);
  if (clock) {
    let h = Number(clock[1]) % 12;
    if (clock[3]?.toUpperCase() === "P") h += 12;
    const d = new Date(now);
    d.setHours(h, Number(clock[2]), 0, 0);
    if (d.getTime() > now.getTime()) d.setDate(d.getDate() - 1);
    return Math.floor(d.getTime() / 1000);
  }
  const date = t.match(/^(\d{1,2})\/(\d{1,2})(?:\/(\d{2,4}))?$/);
  if (date) {
    // The Teams list writes month/day in US locales and day/month elsewhere. A value over 12 settles it.
    let a = Number(date[1]);
    let b = Number(date[2]);
    if (a > 12) [a, b] = [b, a];
    const year = date[3]
      ? date[3].length === 2
        ? 2000 + Number(date[3])
        : Number(date[3])
      : now.getFullYear();
    const d = new Date(year, a - 1, b, 12, 0, 0);
    if (!date[3] && d.getTime() > now.getTime()) d.setFullYear(year - 1);
    return Math.floor(d.getTime() / 1000);
  }
  const d = new Date(now);
  d.setHours(12, 0, 0, 0);
  if (/^yesterday$/i.test(t)) d.setDate(d.getDate() - 1);
  else {
    const wd = WEEKDAYS.indexOf(t.slice(0, 3).toLowerCase());
    if (wd >= 0) {
      let back = (d.getDay() - wd + 7) % 7;
      if (back === 0) back = 7;
      d.setDate(d.getDate() - back);
    }
  }
  return Math.floor(d.getTime() / 1000);
}

/** Turns the accessible name of a chat-list entry into its parts. Returns undefined for anything else. */
export function parseChatName(name: string, now: Date = new Date()): ChatEntry | undefined {
  let rest = name.trim();
  const unread = /^Unread\s+/i.test(rest);
  rest = rest.replace(/^Unread\s+/i, "");
  const kind = rest.match(/^(Chat|Group|Meeting|Channel)\s+/i)?.[1];
  if (!kind) return undefined;
  rest = rest.slice(kind.length).trim();

  const when = rest.match(TIME);
  if (!when) return undefined;
  rest = rest.slice(0, when.index).trim();

  const muted = /\bMuted\b/i.test(rest);
  rest = rest.replace(/\s*\bMuted\b/gi, "").trim();
  const title = rest
    .replace(PRESENCE, "")
    .replace(/\s{2,}/g, " ")
    .trim();
  if (!title) return undefined;
  return {
    kind: (kind[0]!.toUpperCase() + kind.slice(1).toLowerCase()) as ChatKind,
    title,
    unread,
    muted,
    at: parseWhen(when[1]!, now),
  };
}

/** Chats that are waiting on you: unread, not muted, and not meeting chats. */
export function pendingFromNames(
  names: string[],
  days: number,
  now: Date = new Date(),
): TeamsPendingInput[] {
  const since = Math.floor(now.getTime() / 1000) - days * 86400;
  const out: TeamsPendingInput[] = [];
  const seen = new Set<string>();
  for (const name of names) {
    const c = parseChatName(name, now);
    if (!c || !c.unread || c.muted || c.kind === "Meeting" || c.at < since) continue;
    const chatId = `${c.kind.toLowerCase()}-${createHash("sha1").update(c.title).digest("hex").slice(0, 12)}`;
    if (seen.has(chatId)) continue;
    seen.add(chatId);
    out.push({
      chatId,
      topic: c.title,
      senderName: c.title,
      text: "Unread in Teams",
      createdAt: new Date(c.at * 1000).toISOString(),
      webUrl: `${OPEN_PREFIX}${c.title}`,
      mentionsMe: false,
      importance: "normal",
      unread: true,
    });
  }
  return out;
}

/** The "link" of a Teams message: the app opens the chat through the Teams window instead of a URL. */
export const OPEN_PREFIX = "teams-desktop:";

export interface TeamsReadiness {
  ready: boolean;
  /** Why it is not ready, in words the user can act on. */
  reason?: string;
}

interface ListResult {
  running: boolean;
  window: boolean;
  names: string[];
}

export class TeamsDesktop {
  constructor(private readonly exec: Exec = defaultExec) {}

  private async run<T>(action: string, params: Record<string, string> = {}): Promise<T> {
    const env: NodeJS.ProcessEnv = { ...process.env, DAYFOLD_ACTION: action };
    for (const [k, v] of Object.entries(params)) env[`DAYFOLD_${k.toUpperCase()}`] = v;
    const { stdout } = await this.exec(
      "powershell.exe",
      ["-NoProfile", "-NonInteractive", "-EncodedCommand", ENCODED],
      { env, timeout: TIMEOUT_MS, windowsHide: true, maxBuffer: 8 * 1024 * 1024 },
    );
    try {
      return JSON.parse(stdout.replace(/^﻿/, "")) as T;
    } catch {
      throw new TeamsDesktopError("Teams returned unreadable output.");
    }
  }

  private async list(): Promise<{ names: string[]; readiness: TeamsReadiness }> {
    if (process.platform !== "win32")
      return { names: [], readiness: { ready: false, reason: "Reading Teams needs Windows." } };
    const r = await this.run<ListResult>("list");
    const names = Array.isArray(r.names) ? r.names : [];
    if (!r.running)
      return {
        names,
        readiness: {
          ready: false,
          reason: "The Teams app is not running. Start it and sign in there.",
        },
      };
    if (!r.window)
      return {
        names,
        readiness: {
          ready: false,
          reason: "The Teams window is closed or minimised to the tray. Open it.",
        },
      };
    if (!names.some((n) => parseChatName(n)))
      return {
        names,
        readiness: {
          ready: false,
          reason: "Open the Chat tab in Teams so the chat list is visible.",
        },
      };
    return { names, readiness: { ready: true } };
  }

  async status(): Promise<TeamsReadiness> {
    return (await this.list()).readiness;
  }

  /** Chats with unread messages from the last `days` days. */
  async pendingChats(days: number): Promise<TeamsPendingInput[]> {
    const { names, readiness } = await this.list();
    if (!readiness.ready) throw new TeamsDesktopError(readiness.reason ?? "Teams is not ready.");
    return pendingFromNames(names, days);
  }

  /** Opens a chat in the Teams window by its title. */
  async openChat(title: string): Promise<{ opened: boolean }> {
    const clean = title.trim();
    if (!clean || clean.length > 300) throw new TeamsDesktopError("That is not a Teams chat.");
    const r = await this.run<{ opened?: boolean }>("open", { title: clean });
    if (!r.opened) throw new TeamsDesktopError("That chat is not in the Teams list right now.");
    return { opened: true };
  }
}
