import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { IntegrationsApi, PlanApi } from "../../api";
import { createDemoApi, isOpenableLink } from "../../api/demo";
import { createDesktopIntegrations } from "../../api/integrations";
import type { MessageDTO, PlanStateDTO } from "../../types";
import AppShell from "./AppShell";

const now = Math.floor(Date.now() / 1000);
const ISSUE_URL = "https://acme.atlassian.net/browse/ACME-1";

const jiraIssue: MessageDTO = {
  id: "jira:ACME-1",
  sourceApp: "jira",
  channelOrFolder: "In Progress",
  deepLink: ISSUE_URL,
  senderName: "ACME-1",
  subject: "ACME-1: Fix the login page",
  snippet: "Bug · In Progress · High",
  receivedAt: now - 300,
  urgencyReason: "High priority in Jira",
  isRead: false,
};

const synced = (): PlanStateDTO => ({
  urgentMessages: [],
  actionMessages: [],
  fyiMessages: [],
  teamsPending: [],
  jiraPending: [jiraIssue],
  actionItems: [
    {
      id: "task:jira:ACME-1",
      sourceMessageId: "jira:ACME-1",
      originType: "extracted",
      title: "ACME-1: Fix the login page",
      priority: "high",
      isCompleted: false,
    },
  ],
  thoughts: [],
  stats: {
    scanned: 0,
    unread: 0,
    read: 0,
    urgent: 0,
    action: 0,
    fyi: 0,
    days: 7,
    since: now - 604800,
    generatedAt: now,
    jira: 1,
  },
});

const openLink = vi.fn().mockResolvedValue(undefined);
const makeApi = (): PlanApi => ({
  ...createDemoApi(),
  canSync: false,
  getPlanState: async () => synced(),
  openLink,
});
const mount = (integrations: IntegrationsApi = createDesktopIntegrations()) =>
  render(<AppShell planApi={makeApi()} vault={null} integrations={integrations} />);

const nav = (name: RegExp) =>
  userEvent.click(
    within(screen.getByRole("navigation", { name: "Main" })).getByRole("button", { name }),
  );

beforeEach(() => {
  localStorage.clear();
  openLink.mockClear();
});

describe("Jira issues in the inbox", () => {
  it("waits to be filed, labelled as Jira, and makes no task by itself", async () => {
    mount();
    await screen.findByRole("table");
    expect(screen.queryByText("ACME-1: Fix the login page")).not.toBeInTheDocument();
    await nav(/Inbox/);
    const row = within((await screen.findByText("ACME-1: Fix the login page")).closest("li")!);
    expect(row.getByText("Jira", { exact: true })).toBeInTheDocument();
    expect(row.getByText(/Hint: High priority in Jira/)).toBeInTheDocument();
    expect(screen.getByText(/1 message needs your call/)).toBeInTheDocument();
  });

  it("Need my action puts the issue on your task list under its own title", async () => {
    mount();
    await screen.findByRole("table");
    await nav(/Inbox/);
    const row = within((await screen.findByText("ACME-1: Fix the login page")).closest("li")!);
    await userEvent.click(row.getByRole("button", { name: /^Need my action/ }));
    await nav(/Tasks/);
    expect(await screen.findByText("ACME-1: Fix the login page")).toBeInTheDocument();
    expect(screen.queryByText(/Reply to: ACME-1/)).not.toBeInTheDocument();
  });

  it("opens the issue in Jira from its link", async () => {
    mount();
    await screen.findByRole("table");
    await nav(/Inbox/);
    const row = within((await screen.findByText("ACME-1: Fix the login page")).closest("li")!);
    await userEvent.click(row.getByRole("button", { name: "Open in Jira" }));
    await waitFor(() => expect(openLink).toHaveBeenCalledWith(ISSUE_URL));
  });

  it("can be bulk-filed into a project like any other item", async () => {
    mount();
    await screen.findByRole("table");
    await nav(/Inbox/);
    await userEvent.click(
      await screen.findByRole("checkbox", { name: "Select: ACME-1: Fix the login page" }),
    );
    await userEvent.click(
      within(screen.getByRole("toolbar", { name: "Bulk actions" })).getByRole("button", {
        name: "My commitment (selected)",
      }),
    );
    expect(await screen.findByText("Filed 1 as My commitment.")).toBeInTheDocument();
  });
});

