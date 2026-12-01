import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { IntegrationsApi, PlanApi, VaultApi } from "../../api";
import { DEFAULT_SETTINGS } from "../../api/integrations";
import type { PlanStateDTO, VaultStatus } from "../../types";
import AppShell from "./AppShell";

const now = Math.floor(Date.now() / 1000);

const plan = (): PlanStateDTO => ({
  urgentMessages: [
    {
      id: "m1",
      sourceApp: "outlook",
      senderName: "Priya Nair",
      subject: "Sign-off",
      snippet: "please",
      receivedAt: now - 60,
      isRead: false,
    },
  ],
  actionItems: [
    {
      id: "a1",
      originType: "extracted",
      title: "Reply to legal",
      priority: "urgent",
      isCompleted: false,
      sourceMessageId: "m1",
      durationMinutes: 30,
    },
    {
      id: "a2",
      originType: "extracted",
      title: "Old report",
      priority: "low",
      isCompleted: true,
      durationMinutes: 60,
    },
  ],
  thoughts: [
    {
      id: "t1",
      originType: "thought",
      title: "Book venue",
      priority: "medium",
      isCompleted: false,
      durationMinutes: 45,
    },
  ],
  fyiMessages: [],
});

function fakeApi(overrides: Partial<PlanApi> = {}): PlanApi {
  return {
    canSync: false,
    getPlanState: vi.fn().mockResolvedValue(plan()),
    syncOutlook: vi.fn().mockResolvedValue(plan()),
    clearMessage: vi.fn().mockResolvedValue(undefined),
    deferMessage: vi.fn().mockResolvedValue(undefined),
    createActionItem: vi.fn().mockResolvedValue({}),
    updateActionItem: vi.fn().mockResolvedValue({}),
    deleteActionItem: vi.fn().mockResolvedValue(undefined),
    toggleActionItem: vi.fn().mockResolvedValue({}),
    openInOutlook: vi.fn().mockResolvedValue(undefined),
    openLink: vi.fn().mockResolvedValue(undefined),
    ...overrides,
  };
}

function fakeIntegrations(overrides: Partial<IntegrationsApi> = {}): IntegrationsApi {
  return {
    getSettings: vi.fn().mockResolvedValue(DEFAULT_SETTINGS),
    saveSettings: vi.fn().mockImplementation(async (p) => ({
      ...DEFAULT_SETTINGS,
      ...p,
      teams: { ...DEFAULT_SETTINGS.teams, ...p.teams },
      jira: { ...DEFAULT_SETTINGS.jira, ...p.jira },
      mcp: { ...DEFAULT_SETTINGS.mcp, ...p.mcp },
    })),
    teamsStatus: vi
      .fn()
      .mockResolvedValue({ supported: true, configured: false, enabled: false, signedIn: false }),
    mcpInfo: vi.fn().mockResolvedValue({
      supported: true,
      built: true,
      entry: "C:/dayfold/build/index.js",
      servers: [
        {
          id: "outlook",
          name: "Outlook (this PC)",
          description: "Local Outlook",
          enabled: true,
          tools: ["list_recent_emails", "open_email"],
        },
        {
          id: "teams",
          name: "Microsoft Teams",
          description: "Graph",
          enabled: true,
          tools: ["teams_pending_replies"],
        },
      ],
      config: { mcpServers: { dayfold: { command: "node" } } },
    }),
    mcpTest: vi.fn().mockResolvedValue({
      ok: true,
      tools: ["list_recent_emails", "open_email", "teams_pending_replies"],
    }),
    mcpStatus: vi.fn().mockResolvedValue({ supported: false, connections: [] }),
    jiraStatus: vi.fn().mockResolvedValue({
      supported: true,
      enabled: false,
      configured: false,
      hasToken: false,
      ready: false,
      reason: "Add your Jira address in Settings.",
    }),
    jiraTest: vi.fn().mockResolvedValue({
      supported: true,
      enabled: true,
      configured: true,
      hasToken: true,
      ready: true,
      user: "Test User",
    }),
    jiraSaveToken: vi.fn().mockResolvedValue(undefined),
    jiraClearToken: vi.fn().mockResolvedValue(undefined),
    ...overrides,
  };
}

