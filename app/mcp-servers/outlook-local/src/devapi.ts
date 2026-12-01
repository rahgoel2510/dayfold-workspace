/**
 * Local helper API used by the Vite dev server so the browser preview can sync,
 * open items in Outlook and manage Teams sign-in. Loaded only by `npm run dev`.
 */
import { spawn } from "node:child_process";
import { existsSync } from "node:fs";
import { isEntryId } from "./backend.js";
import { FileTokenStore } from "./dpapi.js";
import { JiraClient } from "./jira.js";
import { JIRA_TOKEN_FILE, MCP_ENTRY } from "./paths.js";
import { createBackend } from "./platform.js";
import { runScan } from "./scan.js";
import { readSettings, saveSettings, SettingsError } from "./settings.js";
import { TeamsDesktop } from "./teamsDesktop.js";

const backend = createBackend();
const teams = new TeamsDesktop();
const jiraTokens = new FileTokenStore(JIRA_TOKEN_FILE);
const jira = new JiraClient(readSettings, jiraTokens);

export interface McpServerInfo {
  id: "outlook" | "teams" | "jira";
  name: string;
  description: string;
  enabled: boolean;
  tools: string[];
}

export const OUTLOOK_TOOLS = [
  "list_unread_emails",
  "list_recent_emails",
  "search_emails",
  "get_email",
  "open_email",
  "mark_email_read",
];
export const TEAMS_TOOLS = ["teams_status", "teams_pending_replies"];
export const JIRA_TOOLS = ["jira_status", "jira_my_issues"];

function mcpConfig() {
  const s = readSettings();
  return {
    mcpServers: {
      dayfold: {
        command: "node",
        args: [MCP_ENTRY],
        env: {
          DAYFOLD_MCP_OUTLOOK: s.mcp.outlook ? "1" : "0",
          DAYFOLD_MCP_TEAMS: s.mcp.teams ? "1" : "0",
          DAYFOLD_MCP_JIRA: s.mcp.jira ? "1" : "0",
        },
        disabled: false,
      },
    },
  };
}

/** Starts the built MCP server over stdio and lists its tools, as a real end-to-end check. */
function probeMcp(): Promise<{ ok: boolean; tools: string[]; error?: string }> {
  if (!existsSync(MCP_ENTRY))
    return Promise.resolve({
      ok: false,
      tools: [],
      error: "MCP server is not built. Run npm run mcp:build.",
    });
  const s = readSettings();
  return new Promise((resolve) => {
    const child = spawn(process.execPath, [MCP_ENTRY], {
      stdio: ["pipe", "pipe", "pipe"],
      env: {
        ...process.env,
        DAYFOLD_MCP_OUTLOOK: s.mcp.outlook ? "1" : "0",
        DAYFOLD_MCP_TEAMS: s.mcp.teams ? "1" : "0",
        DAYFOLD_MCP_JIRA: s.mcp.jira ? "1" : "0",
      },
      windowsHide: true,
    });
    let buf = "";
    const done = (r: { ok: boolean; tools: string[]; error?: string }) => {
      clearTimeout(timer);
      child.kill();
      resolve(r);
    };
    const timer = setTimeout(
      () => done({ ok: false, tools: [], error: "MCP server did not answer within 10s." }),
      10_000,
    );
    child.stdout.on("data", (d) => {
      buf += d;
      for (const line of buf.split("\n")) {
        try {
          const m = JSON.parse(line);
          if (m.id === 2)
            done({ ok: true, tools: (m.result?.tools ?? []).map((t: { name: string }) => t.name) });
        } catch {
          /* partial line */
        }
      }
    });
    child.on("error", (e) => done({ ok: false, tools: [], error: e.message }));
    const send = (o: unknown) => child.stdin.write(JSON.stringify(o) + "\n");
    send({
      jsonrpc: "2.0",
      id: 1,
      method: "initialize",
      params: {
        protocolVersion: "2024-11-05",
        capabilities: {},
        clientInfo: { name: "dayfold-settings", version: "1" },
      },
    });
    send({ jsonrpc: "2.0", method: "notifications/initialized" });
    send({ jsonrpc: "2.0", id: 2, method: "tools/list" });
  });
}

