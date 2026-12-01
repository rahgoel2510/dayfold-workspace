import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { test } from "node:test";
import type { OutlookBackend } from "../backend.js";
import { FileTokenStore, type TokenStore } from "../dpapi.js";
import { JiraClient, JiraError, jiraPriority } from "../jira.js";
import { normalizeJiraUrl } from "../jiraUrl.js";
import {
  DEFAULT_SETTINGS,
  saveSettings,
  SettingsError,
  type DayfoldSettings,
} from "../settings.js";
import { addJiraToPlan, buildPlan } from "../triage.js";

// runScan writes plan.json, so point the data folder at a throwaway one before it is loaded.
process.env.DAYFOLD_DATA_DIR = mkdtempSync(path.join(tmpdir(), "dayfold-jira-"));
const { runScan } = await import("../scan.js");

const SECRET = "tok-SECRET-1234567890";
const memory = (token?: string): TokenStore => {
  let t = token;
  return {
    get: async () => t,
    set: async (v) => void (t = v),
    clear: async () => void (t = undefined),
    has: () => t !== undefined,
  };
};
const settingsWith = (jira: Partial<DayfoldSettings["jira"]>): DayfoldSettings => ({
  ...DEFAULT_SETTINGS,
  jira: { enabled: true, baseUrl: "https://acme.atlassian.net", email: "me@acme.com", ...jira },
});

interface Call {
  url: string;
  headers: Record<string, string>;
  redirect?: string;
}
const fakeFetch = (reply: () => Response | Promise<Response>, calls: Call[] = []): typeof fetch =>
  (async (url: string, init?: RequestInit) => {
    calls.push({
      url: String(url),
      headers: (init?.headers ?? {}) as Record<string, string>,
      redirect: init?.redirect,
    });
    return reply();
  }) as unknown as typeof fetch;
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });

const issue = (key: string, over: Record<string, unknown> = {}) => ({
  key,
  fields: {
    summary: `Summary of ${key}`,
    status: { name: "In Progress", statusCategory: { key: "indeterminate" } },
    priority: { name: "High" },
    duedate: "2026-12-05",
    updated: "2026-12-01T09:30:00.000+0000",
    issuetype: { name: "Bug" },
    ...over,
  },
});

// ---- the address ----

test("only a plain https Jira address is accepted", () => {
  assert.equal(normalizeJiraUrl("https://acme.atlassian.net/"), "https://acme.atlassian.net");
  assert.equal(normalizeJiraUrl("https://jira.acme.com/jira/"), "https://jira.acme.com/jira");
  for (const bad of [
    "http://acme.atlassian.net",
    "https://user:pass@acme.atlassian.net",
    "https://acme.atlassian.net/?x=1",
    "https://acme.atlassian.net/#top",
    "javascript:alert(1)",
    "acme",
    "",
    "https://intranet",
  ]) {
    assert.throws(() => normalizeJiraUrl(bad), /Jira|https|address|query|user/i, bad);
  }
});