const status = (over: Partial<VaultStatus> = {}): VaultStatus => ({
  initialized: true,
  unlocked: false,
  usingTestCredentials: true,
  autoLockSeconds: 60,
  minPasswordChars: 8,
  ...over,
});

function fakeVault(overrides: Partial<VaultApi> = {}): VaultApi {
  return {
    status: vi.fn().mockResolvedValue(status()),
    setup: vi.fn(),
    unlock: vi.fn().mockResolvedValue(status({ unlocked: true })),
    lock: vi.fn().mockResolvedValue(undefined),
    touch: vi.fn().mockResolvedValue(undefined),
    changeCredentials: vi.fn(),
    list: vi
      .fn()
      .mockResolvedValue([
        { id: "v1", title: "Bank", username: "me", url: "", hasNotes: false, updatedAt: now },
      ]),
    get: vi.fn().mockResolvedValue({
      id: "v1",
      title: "Bank",
      username: "me",
      password: "s3cret",
      url: "",
      notes: "",
      updatedAt: now,
    }),
    save: vi.fn(),
    remove: vi.fn(),
    onLocked: () => () => undefined,
    ...overrides,
  };
}

beforeEach(() => localStorage.clear());

const nav = (name: RegExp) =>
  userEvent.click(
    within(screen.getByRole("navigation", { name: "Main" })).getByRole("button", { name }),
  );

describe("Tasks (default view)", () => {
  it("shows open tasks in the table with status, priority and estimate", async () => {
    render(<AppShell planApi={fakeApi()} vault={null} integrations={fakeIntegrations()} />);
    const table = await screen.findByRole("table");
    const rows = within(table).getAllByRole("row");
    expect(rows).toHaveLength(3); // header + 2 open tasks
    const legal = within(table).getByText("Reply to legal").closest("tr")!;
    expect(within(legal).getByText("Urgent")).toBeInTheDocument();
    expect(within(legal).getByText("To do")).toBeInTheDocument();
    expect(within(legal).getByText("30m")).toBeInTheDocument();
    expect(screen.queryByText("Old report")).not.toBeInTheDocument();
  });

  it("filters with quick filters and can include completed tasks", async () => {
    render(<AppShell planApi={fakeApi()} vault={null} integrations={fakeIntegrations()} />);
    await screen.findByRole("table");
    await userEvent.click(screen.getByRole("button", { name: "From mail" }));
    expect(screen.queryByText("Book venue")).not.toBeInTheDocument();
    expect(screen.getByText("Reply to legal")).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "All tasks" }));
    await userEvent.click(screen.getByLabelText("Show completed"));
    expect(screen.getByText("Old report")).toBeInTheDocument();
  });

  it("switches to Kanban with four status columns", async () => {
    render(<AppShell planApi={fakeApi()} vault={null} integrations={fakeIntegrations()} />);
    await screen.findByRole("table");
    await userEvent.click(screen.getByRole("radio", { name: /Kanban/ }));
    for (const col of ["To do", "Scheduled", "In progress", "Done"]) {
      expect(screen.getByRole("region", { name: col })).toBeInTheDocument();
    }
    expect(
      within(screen.getByRole("region", { name: "Done" })).getByText("Old report"),
    ).toBeInTheDocument();
  });

  it("opens task details from a row and saves a priority change", async () => {
    const api = fakeApi();
    render(<AppShell planApi={api} vault={null} integrations={fakeIntegrations()} />);
    await userEvent.click(await screen.findByText("Reply to legal"));
    const panel = screen.getByRole("complementary", { name: "Task details" });
    await userEvent.click(within(panel).getByRole("button", { name: /Low/ }));
    expect(api.updateActionItem).toHaveBeenCalledWith(
      "a1",
      expect.objectContaining({ priority: "low" }),
    );
  });

  it("creates a task from the New Task button", async () => {
    const api = fakeApi();
    render(<AppShell planApi={api} vault={null} integrations={fakeIntegrations()} />);
    await screen.findByRole("table");
    await userEvent.click(screen.getByRole("button", { name: /New Task/ }));
    const dialog = screen.getByRole("dialog", { name: "New task" });
    await userEvent.type(within(dialog).getByLabelText("Task title"), "Prepare deck !high 90m");
    await userEvent.click(within(dialog).getByRole("button", { name: "Create task" }));
    expect(api.createActionItem).toHaveBeenCalledWith(
      expect.objectContaining({ title: "Prepare deck", priority: "high", durationMinutes: 90 }),
    );
    expect(await screen.findAllByText("Prepare deck")).not.toHaveLength(0);
  });
});