export type ConnectionState = "connected" | "error" | "disconnected" | "unknown";

export interface McpConnection {
  id: "outlook" | "teams" | "jira";
  name: string;
  enabled: boolean;
  state: ConnectionState;
  detail: string;
  lastSyncAt?: number;
  lastError?: string;
  capabilities: string[];
  tools: string[];
}

/** What the last sync said about each system, kept in memory for the "Powered by MCP" panel. */
const health: Record<
  "outlook" | "teams" | "jira",
  { at?: number; ok?: boolean; error?: string; count?: number }
> = {
  outlook: {},
  teams: {},
  jira: {},
};
const nowSec = () => Math.floor(Date.now() / 1000);

export const devApi = {
  sync: async (days?: number) => {
    const s = readSettings();
    const d = Math.min(30, Math.max(1, Number(days ?? s.outlook.syncDays) || 7));
    try {
      const plan = await runScan(backend, s, teams, d, jira);
      health.outlook = { at: nowSec(), ok: true, count: plan.stats.scanned };
      if (s.jira.enabled) {
        health.jira = plan.stats.jiraError
          ? { at: nowSec(), ok: false, error: plan.stats.jiraError }
          : { at: nowSec(), ok: true, count: plan.stats.jira ?? 0 };
      }
      if (s.teams.enabled) {
        health.teams = plan.stats.teamsError
          ? { at: nowSec(), ok: false, error: plan.stats.teamsError }
          : { at: nowSec(), ok: true, count: plan.stats.teams ?? 0 };
      }
      return plan;
    } catch (e) {
      health.outlook = {
        at: nowSec(),
        ok: false,
        error: e instanceof Error ? e.message : String(e),
      };
      throw e;
    }
  },
  openEmail: async (entryId: string) => {
    if (!isEntryId(entryId)) throw new Error("Not an Outlook item id.");
    await backend.openItem(entryId);
    return { ok: true };
  },
  getSettings: () => readSettings(),
  saveSettings: (patch: unknown) => saveSettings(patch),
  /** Whether the Teams desktop app is open with its chat list readable. */
  teamsStatus: async () => {
    const s = readSettings();
    const r = await teams
      .status()
      .catch((e) => ({ ready: false, reason: e instanceof Error ? e.message : String(e) }));
    return {
      supported: true,
      configured: true,
      enabled: s.teams.enabled,
      signedIn: r.ready,
      lastError: r.reason,
    };
  },
  /** Whether Jira is set up. With check, asks Jira to confirm the address and token. */
  jiraStatus: async (check = false) => {
    const s = readSettings();
    return { supported: true, enabled: s.jira.enabled, ...(await jira.status(check)) };
  },
  /** Saves the Jira API token, encrypted for this Windows user. It is never sent back. */
  jiraSaveToken: async (token: unknown) => {
    const t = typeof token === "string" ? token.trim() : "";
    if (t.length < 8 || t.length > 4096 || /\s/.test(t))
      throw new SettingsError("That does not look like a Jira API token.");
    await jiraTokens.set(t);
    return { saved: true };
  },
  jiraClearToken: async () => {
    await jiraTokens.clear();
    return { saved: false };
  },
  /** Opens a Teams chat in the desktop app by its title. */
  openTeamsChat: async (title: string) => teams.openChat(title),
  mcpInfo: () => {
    const s = readSettings();
    const servers: McpServerInfo[] = [
      {
        id: "outlook",
        name: "Outlook (this PC)",
        description: "Reads and opens mail in your local classic Outlook.",
        enabled: s.mcp.outlook,
        tools: OUTLOOK_TOOLS,
      },
      {
        id: "teams",
        name: "Microsoft Teams (desktop app)",
        description: "Unread chats, read from the Teams app on this PC.",
        enabled: s.mcp.teams,
        tools: TEAMS_TOOLS,
      },
      {
        id: "jira",
        name: "Jira",
        description: "Open issues assigned to you.",
        enabled: s.mcp.jira,
        tools: JIRA_TOOLS,
      },
    ];
    return { built: existsSync(MCP_ENTRY), entry: MCP_ENTRY, servers, config: mcpConfig() };
  },
  mcpTest: () => probeMcp(),
  /** Connection health for each connected system, for the header panel. */
  mcpStatus: async (): Promise<{ supported: true; connections: McpConnection[] }> => {
    const s = readSettings();
    const t = s.teams.enabled
      ? await teams
          .status()
          .catch((e) => ({ ready: false, reason: e instanceof Error ? e.message : String(e) }))
      : undefined;
    const o = health.outlook;
    const outlook: McpConnection = {
      id: "outlook",
      name: "Outlook (this PC)",
      enabled: s.mcp.outlook,
      state: !s.mcp.outlook
        ? "disconnected"
        : o.ok === undefined
          ? "unknown"
          : o.ok
            ? "connected"
            : "error",
      detail: !s.mcp.outlook
        ? "Disconnected: tools are not offered to AI assistants."
        : o.ok === undefined
          ? "Not synced yet since the server started."
          : o.ok
            ? `Read ${o.count ?? 0} emails on the last sync.`
            : `Last sync failed: ${o.error}`,
      lastSyncAt: o.at,
      lastError: o.ok === false ? o.error : undefined,
      capabilities: [
        "Read recent and unread mail",
        "Search mail",
        "Open a mail in Outlook",
        "Mark mail as read",
      ],
      tools: OUTLOOK_TOOLS,
    };
    const tm = health.teams;
    const on = s.mcp.teams;
    const teamsConn: McpConnection = {
      id: "teams",
      name: "Microsoft Teams (desktop app)",
      enabled: on,
      state:
        !on || !s.teams.enabled || !t?.ready
          ? "disconnected"
          : tm.ok === false
            ? "error"
            : tm.ok
              ? "connected"
              : "unknown",
      detail: !on
        ? "Disconnected: tools are not offered to AI assistants."
        : !s.teams.enabled
          ? 'Off. Turn on "Include Teams in sync" in Settings.'
          : !t?.ready
            ? (t?.reason ?? "The Teams app is not ready.")
            : tm.ok === false
              ? `Last sync failed: ${tm.error}`
              : tm.ok
                ? `${tm.count ?? 0} chats with unread messages at the last sync.`
                : "Teams is open. Not synced yet.",
      lastSyncAt: tm.at,
      lastError: tm.ok === false ? tm.error : undefined,
      capabilities: [
        "Unread chats from the Teams app",
        "Open a chat in Teams",
        "No sign-in needed",
      ],
      tools: TEAMS_TOOLS,
    };
    const jh = health.jira;
    const js = s.jira.enabled ? await jira.status().catch(() => undefined) : undefined;
    const jiraConn: McpConnection = {
      id: "jira",
      name: "Jira",
      enabled: s.mcp.jira,
      state:
        !s.mcp.jira || !s.jira.enabled || !js?.ready
          ? "disconnected"
          : jh.ok === false
            ? "error"
            : jh.ok
              ? "connected"
              : "unknown",
      detail: !s.mcp.jira
        ? "Disconnected: tools are not offered to AI assistants."
        : !s.jira.enabled
          ? "Off. Turn on Include Jira in sync in Settings."
          : !js?.ready
            ? (js?.reason ?? "Jira is not set up.")
            : jh.ok === false
              ? `Last sync failed: ${jh.error}`
              : jh.ok
                ? `${jh.count ?? 0} open issues assigned to you at the last sync.`
                : "Set up. Not synced yet.",
      lastSyncAt: jh.at,
      lastError: jh.ok === false ? jh.error : undefined,
      capabilities: ["Issues assigned to you", "Open an issue in Jira", "Read-only"],
      tools: JIRA_TOOLS,
    };
    return { supported: true, connections: [outlook, teamsConn, jiraConn] };
  },
};

export type DevApi = typeof devApi;
