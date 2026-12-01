/**
 * Test-only entry: the real local server with a fake Outlook/Teams helper, so browser tests
 * can click Sync without a mailbox. Not used by `npm start`.
 *
 * Saving the display name "FAIL SYNC" makes the next sync fail, to test the error path.
 */
import { existsSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { createApp, type LocalApi } from "./app.js";

const here = path.dirname(fileURLToPath(import.meta.url));
const staticDir = path.resolve(here, "../../dist");
const port = Number(process.env.DAYFOLD_PORT ?? 4174);

// The web build may still be running when this starts; wait for it.
for (let i = 0; i < 240 && !existsSync(path.join(staticDir, "index.html")); i++) {
  await new Promise((r) => setTimeout(r, 500));
}

let settings = {
  profile: { displayName: "" },
  outlook: { syncDays: 7, autoSyncMinutes: 0 },
  teams: { enabled: false },
  jira: { enabled: false, baseUrl: "", email: "" },
  mcp: { outlook: true, teams: true, jira: true },
};
// The Jira token lives only here, like the real server keeps it out of settings.
let jiraToken: string | undefined;
let syncs = 0;
const now = () => Math.floor(Date.now() / 1000);
const mail = (id: string, subject: string, urgencyReason: string) => ({
  id,
  sourceApp: "outlook",
  senderName: "Fake Sender",
  subject,
  snippet: `${subject}: synced from the fake helper`,
  receivedAt: now() - 60,
  urgencyReason,
  isRead: false,
});
/** The scan makes a task like this for every mail that looks urgent or needs action. */
const task = (messageId: string, title: string, priority: string) => ({
  id: `task:${messageId}`,
  sourceMessageId: messageId,
  originType: "extracted",
  title,
  priority,
  isCompleted: false,
  durationMinutes: 30,
});

const api: LocalApi = {
  sync: async () => {
    syncs += 1;
    if (settings.profile.displayName === "FAIL SYNC") throw new Error("Outlook is not running.");
    return {
      // Stable ids, like real Outlook entry ids, so a second sync does not duplicate anything.
      urgentMessages: [mail("fake-urgent", "Fake urgent mail", "Urgent wording")],
      actionMessages: [mail("fake-action", "Please reply to the fake mail", "Asks for something")],
      fyiMessages: [mail("fake-bulk", "Fake newsletter", "Automated or bulk mail")],
      // Like the real Jira reader: issues assigned to you, opened in Jira by link.
      jiraPending:
        settings.jira.enabled && jiraToken
          ? [
              {
                id: "jira:ACME-1",
                sourceApp: "jira",
                channelOrFolder: "In Progress",
                deepLink: "https://acme.atlassian.net/browse/ACME-1",
                senderName: "ACME-1",
                subject: "ACME-1: Fix the fake login",
                snippet: "Bug · In Progress · High",
                receivedAt: now() - 300,
                urgencyReason: "High priority in Jira",
                isRead: false,
              },
            ]
          : [],
      // Like the real Teams reader: unread chats from the Teams app, opened through the app.
      teamsPending: settings.teams.enabled
        ? [
            {
              id: "teams:fake-chat",
              sourceApp: "teams",
              channelOrFolder: "Chat",
              deepLink: "teams-desktop:Fake Teams Chat",
              senderName: "Fake Teams Chat",
              subject: "Fake Teams Chat",
              snippet: "Unread in Teams",
              receivedAt: now() - 120,
              urgencyReason: "Waiting for your reply",
              isRead: false,
            },
          ]
        : [],
      actionItems: [
        task("fake-urgent", "Handle: Fake urgent mail", "urgent"),
        task("fake-action", "Reply to the fake mail", "high"),
        ...(settings.teams.enabled
          ? [task("teams:fake-chat", "Reply in Teams: Fake Teams Chat", "medium")]
          : []),
        ...(settings.jira.enabled && jiraToken
          ? [task("jira:ACME-1", "ACME-1: Fix the fake login", "high")]
          : []),
      ],
      thoughts: [],
      stats: {
        scanned: 3,
        unread: 3,
        read: 0,
        urgent: 1,
        action: 1,
        fyi: 1,
        days: 7,
        since: now() - 604800,
        generatedAt: now(),
      },
    };
  },
  openEmail: async () => ({ ok: true }),
  getSettings: () => settings,
  saveSettings: (patch) => {
    const p = patch as Partial<typeof settings>;
    settings = {
      ...settings,
      ...p,
      profile: { ...settings.profile, ...p.profile },
      teams: { ...settings.teams, ...p.teams },
      jira: { ...settings.jira, ...p.jira },
      mcp: { ...settings.mcp, ...p.mcp },
    };
    return settings;
  },
  teamsStatus: async () => ({
    supported: true,
    configured: true,
    enabled: settings.teams.enabled,
    signedIn: true,
  }),
  jiraStatus: async (check?: boolean) => {
    const configured = Boolean(settings.jira.baseUrl);
    const hasToken = jiraToken !== undefined;
    if (!configured)
      return {
        supported: true,
        enabled: settings.jira.enabled,
        configured,
        hasToken,
        ready: false,
        reason: "Add your Jira address in Settings.",
      };
    if (!hasToken)
      return {
        supported: true,
        enabled: settings.jira.enabled,
        configured,
        hasToken,
        ready: false,
        reason: "Add your Jira API token in Settings.",
      };
    if (check && jiraToken === "wrong-token-000")
      return {
        supported: true,
        enabled: settings.jira.enabled,
        configured,
        hasToken,
        ready: false,
        reason: "Jira rejected the sign-in. Check the email and API token.",
      };
    return {
      supported: true,
      enabled: settings.jira.enabled,
      configured,
      hasToken,
      ready: true,
      user: check ? "Fake User" : undefined,
    };
  },
  jiraSaveToken: async (token: unknown) => {
    if (typeof token !== "string" || token.trim().length < 8)
      throw new Error("That does not look like a Jira API token.");
    jiraToken = token.trim();
    return { saved: true };
  },
  jiraClearToken: async () => {
    jiraToken = undefined;
    return { saved: false };
  },
  openTeamsChat: async (title: string) => {
    if (title !== "Fake Teams Chat")
      throw new Error("That chat is not in the Teams list right now.");
    return { opened: true };
  },
  mcpInfo: () => ({ supported: true, built: true, entry: "fake", servers: [], config: {} }),
  mcpTest: async () => ({ ok: true, tools: [] }),
  mcpStatus: async () => ({
    supported: true,
    connections: [
      {
        id: "outlook",
        name: "Outlook (this PC)",
        enabled: settings.mcp.outlook,
        state: !settings.mcp.outlook ? "disconnected" : syncs > 0 ? "connected" : "unknown",
        detail:
          syncs > 0
            ? "Read 3 emails on the last sync."
            : "Not synced yet since the server started.",
        lastSyncAt: syncs > 0 ? now() : undefined,
        capabilities: ["Read recent and unread mail"],
        tools: ["list_unread_emails"],
      },
      {
        id: "teams",
        name: "Microsoft Teams",
        enabled: settings.mcp.teams,
        state: "disconnected",
        detail: "Not set up. Add a client id in Settings.",
        capabilities: ["Chats waiting for your reply"],
        tools: ["teams_pending_replies"],
      },
    ],
  }),
};

const app = createApp({ api, staticDir, port });
await app.listen({ host: "127.0.0.1", port });
console.log(`e2e server on http://localhost:${port}`);