test("settings keep a clean address and reject a bad email", () => {
  const dir = mkdtempSync(path.join(tmpdir(), "dayfold-"));
  const file = path.join(dir, "settings.json");
  try {
    const s = saveSettings(
      { jira: { enabled: true, baseUrl: "https://acme.atlassian.net///", email: " me@acme.com " } },
      file,
    );
    assert.deepEqual(s.jira, {
      enabled: true,
      baseUrl: "https://acme.atlassian.net",
      email: "me@acme.com",
    });
    assert.throws(() => saveSettings({ jira: { baseUrl: "http://acme.atlassian.net" } }, file));
    assert.throws(() => saveSettings({ jira: { email: "me:secret" } }, file), SettingsError);
    assert.equal(saveSettings({ jira: { baseUrl: "" } }, file).jira.baseUrl, "");
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

// ---- talking to Jira ----

test("Jira Cloud: basic auth with the email and token, the v3 search, no redirects", async () => {
  const calls: Call[] = [];
  const c = new JiraClient(
    () => settingsWith({}),
    memory(SECRET),
    fakeFetch(() => json({ issues: [issue("ACME-1")] }), calls),
  );
  const issues = await c.assigned();
  assert.equal(issues.length, 1);
  const call = calls[0]!;
  assert.ok(call.url.startsWith("https://acme.atlassian.net/rest/api/3/search/jql?"));
  assert.match(
    decodeURIComponent(call.url),
    /assignee = currentUser\(\) AND statusCategory != Done/,
  );
  assert.equal(
    call.headers.Authorization,
    `Basic ${Buffer.from(`me@acme.com:${SECRET}`).toString("base64")}`,
  );
  assert.equal(call.redirect, "error");
});

test("Jira Server / Data Center: a personal access token with the v2 search", async () => {
  const calls: Call[] = [];
  const c = new JiraClient(
    () => settingsWith({ email: "", baseUrl: "https://jira.acme.com/jira" }),
    memory(SECRET),
    fakeFetch(() => json({ issues: [] }), calls),
  );
  await c.assigned();
  assert.ok(calls[0]!.url.startsWith("https://jira.acme.com/jira/rest/api/2/search?"));
  assert.equal(calls[0]!.headers.Authorization, `Bearer ${SECRET}`);
});

test("issues are read into a clean shape, and bad keys or dates are dropped", async () => {
  const c = new JiraClient(
    () => settingsWith({}),
    memory(SECRET),
    fakeFetch(() =>
      json({
        issues: [
          issue("ACME-7", { priority: null, duedate: "not-a-date" }),
          issue("evil/../key"),
          issue("ACME-8", { summary: "x".repeat(900) }),
          { notAnIssue: true },
        ],
      }),
    ),
  );
  const got = await c.assigned();
  assert.deepEqual(
    got.map((i) => i.key),
    ["ACME-7", "ACME-8"],
  );
  assert.equal(got[0]!.priority, undefined);
  assert.equal(got[0]!.dueDate, undefined);
  assert.equal(got[0]!.url, "https://acme.atlassian.net/browse/ACME-7");
  assert.equal(got[1]!.summary.length, 300);
});

test("errors are plain words and never contain the token", async () => {
  const cases: [Response | Error, RegExp][] = [
    [json({}, 401), /rejected the sign-in/],
    [json({}, 403), /admin/],
    [json({}, 404), /not a Jira site/],
    [json({}, 500), /error \(500\)/],
    [new Response("<html>not json</html>", { status: 200 }), /readable data/],
    [new TypeError(`fetch failed for ${SECRET}`), /Could not reach Jira/],
    [Object.assign(new Error("slow"), { name: "TimeoutError" }), /did not answer in time/],
  ];
  for (const [reply, message] of cases) {
    const f: typeof fetch = (async () => {
      if (reply instanceof Error) throw reply;
      return reply.clone();
    }) as unknown as typeof fetch;
    const c = new JiraClient(() => settingsWith({}), memory(SECRET), f);
    await assert.rejects(
      c.assigned(),
      (e: Error) =>
        e instanceof JiraError && message.test(e.message) && !e.message.includes(SECRET),
    );
  }
});

test("status says what is missing, and checks the token only when asked", async () => {
  const calls: Call[] = [];
  const f = fakeFetch(() => json({ displayName: "Alex Kim" }), calls);
  const none = new JiraClient(() => settingsWith({ baseUrl: "" }), memory(SECRET), f);
  assert.match((await none.status()).reason ?? "", /address/);
  const noToken = new JiraClient(() => settingsWith({}), memory(undefined), f);
  assert.match((await noToken.status()).reason ?? "", /token/);
  const ok = new JiraClient(() => settingsWith({}), memory(SECRET), f);
  assert.deepEqual(await ok.status(), { configured: true, hasToken: true, ready: true });
  assert.equal(calls.length, 0);
  assert.equal((await ok.status(true)).user, "Alex Kim");
  const bad = new JiraClient(
    () => settingsWith({}),
    memory(SECRET),
    fakeFetch(() => json({}, 401)),
  );
  const s = await bad.status(true);
  assert.equal(s.ready, false);
  assert.match(s.reason ?? "", /rejected/);
});

test("priorities map from Jira's names", () => {
  assert.equal(jiraPriority("Highest"), "urgent");
  assert.equal(jiraPriority("Blocker"), "urgent");
  assert.equal(jiraPriority("High"), "high");
  assert.equal(jiraPriority("Medium"), "medium");
  assert.equal(jiraPriority("Lowest"), "low");
  assert.equal(jiraPriority(undefined), "medium");
});

// ---- into the plan ----

const sample = {
  key: "ACME-1",
  summary: "Fix login",
  status: "In Progress",
  statusCategory: "indeterminate",
  issueType: "Bug",
  priority: "Highest",
  dueDate: "2026-12-05",
  updated: "2026-12-01T09:30:00.000Z",
  url: "https://acme.atlassian.net/browse/ACME-1",
};

test("Jira issues wait in the inbox as items, with their priority and due date", () => {
  const plan = buildPlan([], 7);
  addJiraToPlan(plan, [sample, { ...sample, key: "ACME-2", priority: "Low", dueDate: undefined }]);
  assert.equal(plan.stats.jira, 2);
  assert.equal(plan.jiraPending.length, 2);
  const m = plan.jiraPending.find((x) => x.id === "jira:ACME-1")!;
  assert.equal(m.sourceApp, "jira");
  assert.equal(m.subject, "ACME-1: Fix login");
  assert.equal(m.deepLink, sample.url);
  assert.equal(m.urgencyReason, "Highest priority in Jira");
  const task = plan.actionItems.find((t) => t.id === "task:jira:ACME-1")!;
  assert.equal(task.priority, "urgent");
  assert.equal(task.sourceMessageId, "jira:ACME-1");
  assert.ok(task.dueDate && new Date(task.dueDate * 1000).getDate() === 5);
  // Urgent ones also show on the urgent rail; the low one does not.
  assert.deepEqual(
    plan.urgentMessages.map((x) => x.id),
    ["jira:ACME-1"],
  );
  assert.equal(plan.actionItems.find((t) => t.id === "task:jira:ACME-2")!.priority, "low");
});

const outlook = { listRecent: async () => [] } as unknown as OutlookBackend;

test("a scan adds Jira issues, reports why Jira was skipped, and leaves it alone when off", async () => {
  const ready = {
    status: async () => ({ configured: true, hasToken: true, ready: true }),
    assigned: async () => [sample],
  };
  const plan = await runScan(outlook, settingsWith({}), undefined, 7, ready);
  assert.equal(plan.stats.jira, 1);

  const notReady = {
    status: async () => ({
      configured: true,
      hasToken: false,
      ready: false,
      reason: "Add your Jira API token in Settings.",
    }),
    assigned: async () => [sample],
  };
  const skipped = await runScan(outlook, settingsWith({}), undefined, 7, notReady);
  assert.equal(skipped.stats.jiraError, "Add your Jira API token in Settings.");
  assert.equal(skipped.stats.jira, undefined);

  const broken = {
    status: async () => ({ configured: true, hasToken: true, ready: true }),
    assigned: async () => {
      throw new JiraError("Jira rejected the sign-in. Check the email and API token.");
    },
  };
  assert.match(
    (await runScan(outlook, settingsWith({}), undefined, 7, broken)).stats.jiraError ?? "",
    /rejected/,
  );

  let asked = false;
  const spy = {
    status: async () => ((asked = true), { configured: true, hasToken: true, ready: true }),
    assigned: async () => [],
  };
  await runScan(outlook, settingsWith({ enabled: false }), undefined, 7, spy);
  assert.equal(asked, false);
});

// ---- keeping the token ----

test("the token is stored encrypted, round-trips, and clears", async () => {
  const dir = mkdtempSync(path.join(tmpdir(), "dayfold-tok-"));
  const file = path.join(dir, "jira-token.bin");
  // A stand-in for DPAPI: reversible, but not plain text.
  const fakeRun = async (action: "protect" | "unprotect", data: string) =>
    action === "protect"
      ? Buffer.from(`ENC:${data}`).toString("base64")
      : Buffer.from(data, "base64").toString().replace(/^ENC:/, "");
  try {
    const store = new FileTokenStore(file, fakeRun);
    assert.equal(store.has(), false);
    assert.equal(await store.get(), undefined);
    await store.set(SECRET);
    assert.equal(store.has(), true);
    assert.ok(!readFileSync(file, "utf8").includes(SECRET));
    assert.equal(await store.get(), SECRET);
    await store.clear();
    assert.equal(store.has(), false);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