describe("Navigation", () => {
  it("marks the active item and opens My Work with the planner", async () => {
    render(<AppShell planApi={fakeApi()} vault={null} integrations={fakeIntegrations()} />);
    await screen.findByRole("table");
    await nav(/My Work/);
    expect(
      within(screen.getByRole("navigation", { name: "Main" })).getByRole("button", {
        name: /My Work/,
      }),
    ).toHaveAttribute("aria-current", "page");
    expect(screen.getByRole("region", { name: "Waiting list" })).toBeInTheDocument();
    expect(screen.getByRole("group", { name: "Day schedule" })).toBeInTheDocument();
  });

  it("clearing urgent mail files it as informational instead of losing it", async () => {
    render(<AppShell planApi={fakeApi()} vault={null} integrations={fakeIntegrations()} />);
    await screen.findByRole("table");
    await nav(/My Work/);
    await userEvent.click(screen.getByRole("button", { name: "Clear" }));
    await waitFor(() => expect(screen.queryByText("Sign-off")).not.toBeInTheDocument());
    await nav(/Inbox/);
    await userEvent.click(screen.getByRole("tab", { name: /For awareness/ }));
    expect(await screen.findByText("Sign-off")).toBeInTheDocument();
  });

  it("reorders the waiting list and saves the new priority", async () => {
    const api = fakeApi();
    render(<AppShell planApi={api} vault={null} integrations={fakeIntegrations()} />);
    await screen.findByRole("table");
    await nav(/My Work/);
    const list = within(screen.getByRole("region", { name: "Waiting list" }));
    await userEvent.click(list.getByRole("button", { name: 'Move "Book venue" up' }));
    expect(api.updateActionItem).toHaveBeenCalledWith(
      "t1",
      expect.objectContaining({ priority: "urgent", sortOrder: 1 }),
    );
    expect(api.updateActionItem).toHaveBeenCalledWith(
      "a1",
      expect.objectContaining({ priority: "urgent", sortOrder: 2 }),
    );
    const titles = list.getAllByRole("button", { name: /Reply to legal|Book venue/ });
    expect(titles[0]).toHaveAccessibleName("Book venue");
  });

  it("runs actions from global search", async () => {
    render(<AppShell planApi={fakeApi()} vault={null} integrations={fakeIntegrations()} />);
    await screen.findByRole("table");
    await userEvent.keyboard("{Control>}k{/Control}");
    await userEvent.type(screen.getByLabelText("Search"), "calendar{enter}");
    expect(await screen.findByText(/Week of/)).toBeInTheDocument();
  });

  it("shows projects (with a place for unassigned work) and reports built from real data", async () => {
    render(<AppShell planApi={fakeApi()} vault={null} integrations={fakeIntegrations()} />);
    await screen.findByRole("table");
    await nav(/Projects/);
    expect(screen.getByRole("region", { name: "No project" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "New project" })).toBeInTheDocument();
    await nav(/Reports/);
    expect(
      within(screen.getByRole("region", { name: "Completion" })).getByText("33%"),
    ).toBeInTheDocument();
  });
});

