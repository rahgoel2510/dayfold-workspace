import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { normalizeJiraUrl } from "./jiraUrl.js";
import { SETTINGS_FILE } from "./paths.js";

/** Non-secret preferences shared by the app, the dev helper and the MCP server. */
export interface DayfoldSettings {
  profile: { displayName: string };
  outlook: { syncDays: number; autoSyncMinutes: number };
  teams: { enabled: boolean };
  /** The API token is not here: it is kept encrypted in its own file. */
  jira: { enabled: boolean; baseUrl: string; email: string };
  mcp: { outlook: boolean; teams: boolean; jira: boolean };
}

export const DEFAULT_SETTINGS: DayfoldSettings = {
  profile: { displayName: "" },
  outlook: { syncDays: 7, autoSyncMinutes: 15 },
  teams: { enabled: false },
  jira: { enabled: false, baseUrl: "", email: "" },
  mcp: { outlook: true, teams: true, jira: true },
};

const AUTO_SYNC = [0, 5, 15, 30, 60];

export class SettingsError extends Error {}

function merge(raw: unknown): DayfoldSettings {
  const r = (raw ?? {}) as Partial<DayfoldSettings>;
  return {
    profile: { ...DEFAULT_SETTINGS.profile, ...r.profile },
    outlook: { ...DEFAULT_SETTINGS.outlook, ...r.outlook },
    teams: { enabled: !!r.teams?.enabled },
    jira: { ...DEFAULT_SETTINGS.jira, ...r.jira },
    mcp: { ...DEFAULT_SETTINGS.mcp, ...r.mcp },
  };
}

export function validate(s: DayfoldSettings): DayfoldSettings {
  const name = String(s.profile.displayName ?? "").trim();
  if (name.length > 80) throw new SettingsError("Display name is too long.");
  const days = Number(s.outlook.syncDays);
  if (!Number.isInteger(days) || days < 1 || days > 30)
    throw new SettingsError("Sync range must be 1 to 30 days.");
  const auto = Number(s.outlook.autoSyncMinutes);
  if (!AUTO_SYNC.includes(auto)) throw new SettingsError("Unsupported auto-sync interval.");
  const email = String(s.jira.email ?? "").trim();
  if (email.length > 200 || /[s:]/.test(email)) throw new SettingsError("Jira email is not valid.");
  const rawUrl = String(s.jira.baseUrl ?? "").trim();
  const baseUrl = rawUrl ? normalizeJiraUrl(rawUrl) : "";
  return {
    profile: { displayName: name },
    outlook: { syncDays: days, autoSyncMinutes: auto },
    teams: { enabled: !!s.teams.enabled },
    jira: { enabled: !!s.jira.enabled, baseUrl, email },
    mcp: { outlook: !!s.mcp.outlook, teams: !!s.mcp.teams, jira: !!s.mcp.jira },
  };
}

export function readSettings(file = SETTINGS_FILE): DayfoldSettings {
  if (!existsSync(file)) return structuredClone(DEFAULT_SETTINGS);
  try {
    return merge(JSON.parse(readFileSync(file, "utf8")));
  } catch {
    return structuredClone(DEFAULT_SETTINGS);
  }
}

export function saveSettings(patch: unknown, file = SETTINGS_FILE): DayfoldSettings {
  const current = readSettings(file);
  const p = (patch ?? {}) as Partial<DayfoldSettings>;
  const next = validate(
    merge({
      profile: { ...current.profile, ...p.profile },
      outlook: { ...current.outlook, ...p.outlook },
      teams: { ...current.teams, ...p.teams },
      jira: { ...current.jira, ...p.jira },
      mcp: { ...current.mcp, ...p.mcp },
    }),
  );
  mkdirSync(path.dirname(file), { recursive: true });
  writeFileSync(file, JSON.stringify(next, null, 2), "utf8");
  return next;
}