describe("only safe links can be opened", () => {
  it("allows Teams chats and Jira issue pages, nothing else", () => {
    for (const ok of [
      ISSUE_URL,
      "https://jira.acme.com/jira/browse/PROJ_X-123",
      "https://teams.microsoft.com/l/chat/0/0",
    ])
      expect(isOpenableLink(ok), ok).toBe(true);
    for (const bad of [
      "http://acme.atlassian.net/browse/ACME-1",
      "https://acme.atlassian.net/browse/acme-1",
      "https://acme.atlassian.net/browse/ACME-1?x=1",
      "https://acme.atlassian.net/secure/admin",
      "javascript:alert(1)",
      "file:///C:/Windows/System32/calc.exe",
    ])
      expect(isOpenableLink(bad), bad).toBe(false);
  });
});

describe("Jira settings", () => {
  const openSettings = async () => {
    await screen.findByRole("table");
    await userEvent.click(screen.getByTitle("Profile and settings"));
    await userEvent.click(screen.getByRole("menuitem", { name: /Settings/ }));
    return within(await screen.findByRole("region", { name: "Jira" }));
  };

  const integrationsWith = (over: Partial<IntegrationsApi> = {}) => {
    const base = createDesktopIntegrations();
    const status = {
      supported: true,
      enabled: true,
      configured: true,
      hasToken: false,
      ready: false,
      reason: "Add your Jira API token in Settings.",
    };
    return {
      ...base,
      jiraStatus: vi.fn().mockResolvedValue(status),
      jiraTest: vi
        .fn()
        .mockResolvedValue({ ...status, hasToken: true, ready: true, user: "Alex Kim" }),
      jiraSaveToken: vi.fn().mockResolvedValue(undefined),
      jiraClearToken: vi.fn().mockResolvedValue(undefined),
      ...over,
    } as IntegrationsApi;
  };

  it("saves the address and email, and turns Jira on", async () => {
    const integrations = integrationsWith();
    const save = vi.spyOn(integrations, "saveSettings");
    mount(integrations);
    const jira = await openSettings();
    await userEvent.click(jira.getByRole("switch", { name: "Include Jira in sync" }));
    expect(save).toHaveBeenCalledWith({ jira: { enabled: true } });
    await userEvent.type(jira.getByLabelText("Jira address"), "https://acme.atlassian.net");
    await userEvent.type(jira.getByLabelText("Jira email"), "me@acme.com");
    await userEvent.click(jira.getByRole("button", { name: "Save address" }));
    expect(save).toHaveBeenCalledWith({
      jira: { baseUrl: "https://acme.atlassian.net", email: "me@acme.com" },
    });
  });

  it("takes the token in a password field, saves it, and forgets it on the page", async () => {
    const integrations = integrationsWith();
    mount(integrations);
    const jira = await openSettings();
    const field = jira.getByLabelText("Jira API token") as HTMLInputElement;
    expect(field.type).toBe("password");
    expect(jira.getByRole("button", { name: "Save token" })).toBeDisabled();
    await userEvent.type(field, "test-token-value-0001");
    await userEvent.click(jira.getByRole("button", { name: "Save token" }));
    await waitFor(() =>
      expect(integrations.jiraSaveToken).toHaveBeenCalledWith("test-token-value-0001"),
    );
    await waitFor(() => expect(field.value).toBe(""));
    expect(document.body.textContent).not.toContain("test-token-value-0001");
  });

  it("tests the connection and shows who it is", async () => {
    mount(integrationsWith());
    const jira = await openSettings();
    expect(await jira.findByText("Add your Jira API token in Settings.")).toBeInTheDocument();
    await userEvent.click(jira.getByRole("switch", { name: "Include Jira in sync" }));
    await userEvent.click(jira.getByRole("button", { name: "Test connection" }));
    expect(await jira.findByText("Connected as Alex Kim")).toBeInTheDocument();
  });

  it("shows Jira's reason when the check fails, and can remove a saved token", async () => {
    const integrations = integrationsWith({
      jiraStatus: vi.fn().mockResolvedValue({
        supported: true,
        enabled: true,
        configured: true,
        hasToken: true,
        ready: false,
        reason: "Jira rejected the sign-in. Check the email and API token.",
      }),
    });
    mount(integrations);
    const jira = await openSettings();
    expect(await jira.findByText(/Jira rejected the sign-in/)).toBeInTheDocument();
    await userEvent.click(jira.getByRole("button", { name: "Remove token" }));
    expect(integrations.jiraClearToken).toHaveBeenCalled();
  });

  it("explains that the local server is needed when it is not there", async () => {
    mount(
      integrationsWith({
        jiraStatus: vi.fn().mockResolvedValue({
          supported: false,
          enabled: false,
          configured: false,
          hasToken: false,
          ready: false,
        }),
      }),
    );
    const jira = await openSettings();
    expect(await jira.findByText(/needs the local Dayfold server/)).toBeInTheDocument();
    expect(jira.queryByLabelText("Jira API token")).not.toBeInTheDocument();
  });
});