describe("Global search (Ctrl+K)", () => {
  it("opens even while typing in a field and finds tasks by their source email", async () => {
    render(<AppShell planApi={fakeApi()} vault={null} integrations={fakeIntegrations()} />);
    await userEvent.click(await screen.findByLabelText("Filter tasks"));
    await userEvent.keyboard("{Control>}k{/Control}");
    const dialog = screen.getByRole("dialog", { name: "Global search" });
    await userEvent.type(within(dialog).getByLabelText("Search"), "priya");
    const results = within(dialog).getByRole("listbox", { name: "Results" });
    expect(within(results).getByRole("option", { name: /Reply to legal/ })).toBeInTheDocument();
    expect(within(results).getByRole("option", { name: /Sign-off/ })).toBeInTheDocument();
    await userEvent.keyboard("{Enter}");
    expect(await screen.findByRole("complementary", { name: "Task details" })).toBeInTheDocument();
  });

  it("includes completed tasks and shows a friendly empty state", async () => {
    render(<AppShell planApi={fakeApi()} vault={null} integrations={fakeIntegrations()} />);
    await screen.findByRole("table");
    await userEvent.keyboard("{Control>}k{/Control}");
    const input = screen.getByLabelText("Search");
    await userEvent.type(input, "old report");
    expect(screen.getByRole("option", { name: /Old report/ })).toBeInTheDocument();
    await userEvent.clear(input);
    await userEvent.type(input, "zzzz");
    expect(screen.getByText(/Nothing matches/)).toBeInTheDocument();
  });
});

describe("Notes vault", () => {
  it("explains when the vault is unavailable (no WebCrypto)", async () => {
    render(<AppShell planApi={fakeApi()} vault={null} integrations={fakeIntegrations()} />);
    await nav(/Notes/);
    expect(screen.getByText(/vault is not available here/)).toBeInTheDocument();
  });

  it("unlocks, warns about test credentials, and reveals a password on demand", async () => {
    const vault = fakeVault();
    render(<AppShell planApi={fakeApi()} vault={vault} integrations={fakeIntegrations()} />);
    await nav(/Notes/);
    expect(await screen.findByText(/Test credentials are active/)).toBeInTheDocument();

    await userEvent.type(screen.getByLabelText("Username"), "admin");
    await userEvent.type(screen.getByLabelText("Master password"), "admin");
    await userEvent.click(screen.getByRole("button", { name: "Unlock" }));
    expect(vault.unlock).toHaveBeenCalledWith("admin", "admin");

    expect(await screen.findByText(/using the test credentials/)).toBeInTheDocument();
    await userEvent.click(await screen.findByRole("button", { name: /Bank/ }));
    expect(screen.queryByText("s3cret")).not.toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Show Password" }));
    expect(screen.getByText("s3cret")).toBeInTheDocument();
  });

  it("returns to the lock screen when the backend reports the vault locked", async () => {
    const vault = fakeVault({
      status: vi
        .fn()
        .mockResolvedValueOnce(status({ unlocked: true }))
        .mockResolvedValue(status()),
      list: vi.fn().mockRejectedValue(new Error("Vault is locked")),
    });
    render(<AppShell planApi={fakeApi()} vault={vault} integrations={fakeIntegrations()} />);
    await nav(/Notes/);
    expect(await screen.findByText("Vault is locked")).toBeInTheDocument();
  });
});

const TEAMS_URL = "https://teams.microsoft.com/l/chat/19%3Aabc%40thread.v2/0";
const planWithTeams = (): PlanStateDTO => {
  const p = plan();
  const chat = {
    id: "teams:19:abc@thread.v2",
    sourceApp: "teams" as const,
    channelOrFolder: "Launch",
    senderName: "Sam Ortiz",
    subject: "Launch",
    snippet: "Can you confirm the date?",
    receivedAt: now - 120,
    urgencyReason: "Waiting for your reply",
    deepLink: TEAMS_URL,
    isRead: false,
  };
  p.teamsPending = [chat];
  p.actionItems.push({
    id: "task:teams:19:abc@thread.v2",
    originType: "extracted",
    title: "Reply in Teams: Launch",
    priority: "medium",
    isCompleted: false,
    sourceMessageId: chat.id,
    durationMinutes: 30,
  });
  p.stats = {
    scanned: 1,
    unread: 1,
    read: 0,
    urgent: 1,
    action: 0,
    fyi: 0,
    days: 7,
    since: now - 7 * 86400,
    generatedAt: now - 30,
    teams: 1,
  };
  return p;
};

