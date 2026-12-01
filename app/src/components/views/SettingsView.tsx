import { AnimatePresence, motion } from "framer-motion";
import { useCallback, useEffect, useState, type ReactNode } from "react";
import type { DeepPartial, IntegrationsApi } from "../../api";
import logoFull from "../../assets/brand/logo-full-768.webp";
import { bouncy, fadeUp, stagger } from "../../lib/motion";
import { relativeTime } from "../../lib/plan";
import type { AppSettings, JiraStatus, McpInfo, TeamsStatus } from "../../types";
import { useCelebrate } from "../fx/Celebration";
import { usePlanner } from "../planner/PlannerContext";
import Icon from "../ui/Icon";

const errText = (e: unknown) => (e instanceof Error ? e.message : String(e));

const label = "block text-xs font-medium text-slate-600";
const field =
  "mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm outline-none transition focus:border-[#2F6FE6] focus:ring-2 focus:ring-[#2F6FE6]/20";
const primary =
  "rounded-lg bg-[#2F6FE6] px-3.5 py-2 text-sm font-semibold text-white hover:bg-[#1D4ED8] disabled:opacity-40";
const secondary =
  "rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-60";
const quiet = "rounded-lg px-2.5 py-1.5 text-xs font-medium text-slate-600 hover:bg-slate-100";

type Tone = "ok" | "warn" | "off";
const TONE: Record<Tone, string> = {
  ok: "bg-emerald-50 text-emerald-700 ring-emerald-200",
  warn: "bg-amber-50 text-amber-800 ring-amber-200",
  off: "bg-slate-100 text-slate-600 ring-slate-200",
};

