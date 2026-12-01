import type { DeepPartial, IntegrationsApi } from ".";
import type { AppSettings, JiraStatus, McpInfo, McpStatus } from "../types";
import { devAvailable, devCall } from "./dev";

export const DEFAULT_SETTINGS: AppSettings = {
  profile: { displayName: "" },
  outlook: { syncDays: 7, autoSyncMinutes: 15 },
  teams: { enabled: false },
  jira: { enabled: false, baseUrl: "", email: "" },
  mcp: { outlook: true, teams: true, jira: true },
};

const KEY = "dayfold.settings";

export function mergeSettings(base: AppSettings, patch: DeepPartial<AppSettings>): AppSettings {
  return {
    profile: { ...base.profile, ...patch.profile },
    outlook: { ...base.outlook, ...patch.outlook },
    teams: { ...base.teams, ...patch.teams },
    jira: { ...base.jira, ...patch.jira },
    mcp: { ...base.mcp, ...patch.mcp },
  };
}

function readLocal(): AppSettings {
  try {
    return mergeSettings(DEFAULT_SETTINGS, JSON.parse(localStorage.getItem(KEY) ?? "{}"));
  } catch {
    return DEFAULT_SETTINGS;
  }
}

const unsupported = (what: string) => () =>
  Promise.reject(new Error(`${what} is not available here yet.`));

/** Browser preview: the local helper in the dev server does the work. */
export function createDevIntegrations(): IntegrationsApi {
  if (!devAvailable()) return createDesktopIntegrations();
  return {
    getSettings: () => devCall<AppSettings>("/settings"),
    saveSettings: (patch) => devCall<AppSettings>("/settings", patch),
    teamsStatus: () => devCall("/teams/status"),
    mcpInfo: async () => ({ ...(await devCall<McpInfo>("/mcp")), supported: true }),
    mcpTest: () => devCall("/mcp/test", {}),
    mcpStatus: () => devCall<McpStatus>("/mcp/status"),
    jiraStatus: () => devCall<JiraStatus>("/jira/status"),
    jiraTest: () => devCall<JiraStatus>("/jira/test", {}),
    jiraSaveToken: async (token) => void (await devCall("/jira/token", { token })),
    jiraClearToken: async () => void (await devCall("/jira/token/clear", {})),
  };
}

/**
 * Desktop app and deployed browser build: preferences are local; Teams and MCP
 * management need the Node helper that only runs with `npm run dev`.
 */
export function createDesktopIntegrations(): IntegrationsApi {
  return {
    getSettings: async () => readLocal(),
    saveSettings: async (patch) => {
      const next = mergeSettings(readLocal(), patch);
      localStorage.setItem(KEY, JSON.stringify(next));
      return next;
    },
    teamsStatus: async () => ({
      supported: false,
      configured: false,
      enabled: false,
      signedIn: false,
    }),
    mcpInfo: async () => ({ supported: false, built: false, entry: "", servers: [], config: {} }),
    mcpTest: unsupported("MCP testing"),
    mcpStatus: async () => ({ supported: false, connections: [] }),
    jiraStatus: async () => ({
      supported: false,
      enabled: false,
      configured: false,
      hasToken: false,
      ready: false,
    }),
    jiraTest: unsupported("Jira"),
    jiraSaveToken: unsupported("Jira"),
    jiraClearToken: unsupported("Jira"),
  };
}
