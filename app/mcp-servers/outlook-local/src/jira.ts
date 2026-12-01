import type { TokenStore } from "./dpapi.js";
import type { DayfoldSettings } from "./settings.js";
import type { Priority } from "./triage.js";

/**
 * Jira, read-only: the issues assigned to the user that are not done.
 *
 *   Jira Cloud            address + email + API token  (Basic auth, REST v3)
 *   Jira Server / Data Center   address + personal access token, email left empty  (Bearer, REST v2)
 *
 * The token is only ever sent to the address the user saved. Redirects are refused so it can never be
 * forwarded elsewhere, and it never appears in an error message or a result.
 */
export class JiraError extends Error {}

export interface JiraIssue {
  key: string;
  summary: string;
  status: string;
  /** Jira's own grouping: "new", "indeterminate" (in progress) or "done". */
  statusCategory: string;
  issueType: string;
  priority?: string;
  /** YYYY-MM-DD */
  dueDate?: string;
  /** ISO 8601 */
  updated: string;
  url: string;
}

export interface JiraStatus {
  configured: boolean;
  hasToken: boolean;
  ready: boolean;
  reason?: string;
  user?: string;
}

export const MY_ISSUES_JQL =
  "assignee = currentUser() AND statusCategory != Done ORDER BY updated DESC";
const MAX_ISSUES = 50;
const MAX_BYTES = 4 * 1024 * 1024;
const TIMEOUT_MS = 20_000;
export const KEY = /^[A-Z][A-Z0-9_]*-\d+$/;

export function jiraPriority(name?: string): Priority {
  const n = (name ?? "").toLowerCase();
  if (/(highest|blocker|urgent)/.test(n)) return "urgent";
  if (/(high|critical|major)/.test(n)) return "high";
  if (/(low|minor|trivial)/.test(n)) return "low";
  return "medium";
}

type Fetch = typeof fetch;

export class JiraClient {
  constructor(
    private readonly settings: () => DayfoldSettings,
    private readonly tokens: TokenStore,
    private readonly fetchImpl: Fetch = fetch,
  ) {}

  private async creds() {
    const j = this.settings().jira;
    if (!j.baseUrl) throw new JiraError("Add your Jira address in Settings.");
    const token = await this.tokens.get().catch(() => {
      throw new JiraError("The saved token could not be read. Save it again.");
    });
    if (!token) throw new JiraError("Add your Jira API token in Settings.");
    const cloud = j.email !== "";
    const auth = cloud
      ? `Basic ${Buffer.from(`${j.email}:${token}`, "utf8").toString("base64")}`
      : `Bearer ${token}`;
    return { base: j.baseUrl, auth, api: cloud ? "3" : "2", cloud };
  }

  private async get<T>(pathAndQuery: string): Promise<T> {
    const c = await this.creds();
    let res: Response;
    try {
      res = await this.fetchImpl(`${c.base}${pathAndQuery.replace("{v}", c.api)}`, {
        headers: { Authorization: c.auth, Accept: "application/json", "User-Agent": "Dayfold" },
        redirect: "error",
        signal: AbortSignal.timeout(TIMEOUT_MS),
      });
    } catch (e) {
      const timedOut = e instanceof Error && (e.name === "TimeoutError" || e.name === "AbortError");
      throw new JiraError(
        timedOut
          ? "Jira did not answer in time."
          : "Could not reach Jira. Check the address and your network connection.",
      );
    }
    if (res.status === 401)
      throw new JiraError(
        c.cloud
          ? "Jira rejected the sign-in. Check the email and API token."
          : "Jira rejected the token. Check the personal access token.",
      );
    if (res.status === 403)
      throw new JiraError("Jira says this account may not read that. Ask your Jira admin.");
    if (res.status === 404)
      throw new JiraError("That address is not a Jira site. Check it in Settings.");
    if (!res.ok) throw new JiraError(`Jira returned an error (${res.status}).`);
    const text = await res.text();
    if (text.length > MAX_BYTES) throw new JiraError("Jira sent more data than expected.");
    try {
      return JSON.parse(text) as T;
    } catch {
      throw new JiraError("Jira did not return readable data. Is the address a Jira site?");
    }
  }

  /** Checks the saved address and token by asking Jira who they belong to. */
  async status(check = false): Promise<JiraStatus> {
    const j = this.settings().jira;
    const configured = Boolean(j.baseUrl);
    const hasToken = this.tokens.has();
    if (!configured)
      return { configured, hasToken, ready: false, reason: "Add your Jira address in Settings." };
    if (!hasToken)
      return { configured, hasToken, ready: false, reason: "Add your Jira API token in Settings." };
    if (!check) return { configured, hasToken, ready: true };
    try {
      const me = await this.get<{ displayName?: string; name?: string }>("/rest/api/{v}/myself");
      return { configured, hasToken, ready: true, user: me.displayName ?? me.name };
    } catch (e) {
      return {
        configured,
        hasToken,
        ready: false,
        reason: e instanceof Error ? e.message : String(e),
      };
    }
  }

  /** Open issues assigned to the user, most recently updated first. */
  async assigned(max = MAX_ISSUES): Promise<JiraIssue[]> {
    const c = await this.creds();
    const limit = Math.min(MAX_ISSUES, Math.max(1, Math.floor(max)));
    const fields = "summary,status,priority,duedate,updated,issuetype";
    const q = `jql=${encodeURIComponent(MY_ISSUES_JQL)}&fields=${fields}&maxResults=${limit}`;
    const data = await this.get<{ issues?: unknown }>(
      c.cloud ? `/rest/api/{v}/search/jql?${q}` : `/rest/api/{v}/search?${q}`,
    );
    const list = Array.isArray(data.issues) ? data.issues : [];
    const out: JiraIssue[] = [];
    for (const raw of list) {
      const i = raw as {
        key?: unknown;
        fields?: {
          summary?: unknown;
          status?: { name?: string; statusCategory?: { key?: string } };
          priority?: { name?: string } | null;
          duedate?: string | null;
          updated?: string;
          issuetype?: { name?: string };
        };
      };
      // Only well-formed keys are used, because the key becomes part of a link.
      if (typeof i.key !== "string" || !KEY.test(i.key)) continue;
      const f = i.fields ?? {};
      out.push({
        key: i.key,
        summary: typeof f.summary === "string" ? f.summary.slice(0, 300) : i.key,
        status: f.status?.name ?? "Unknown",
        statusCategory: f.status?.statusCategory?.key ?? "indeterminate",
        issueType: f.issuetype?.name ?? "Issue",
        priority: f.priority?.name ?? undefined,
        dueDate:
          typeof f.duedate === "string" && /^\d{4}-\d{2}-\d{2}$/.test(f.duedate)
            ? f.duedate
            : undefined,
        updated: typeof f.updated === "string" ? f.updated : new Date(0).toISOString(),
        url: `${c.base}/browse/${i.key}`,
      });
    }
    return out;
  }
}
