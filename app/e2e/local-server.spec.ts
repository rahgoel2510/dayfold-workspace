import { expect, nav, test } from "./fixtures";

// Runs against the real local server with a fake Outlook helper (see server/src/e2e-server.ts).
const API = "/__dayfold";
const H = { "X-Dayfold": "1", "Content-Type": "application/json" };

const inboxRow = (page: import("@playwright/test").Page, subject: string) =>
  page.getByRole("listitem").filter({ hasText: subject });

test.describe("local server", () => {
  // One shared fake helper whose settings the tests change, so run them one at a time.
  test.describe.configure({ mode: "serial" });

  test.beforeEach(async ({ request }) => {
    await request.post(`${API}/settings`, {
      headers: H,
      data: {
        profile: { displayName: "" },
        teams: { enabled: false },
        jira: { enabled: false, baseUrl: "", email: "" },
      },
    });
    await request.post(`${API}/jira/token/clear`, { headers: H, data: {} });
  });

  test("the page is marked as local and syncs on load, asking before it makes any task", async ({
    page,
  }) => {
    await page.goto("/");
    await expect(page.locator('meta[name="dayfold-local"]')).toHaveCount(1);
    await nav(page, /Inbox/);
    await expect(page.getByText(/2 messages need your call/)).toBeVisible();
    await expect(inboxRow(page, "Please reply to the fake mail")).toBeVisible();
    await expect(inboxRow(page, "Fake urgent mail")).toBeVisible();
    // Bulk mail is filed as informational, never turned into a task.
    await expect(page.getByText("Fake newsletter")).toHaveCount(0);
    // And nothing was added to the task list on its own.
    await nav(page, /Tasks/);
    await expect(page.getByText("Reply to the fake mail")).toHaveCount(0);
    await expect(page.getByText("Handle: Fake urgent mail")).toHaveCount(0);
  });

  test("Need my action makes the task, For awareness files it, and a second sync changes nothing", async ({
    page,
  }) => {
    await page.goto("/");
    await nav(page, /Inbox/);
    await inboxRow(page, "Please reply to the fake mail")
      .getByRole("button", { name: /^Need my action/ })
      .click();
    await inboxRow(page, "Fake urgent mail")
      .getByRole("button", { name: /^For awareness/ })
      .click();
    await expect(page.getByText(/Everything has your answer/)).toBeVisible();

    const sync = page
      .getByRole("navigation", { name: "Main" })
      .getByRole("button", { name: /Sync/ });
    await sync.click();
    await expect(sync).toContainText(/Sync now/);
    // The same mails come back from Outlook; nothing is asked twice or duplicated.
    await expect(page.getByText(/Everything has your answer/)).toBeVisible();

    await nav(page, /Tasks/);
    await expect(page.getByText("Reply to the fake mail")).toHaveCount(1);
    await expect(page.getByText("Handle: Fake urgent mail")).toHaveCount(0);

    await page.reload();
    await nav(page, /Tasks/);
    await expect(page.getByText("Reply to the fake mail")).toHaveCount(1);
  });

  test("a failed sync shows the reason instead of breaking the app", async ({
    page,
    request,
    errors,
  }) => {
    await request.post(`${API}/settings`, {
      headers: H,
      data: { profile: { displayName: "FAIL SYNC" } },
    });
    await page.goto("/");
    await expect(page.getByText(/Outlook sync failed: Outlook is not running/)).toBeVisible();
    // The browser logs the helper's deliberate 400; nothing else may be logged.
    errors.splice(0, errors.length, ...errors.filter((e) => !e.includes("status of 400")));
    await expect(page.getByRole("navigation", { name: "Main" })).toBeVisible();
  });

  test("Teams chats come from the Teams app, with no sign-in", async ({ page, request }) => {
    await request.post(`${API}/settings`, { headers: H, data: { teams: { enabled: true } } });
    await page.goto("/");
    await nav(page, /Inbox/);
    const row = inboxRow(page, "Fake Teams Chat");
    await expect(row).toBeVisible();
    await expect(row.getByText("Teams", { exact: true })).toBeVisible();
    await row.getByRole("button", { name: /Open in Teams/ }).click();
    await expect(page.getByText(/Could not open in Teams/)).toHaveCount(0);

    await page.getByTitle("Profile and settings").click();
    await page.getByRole("menuitem", { name: /settings/i }).click();
    const teams = page.getByRole("region", { name: "Microsoft Teams" });
    await expect(teams.getByText("Ready", { exact: true })).toBeVisible();
    await expect(teams.getByText(/client id|sign in with microsoft/i)).toHaveCount(0);
  });

  test("Jira issues come in once the address and a token are saved, and the token stays private", async ({
    page,
    request,
  }) => {
    const TOKEN = "test-token-value-0001";
    await page.goto("/");
    await page.getByTitle("Profile and settings").click();
    await page.getByRole("menuitem", { name: /settings/i }).click();
    const jira = page.getByRole("region", { name: "Jira" });
    await expect(jira.getByText("Add your Jira address in Settings.")).toBeVisible();

    await jira.getByLabel("Jira address").fill("https://acme.atlassian.net");
    await jira.getByLabel("Jira email").fill("me@acme.com");
    await jira.getByRole("button", { name: "Save address" }).click();
    await jira.getByRole("switch", { name: "Include Jira in sync" }).click();
    await jira.getByLabel("Jira API token").fill(TOKEN);
    await jira.getByRole("button", { name: "Save token" }).click();
    await expect(jira.getByLabel("Jira API token")).toHaveValue("");
    await jira.getByRole("button", { name: "Test connection" }).click();
    await expect(jira.getByText("Connected as Fake User")).toBeVisible();

    // The token is never in settings, and never on the page.
    const settingsText = await (await request.get(`${API}/settings`, { headers: H })).text();
    expect(settingsText).not.toContain(TOKEN);
    expect(await page.content()).not.toContain(TOKEN);

    await nav(page, /Inbox/);
    const sync = page
      .getByRole("navigation", { name: "Main" })
      .getByRole("button", { name: /Sync/ });
    await sync.click();
    await expect(sync).toContainText(/Sync now/);
    const row = inboxRow(page, "ACME-1: Fix the fake login");
    await expect(row).toBeVisible();
    await expect(row.getByText("Jira", { exact: true })).toBeVisible();
    await expect(row.getByRole("button", { name: "Open in Jira" })).toBeVisible();

    await row.getByRole("button", { name: /^Need my action/ }).click();
    await nav(page, /Tasks/);
    await expect(page.getByText("ACME-1: Fix the fake login")).toHaveCount(1);
  });

  test("a wrong Jira token shows Jira's reason, and a foreign page cannot save one", async ({
    page,
    request,
  }) => {
    await request.post(`${API}/settings`, {
      headers: H,
      data: {
        jira: { enabled: true, baseUrl: "https://acme.atlassian.net", email: "me@acme.com" },
      },
    });
    await request.post(`${API}/jira/token`, { headers: H, data: { token: "wrong-token-000" } });
    await page.goto("/");
    await page.getByTitle("Profile and settings").click();
    await page.getByRole("menuitem", { name: /settings/i }).click();
    const jira = page.getByRole("region", { name: "Jira" });
    await jira.getByRole("button", { name: "Test connection" }).click();
    await expect(jira.getByText(/Jira rejected the sign-in/)).toBeVisible();

    const foreign = await request.post(`${API}/jira/token`, {
      headers: { ...H, Origin: "https://evil.example" },
      data: { token: "stolen-token-0001" },
    });
    expect(foreign.status()).toBe(403);
    expect(
      (await request.post(`${API}/jira/token`, { data: { token: "no-header-0001" } })).status(),
    ).toBe(403);
  });

  test("Settings shows Teams as available, not as 'dev only'", async ({ page }) => {
    await page.goto("/");
    await page.getByTitle("Profile and settings").click();
    await page.getByRole("menuitem", { name: /settings/i }).click();
    await expect(page.getByText("Microsoft Teams").first()).toBeVisible();
    await expect(page.getByText(/needs the local Dayfold server/)).toHaveCount(0);
  });

  test("deep links, health check and security headers", async ({ page, request }) => {
    const deep = await page.goto("/some/deep/link");
    expect(deep?.status()).toBe(200);
    expect(deep?.headers()["content-security-policy"]).toContain("script-src 'self'");
    expect((await request.get("/healthz")).status()).toBe(200);
    expect((await request.get("/missing.js")).status()).toBe(404);
  });

  test("the API refuses requests without the header or from another origin", async ({
    request,
  }) => {
    expect((await request.get(`${API}/settings`)).status()).toBe(403);
    const foreign = await request.get(`${API}/settings`, {
      headers: { "X-Dayfold": "1", Origin: "https://evil.example" },
    });
    expect(foreign.status()).toBe(403);
    expect((await request.get(`${API}/settings`, { headers: { "X-Dayfold": "1" } })).status()).toBe(
      200,
    );
  });

  test("a page on another site cannot read the API from the browser", async ({ page, errors }) => {
    await page.goto("/");
    const result = await page.evaluate(async () => {
      try {
        const r = await fetch("http://127.0.0.1:4174/__dayfold/settings", {
          headers: { "X-Dayfold": "1" },
          mode: "cors",
        });
        return `status ${r.status}`;
      } catch (e) {
        return `blocked: ${(e as Error).name}`;
      }
    });
    // Different origin (127.0.0.1 vs localhost): the server must not send CORS approval.
    expect(result).toMatch(/blocked|status 403/);
    // The page's own policy refuses the connection, which the browser logs; nothing else may be.
    errors.splice(
      0,
      errors.length,
      ...errors.filter((e) => !e.includes("Content Security Policy")),
    );
  });

  test("the header shows Powered by MCP with live connection health", async ({ page }) => {
    await page.goto("/");
    const button = page.getByRole("button", { name: /^Powered by MCP/ });
    await expect(button).toBeVisible();
    await button.click();
    const dialog = page.getByRole("dialog", { name: /Powered by MCP/ });
    await expect(dialog.getByText("Outlook (this PC)")).toBeVisible();
    await expect(dialog.getByText("Microsoft Teams")).toBeVisible();
    await expect(dialog.getByText(/Last sync/).first()).toBeVisible();
    // Disconnect and reconnect Outlook; the status follows.
    await dialog.getByRole("button", { name: "Disconnect Outlook (this PC)" }).click();
    await expect(dialog.getByRole("button", { name: "Connect Outlook (this PC)" })).toBeVisible();
    await dialog.getByRole("button", { name: "Connect Outlook (this PC)" }).click();
    await expect(
      dialog.getByRole("button", { name: "Disconnect Outlook (this PC)" }),
    ).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(dialog).toHaveCount(0);
  });

  test("works across views once synced", async ({ page }) => {
    await page.goto("/");
    await nav(page, /Inbox/);
    await expect(inboxRow(page, "Please reply to the fake mail")).toBeVisible();
    for (const view of [/My Work/, /Inbox/, /Calendar/, /Reports/]) await nav(page, view);
  });
});