function Badge({ tone, children }: { tone: Tone; children: ReactNode }) {
  return (
    <span
      className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-xs font-medium ring-1 ring-inset ${TONE[tone]}`}
    >
      <span
        aria-hidden
        className={`size-1.5 rounded-full ${tone === "ok" ? "bg-emerald-500" : tone === "warn" ? "bg-amber-500" : "bg-slate-400"}`}
      />
      {children}
    </span>
  );
}

/** One card per setting group: title, one line of help, a status badge and the main switch up top. */
function Panel({
  id,
  title,
  subtitle,
  badge,
  action,
  footer,
  children,
}: {
  id: string;
  title: string;
  subtitle: string;
  badge?: ReactNode;
  action?: ReactNode;
  footer?: ReactNode;
  children: ReactNode;
}) {
  return (
    <motion.section
      id={id}
      aria-label={title}
      variants={fadeUp}
      className="scroll-mt-4 overflow-hidden rounded-xl border border-slate-200 bg-white"
    >
      <header className="flex items-start justify-between gap-4 border-b border-slate-100 px-5 py-4">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2.5">
            <h2 className="text-[15px] font-semibold text-slate-900">{title}</h2>
            {badge}
          </div>
          <p className="mt-0.5 text-[13px] text-slate-500">{subtitle}</p>
        </div>
        {action && <div className="flex shrink-0 items-center gap-3">{action}</div>}
      </header>
      <div className="px-5 py-4">{children}</div>
      {footer && (
        <footer className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-100 bg-slate-50 px-5 py-3">
          {footer}
        </footer>
      )}
    </motion.section>
  );
}

function Group({
  title,
  subtitle,
  children,
}: {
  title: string;
  subtitle: string;
  children: ReactNode;
}) {
  return (
    <div>
      <div className="mb-3">
        <h2 className="text-xs font-semibold uppercase tracking-[0.1em] text-[#10214B]">{title}</h2>
        <p className="text-[13px] text-slate-500">{subtitle}</p>
      </div>
      <div className="grid gap-4">{children}</div>
    </div>
  );
}

function Toggle({
  checked,
  onChange,
  label: l,
}: {
  checked: boolean;
  onChange: (v: boolean) => void;
  label: string;
}) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={l}
      onClick={() => onChange(!checked)}
      className={`relative inline-flex h-6 w-11 shrink-0 items-center rounded-full transition-colors duration-200 ${checked ? "bg-[#2F6FE6]" : "bg-slate-300"}`}
    >
      <motion.span
        layout
        transition={bouncy}
        className={`absolute size-5 rounded-full bg-white shadow ${checked ? "right-0.5" : "left-0.5"}`}
      />
    </button>
  );
}

function CopyButton({ text, what }: { text: string; what: string }) {
  const [done, setDone] = useState(false);
  return (
    <button
      type="button"
      onClick={() =>
        void navigator.clipboard.writeText(text).then(() => {
          setDone(true);
          setTimeout(() => setDone(false), 1500);
        })
      }
      aria-label={`Copy ${what}`}
      className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-2.5 py-1 text-xs font-medium text-slate-600 hover:bg-slate-50"
    >
      <Icon
        name={done ? "check" : "copy"}
        className={`size-3.5 ${done ? "text-emerald-500" : ""}`}
      />
      {done ? "Copied" : "Copy"}
    </button>
  );
}

const NAV: { id: string; label: string; group?: string }[] = [
  { id: "profile", label: "Profile", group: "General" },
  { id: "outlook", label: "Outlook", group: "Connections" },
  { id: "teams", label: "Microsoft Teams" },
  { id: "jira", label: "Jira" },
  { id: "mcp", label: "MCP servers", group: "AI assistants" },
  { id: "about", label: "About", group: "Dayfold" },
];

export default function SettingsView({
  integrations,
  settings,
  onSaved,
}: {
  integrations: IntegrationsApi;
  settings: AppSettings;
  onSaved: (s: AppSettings) => void;
}) {
  const { ctl, nowSec } = usePlanner();
  const celebrate = useCelebrate();
  const [name, setName] = useState(settings.profile.displayName);
  const [teams, setTeams] = useState<TeamsStatus>();
  const [jira, setJira] = useState<JiraStatus>();
  const [jiraUrl, setJiraUrl] = useState(settings.jira.baseUrl);
  const [jiraEmail, setJiraEmail] = useState(settings.jira.email);
  const [jiraToken, setJiraToken] = useState("");
  const [jiraNote, setJiraNote] = useState<string>();
  const [mcp, setMcp] = useState<McpInfo>();
  const [openTools, setOpenTools] = useState<Set<string>>(new Set());
  const [probe, setProbe] = useState<
    { ok: boolean; tools: string[]; error?: string } | "running"
  >();
  const [error, setError] = useState<string>();

  const save = useCallback(
    async (patch: DeepPartial<AppSettings>, message = "Settings saved") => {
      try {
        const next = await integrations.saveSettings(patch);
        onSaved(next);
        setError(undefined);
        celebrate({ quiet: true, message });
        return next;
      } catch (e) {
        setError(errText(e));
        return undefined;
      }
    },
    [integrations, onSaved, celebrate],
  );

  const refreshTeams = useCallback(
    () =>
      integrations
        .teamsStatus()
        .then(setTeams)
        .catch((e) => setError(errText(e))),
    [integrations],
  );
  const refreshJira = useCallback(
    () =>
      integrations
        .jiraStatus()
        .then(setJira)
        .catch((e) => setError(errText(e))),
    [integrations],
  );
  const refreshMcp = useCallback(
    () =>
      integrations
        .mcpInfo()
        .then(setMcp)
        .catch((e) => setError(errText(e))),
    [integrations],
  );

  useEffect(() => {
    void refreshTeams();
    void refreshJira();
    void refreshMcp();
  }, [refreshTeams, refreshJira, refreshMcp]);

  const stats = ctl.model.plan.stats;
  const go = (id: string) =>
    document.getElementById(id)?.scrollIntoView({ behavior: "smooth", block: "start" });

  const serverNote = (what: string) => (
    <p className="rounded-lg bg-slate-50 px-3 py-2.5 text-sm text-slate-600">
      {what} needs the local Dayfold server on this PC. Start it with{" "}
      <code className="rounded bg-slate-200 px-1">dayfold up</code> or{" "}
      <code className="rounded bg-slate-200 px-1">npm start</code>.
    </p>
  );

  const teamsBadge = !settings.teams.enabled ? (
    <Badge tone="off">Off</Badge>
  ) : teams?.signedIn ? (
    <Badge tone="ok">Ready</Badge>
  ) : (
    <Badge tone="warn">Not ready</Badge>
  );
  const jiraBadge = !settings.jira.enabled ? (
    <Badge tone="off">Off</Badge>
  ) : jira?.ready ? (
    <Badge tone="ok">{jira.user ? `Connected as ${jira.user}` : "Connected"}</Badge>
  ) : (
    <Badge tone="warn">Needs setup</Badge>
  );

  return (
    <motion.div
      variants={stagger(0.05)}
      initial="hidden"
      animate="show"
      className="min-h-0 flex-1 overflow-y-auto overflow-x-hidden px-10 py-8"
    >
      <motion.div variants={fadeUp}>
        <h1 className="text-[26px] font-semibold tracking-tight text-[#10214B]">Settings</h1>
        <p className="mt-1 text-sm text-slate-500">
          Manage your profile, the systems Dayfold reads from, and AI assistant access.
        </p>
      </motion.div>

      <AnimatePresence>
        {error && (
          <motion.div
            role="alert"
            initial={{ opacity: 0, height: 0 }}
            animate={{ opacity: 1, height: "auto" }}
            exit={{ opacity: 0, height: 0 }}
            className="mt-4 max-w-5xl overflow-hidden rounded-lg border border-rose-200 bg-rose-50 text-sm text-rose-700"
          >
            <div className="flex items-center justify-between px-4 py-2.5">
              {error}
              <button onClick={() => setError(undefined)} aria-label="Dismiss error">
                ×
              </button>
            </div>
          </motion.div>
        )}
      </AnimatePresence>

      <div className="mt-6 flex max-w-5xl gap-10">
        <nav
          aria-label="Settings sections"
          className="sticky top-0 hidden h-fit w-44 shrink-0 lg:block"
        >
          <ul className="space-y-0.5 text-sm">
            {NAV.map((n) => (
              <li key={n.id}>
                {n.group && (
                  <p className="mb-1 mt-4 px-2.5 text-[11px] font-semibold uppercase tracking-[0.1em] text-slate-400 first:mt-0">
                    {n.group}
                  </p>
                )}
                <button
                  type="button"
                  onClick={() => go(n.id)}
                  className="w-full rounded-md px-2.5 py-1.5 text-left text-slate-700 hover:bg-slate-100"
                >
                  {n.label}
                </button>
              </li>
            ))}
          </ul>
        </nav>

        <div className="min-w-0 flex-1 space-y-8 pb-10">
          <Group title="General" subtitle="Personal preferences.">
            <Panel id="profile" title="Profile" subtitle="Shown in your greeting.">
              <div className="flex items-end gap-3">
                <label className="block flex-1">
                  <span className={label}>Display name</span>
                  <input
                    value={name}
                    maxLength={80}
                    onChange={(e) => setName(e.target.value)}
                    placeholder="Your name"
                    className={field}
                  />
                </label>
                <button
                  onClick={() => void save({ profile: { displayName: name } }, "Profile saved")}
                  className={primary}
                >
                  Save
                </button>
              </div>
            </Panel>
          </Group>

          <Group
            title="Connections"
            subtitle="Where Dayfold reads your work from. Everything stays on this PC."
          >
            <Panel
              id="outlook"
              title="Outlook (this PC)"
              subtitle="Classic Outlook on this computer. Each email links back to the original."
              badge={
                stats ? (
                  <Badge tone="ok">Synced {relativeTime(stats.generatedAt, nowSec)}</Badge>
                ) : (
                  <Badge tone="off">Not synced</Badge>
                )
              }
              action={<SyncNowButton compact />}
              footer={
                <p className="text-[13px] text-slate-600">
                  {stats ? (
                    <>
                      <b>{stats.scanned}</b> emails ({stats.unread} unread)
                      {stats.teams !== undefined && (
                        <>
                          {" · "}
                          <b>{stats.teams}</b> Teams chats
                        </>
                      )}
                      {stats.jira !== undefined && (
                        <>
                          {" · "}
                          <b>{stats.jira}</b> Jira issues
                        </>
                      )}{" "}
                      at the last sync.
                    </>
                  ) : (
                    "Nothing synced yet. Use Sync now."
                  )}
                </p>
              }
            >
              <div className="grid grid-cols-2 gap-4">
                <label className="block">
                  <span className={label}>Sync range</span>
                  <select
                    value={settings.outlook.syncDays}
                    onChange={(e) => void save({ outlook: { syncDays: Number(e.target.value) } })}
                    className={field}
                  >
                    {[1, 3, 7, 14, 30].map((d) => (
                      <option key={d} value={d}>
                        Last {d} {d === 1 ? "day" : "days"}
                      </option>
                    ))}
                  </select>
                </label>
                <label className="block">
                  <span className={label}>Automatic sync</span>
                  <select
                    value={settings.outlook.autoSyncMinutes}
                    onChange={(e) =>
                      void save({ outlook: { autoSyncMinutes: Number(e.target.value) } })
                    }
                    className={field}
                  >
                    <option value={0}>Off (manual only)</option>
                    {[5, 15, 30, 60].map((m) => (
                      <option key={m} value={m}>
                        Every {m} minutes
                      </option>
                    ))}
                  </select>
                </label>
              </div>
            </Panel>

            <Panel
              id="teams"
              title="Microsoft Teams"
              subtitle="Unread chats from the Teams app on this PC. No sign-in needed."
              badge={teams && !teams.supported ? undefined : teamsBadge}
              action={
                teams?.supported === false ? undefined : (
                  <Toggle
                    checked={settings.teams.enabled}
                    label="Include Teams in sync"
                    onChange={(v) =>
                      void save(
                        { teams: { enabled: v } },
                        v ? "Teams enabled" : "Teams disabled",
                      ).then(() => refreshTeams())
                    }
                  />
                )
              }
            >
              {teams && !teams.supported ? (
                serverNote("Reading Teams")
              ) : (
                <>
                  <div className="flex items-center justify-between gap-4">
                    <p className="text-sm text-slate-700">
                      {!settings.teams.enabled
                        ? "Turned off. Switch it on to add unread chats to your Inbox."
                        : teams?.signedIn
                          ? "Unread chats are added to your Inbox on each sync."
                          : (teams?.lastError ?? "Checking…")}
                    </p>
                    <button onClick={() => void refreshTeams()} className={secondary}>
                      Check again
                    </button>
                  </div>
                  <details className="mt-3 text-[13px] text-slate-500">
                    <summary className="cursor-pointer text-slate-600">
                      What Dayfold can see
                    </summary>
                    <p className="mt-2">
                      Who has unread messages and when, not what they say. Keep the Teams window
                      open on the Chat tab. Open a chat from Dayfold and it opens in Teams.
                    </p>
                  </details>
                </>
              )}
            </Panel>

            <Panel
              id="jira"
              title="Jira"
              subtitle="Open issues assigned to you. Read-only."
              badge={jira && !jira.supported ? undefined : jiraBadge}
              action={
                jira?.supported === false ? undefined : (
                  <Toggle
                    checked={settings.jira.enabled}
                    label="Include Jira in sync"
                    onChange={(v) =>
                      void save(
                        { jira: { enabled: v } },
                        v ? "Jira enabled" : "Jira disabled",
                      ).then(() => refreshJira())
                    }
                  />
                )
              }
              footer={
                jira && !jira.supported ? undefined : (
                  <>
                    <p className="text-[13px] text-slate-600">
                      {jiraNote ??
                        (jira?.ready
                          ? "Assigned issues are added to your Inbox on each sync."
                          : (jira?.reason ?? "Checking…"))}
                    </p>
                    <div className="flex gap-2">
                      {jira?.hasToken && (
                        <button
                          onClick={() =>
                            void integrations
                              .jiraClearToken()
                              .then(() => refreshJira())
                              .catch((e) => setError(errText(e)))
                          }
                          className={quiet}
                        >
                          Remove token
                        </button>
                      )}
                      <button
                        onClick={() => {
                          setJiraNote("Checking with Jira…");
                          void integrations
                            .jiraTest()
                            .then((r) => {
                              setJira(r);
                              setJiraNote(undefined);
                            })
                            .catch((e) => setJiraNote(errText(e)));
                        }}
                        className={secondary}
                      >
                        Test connection
                      </button>
                    </div>
                  </>
                )
              }
            >
              {jira && !jira.supported ? (
                serverNote("Reading Jira")
              ) : (
                <>
                  <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
                    <label className="block">
                      <span className={label}>Jira address</span>
                      <input
                        value={jiraUrl}
                        onChange={(e) => setJiraUrl(e.target.value)}
                        placeholder="https://yourcompany.atlassian.net"
                        aria-label="Jira address"
                        className={field}
                      />
                    </label>
                    <label className="block">
                      <span className={label}>Email (Jira Cloud)</span>
                      <input
                        value={jiraEmail}
                        onChange={(e) => setJiraEmail(e.target.value)}
                        placeholder="Empty for Server or Data Center"
                        aria-label="Jira email"
                        className={field}
                      />
                    </label>
                  </div>
                  <div className="mt-3 flex justify-end">
                    <button
                      onClick={() =>
                        void save(
                          { jira: { baseUrl: jiraUrl, email: jiraEmail } },
                          "Jira address saved",
                        ).then((next) => {
                          if (next) {
                            setJiraUrl(next.jira.baseUrl);
                            setJiraEmail(next.jira.email);
                          }
                          return refreshJira();
                        })
                      }
                      className={secondary}
                    >
                      Save address
                    </button>
                  </div>

                  <form
                    className="mt-4 border-t border-slate-100 pt-4"
                    onSubmit={(e) => {
                      e.preventDefault();
                      const value = jiraToken;
                      void integrations
                        .jiraSaveToken(value)
                        .then(() => {
                          setJiraToken("");
                          setJiraNote(undefined);
                          setError(undefined);
                          celebrate({ quiet: true, message: "Jira token saved" });
                          return refreshJira();
                        })
                        .catch((err) => setError(errText(err)));
                    }}
                  >
                    <label className="block">
                      <span className={label}>API token</span>
                      <div className="mt-1 flex gap-2">
                        <input
                          type="password"
                          value={jiraToken}
                          onChange={(e) => setJiraToken(e.target.value)}
                          autoComplete="off"
                          spellCheck={false}
                          placeholder={
                            jira?.hasToken
                              ? "A token is saved. Paste a new one to replace it."
                              : "Paste your Jira API token"
                          }
                          aria-label="Jira API token"
                          className={`${field} mt-0 flex-1 font-mono text-[13px]`}
                        />
                        <button
                          type="submit"
                          disabled={jiraToken.trim().length < 8}
                          className={primary}
                        >
                          Save token
                        </button>
                      </div>
                    </label>
                    <p className="mt-2 text-xs text-slate-500">
                      Stored encrypted for your Windows user on this PC, sent only to your Jira
                      address, and never shown again.
                    </p>
                  </form>

                  <details className="mt-3 text-[13px] text-slate-500">
                    <summary className="cursor-pointer text-slate-600">How to get a token</summary>
                    <ol className="mt-2 list-decimal space-y-1 pl-5">
                      <li>
                        Jira Cloud: id.atlassian.com, Security, API tokens. Use your Atlassian email
                        above.
                      </li>
                      <li>
                        Jira Server or Data Center: your profile, Personal Access Tokens. Leave the
                        email empty.
                      </li>
                      <li>Paste it above, press Save token, then Test connection.</li>
                    </ol>
                  </details>
                </>
              )}
            </Panel>
          </Group>

          <Group
            title="AI assistants"
            subtitle="Let tools such as Kiro and Claude call Dayfold on this PC."
          >
            <Panel
              id="mcp"
              title="MCP servers"
              subtitle="The tools each connection offers to your AI assistants."
              footer={
                mcp?.supported ? (
                  <>
                    <p role="status" className="text-[13px] text-slate-600">
                      {probe === "running"
                        ? "Starting the server and listing its tools…"
                        : probe
                          ? probe.ok
                            ? `Working: ${probe.tools.length} tools answered.`
                            : probe.error
                          : mcp.built
                            ? "Run a live check that starts the server and lists its tools."
                            : "The MCP server is not built yet."}
                    </p>
                    <button
                      disabled={probe === "running"}
                      onClick={() => {
                        setProbe("running");
                        void integrations
                          .mcpTest()
                          .then((r) => {
                            setProbe(r);
                            if (r.ok) celebrate({ message: "MCP server is working" });
                          })
                          .catch((e) => setProbe({ ok: false, tools: [], error: errText(e) }));
                      }}
                      className={secondary}
                    >
                      Test connection
                    </button>
                  </>
                ) : undefined
              }
            >
              {mcp && !mcp.supported ? (
                serverNote("MCP management")
              ) : !mcp ? (
                <div className="h-24 animate-pulse rounded-lg bg-slate-50" />
              ) : (
                <>
                  <ul className="divide-y divide-slate-100 rounded-lg border border-slate-200">
                    {mcp.servers.map((s) => {
                      const expanded = openTools.has(s.id);
                      return (
                        <li key={s.id} className="px-4 py-3">
                          <div className="flex items-center gap-3">
                            <div className="min-w-0 flex-1">
                              <p className="text-sm font-medium text-slate-900">{s.name}</p>
                              <p className="text-xs text-slate-500">{s.description}</p>
                            </div>
                            <button
                              type="button"
                              aria-expanded={expanded}
                              aria-label={`${expanded ? "Hide" : "Show"} ${s.name} tools`}
                              onClick={() =>
                                setOpenTools((prev) => {
                                  const next = new Set(prev);
                                  if (next.has(s.id)) next.delete(s.id);
                                  else next.add(s.id);
                                  return next;
                                })
                              }
                              className={quiet}
                            >
                              {s.tools.length} tools {expanded ? "▴" : "▾"}
                            </button>
                            <Toggle
                              checked={s.enabled}
                              label={`Expose ${s.name} tools`}
                              onChange={(v) =>
                                void save(
                                  { mcp: { [s.id]: v } },
                                  v ? `${s.name} tools on` : `${s.name} tools off`,
                                ).then(() => refreshMcp())
                              }
                            />
                          </div>
                          {expanded && (
                            <div className="mt-2.5 flex flex-wrap gap-1.5">
                              {s.tools.map((t) => (
                                <span
                                  key={t}
                                  className={`rounded-md px-2 py-0.5 font-mono text-[11px] ${s.enabled ? "bg-[#4F8CFF]/10 text-[#1D4ED8]" : "bg-slate-100 text-slate-400 line-through"}`}
                                >
                                  {t}
                                </span>
                              ))}
                            </div>
                          )}
                        </li>
                      );
                    })}
                  </ul>

                  <details className="mt-4 text-[13px] text-slate-500">
                    <summary className="cursor-pointer text-slate-600">
                      Client configuration (Kiro, Claude)
                    </summary>
                    <div className="mt-2 flex items-center justify-between">
                      <p>
                        Paste into{" "}
                        <code className="rounded bg-slate-100 px-1">.kiro/settings/mcp.json</code>{" "}
                        or your assistant's MCP settings.
                      </p>
                      <CopyButton
                        text={JSON.stringify(mcp.config, null, 2)}
                        what="MCP configuration"
                      />
                    </div>
                    <pre className="mt-2 max-h-56 overflow-auto rounded-lg bg-[#10214B] p-4 font-mono text-[12px] leading-relaxed text-[#E9F0FF]">
                      {JSON.stringify(mcp.config, null, 2)}
                    </pre>
                  </details>
                </>
              )}
            </Panel>
          </Group>

          <Group title="Dayfold" subtitle="Version and shortcuts.">
            <Panel id="about" title="About Dayfold" subtitle="Privacy-first daily planner.">
              <div className="flex items-center gap-4">
                <img src={logoFull} alt="Dayfold logo" className="size-14 rounded-xl" />
                <div className="text-sm text-slate-600">
                  <p className="font-medium text-slate-900">Dayfold 0.1.0</p>
                  <p>
                    Your mail, chats and issues are triaged on this PC. Shortcuts: Ctrl+K search · N
                    new task · M T C I P R V switch views · , settings
                  </p>
                </div>
              </div>
            </Panel>
          </Group>
        </div>
      </div>
    </motion.div>
  );
}

/** Manual sync, always available (it only waits while a sync is already running). */
export function SyncNowButton({ compact = false }: { compact?: boolean }) {
  const { ctl } = usePlanner();
  const syncing = ctl.model.syncing;
  return (
    <button
      onClick={() => void ctl.sync()}
      disabled={syncing}
      title={
        ctl.canSync
          ? "Sync Outlook, Teams and Jira now"
          : "Start Dayfold with npm start (or use the desktop app) to sync"
      }
      className={`inline-flex items-center gap-2 rounded-lg bg-[#2F6FE6] font-semibold text-white transition-colors duration-200 hover:bg-[#1D4ED8] disabled:cursor-wait ${compact ? "px-3 py-1.5 text-xs" : "px-4 py-2 text-sm"}`}
    >
      <motion.span
        animate={syncing ? { rotate: 360 } : { rotate: 0 }}
        transition={syncing ? { repeat: Infinity, duration: 1, ease: "linear" } : { duration: 0 }}
        className="inline-flex"
      >
        <Icon name="refresh" className="size-4" />
      </motion.span>
      {syncing ? "Syncing…" : "Sync now"}
    </button>
  );
}