describe("Linked back to Outlook and Teams", () => {
  it("opens the real Outlook item from the inbox", async () => {
    const api = fakeApi();
    render(<AppShell planApi={api} vault={null} integrations={fakeIntegrations()} />);
    await screen.findByRole("table");
    await nav(/Inbox/);
    const row = (await screen.findByText("Sign-off")).closest("li")!;
    await userEvent.click(within(row).getByRole("button", { name: /Open in Outlook/ }));
    expect(api.openInOutlook).toHaveBeenCalledWith("m1");
  });

  it("opens the source from the task details", async () => {
    const api = fakeApi();
    render(<AppShell planApi={api} vault={null} integrations={fakeIntegrations()} />);
    await userEvent.click(await screen.findByText("Reply to legal"));
    const panel = screen.getByRole("complementary", { name: "Task details" });
    await userEvent.click(within(panel).getByRole("button", { name: /Open in Outlook/ }));
    expect(api.openInOutlook).toHaveBeenCalledWith("m1");
  });

  it("flags Teams chats waiting for a reply and opens them in Teams", async () => {
    const api = fakeApi({ getPlanState: vi.fn().mockResolvedValue(planWithTeams()) });
    render(<AppShell planApi={api} vault={null} integrations={fakeIntegrations()} />);
    await screen.findByRole("table");
    // The chat is not turned into a task until you say it is waiting on you.
    expect(screen.queryByText("Reply in Teams: Launch")).not.toBeInTheDocument();
    await nav(/Inbox/);
    const row = (await screen.findByText("Can you confirm the date?")).closest("li")!;
    await userEvent.click(within(row).getByRole("button", { name: /Open in Teams/ }));
    expect(api.openLink).toHaveBeenCalledWith(TEAMS_URL);
    await userEvent.click(within(row).getByRole("button", { name: /^Need my action/ }));
    await nav(/Tasks/);
    expect(await screen.findByText("Reply in Teams: Launch")).toBeInTheDocument();
  });

  it("syncs manually with a progress animation, then reports the result", async () => {
    let finish: (p: PlanStateDTO) => void = () => {};
    const api = fakeApi({
      canSync: true,
      syncOutlook: vi.fn(() => new Promise<PlanStateDTO>((r) => (finish = r))),
    });
    render(<AppShell planApi={api} vault={null} integrations={fakeIntegrations()} />);
    await screen.findByRole("table");
    await userEvent.click(
      within(screen.getByRole("navigation", { name: "Main" })).getByRole("button", {
        name: /^Sync/,
      }),
    );
    expect(await screen.findByRole("status", { name: "Syncing" })).toBeInTheDocument();
    expect(api.syncOutlook).toHaveBeenCalledWith(7);
    finish(planWithTeams());
    await waitFor(() =>
      expect(screen.queryByRole("status", { name: "Syncing" })).not.toBeInTheDocument(),
    );
    await nav(/Inbox/);
    expect(await screen.findByText("Can you confirm the date?")).toBeInTheDocument();
  });
});

describe("Settings under the user profile", () => {
  it("opens from the profile menu and manages MCP servers and Teams", async () => {
    const integrations = fakeIntegrations();
    render(<AppShell planApi={fakeApi()} vault={null} integrations={integrations} />);
    await screen.findByRole("table");
    await userEvent.click(screen.getByTitle("Profile and settings"));
    await userEvent.click(screen.getByRole("menuitem", { name: /Settings/ }));

    const mcp = await screen.findByRole("region", { name: "MCP servers" });
    expect(within(mcp).queryByText("open_email")).not.toBeInTheDocument();
    await userEvent.click(
      within(mcp).getByRole("button", { name: "Show Outlook (this PC) tools" }),
    );
    expect(within(mcp).getByText("open_email")).toBeInTheDocument();
    await userEvent.click(within(mcp).getByRole("button", { name: /Test connection/ }));
    expect(await within(mcp).findByText(/3 tools answered/)).toBeInTheDocument();
    await userEvent.click(
      within(mcp).getByRole("switch", { name: /Expose Microsoft Teams tools/ }),
    );
    expect(integrations.saveSettings).toHaveBeenCalledWith({ mcp: { teams: false } });

    const teams = screen.getByRole("region", { name: "Microsoft Teams" });
    await userEvent.click(within(teams).getByRole("switch", { name: "Include Teams in sync" }));
    expect(integrations.saveSettings).toHaveBeenCalledWith({ teams: { enabled: true } });
    expect(within(teams).getByText("Not ready")).toBeInTheDocument();
    expect(within(teams).queryByText(/client|sign in with microsoft/i)).not.toBeInTheDocument();
  });
});
