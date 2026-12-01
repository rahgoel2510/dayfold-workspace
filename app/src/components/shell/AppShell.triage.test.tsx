import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it } from "vitest";
import type { PlanApi } from "../../api";
import { createDemoApi } from "../../api/demo";
import { createDesktopIntegrations } from "../../api/integrations";
import { BULK_REASON } from "../../lib/triage";
import type { MessageDTO, PlanStateDTO } from "../../types";
import AppShell from "./AppShell";

const now = Math.floor(Date.now() / 1000);
const mail = (id: string, subject: string, over: Partial<MessageDTO> = {}): MessageDTO => ({
  id,
  sourceApp: "outlook",
  senderName: "Alex Kim",
  subject,
  snippet: `${subject} body`,
  receivedAt: now - 60,
  isRead: false,
  ...over,
});

/** What a sync hands back: messages, plus tasks the scan made on its own for the "action" ones. */
const synced = (): PlanStateDTO => ({
  urgentMessages: [mail("u1", "Budget sign-off", { urgencyReason: "Urgent wording" })],
  actionMessages: [mail("a1", "Please review contract", { urgencyReason: "Asks for something" })],
  fyiMessages: [
    mail("f1", "Team lunch photos", { urgencyReason: "Informational" }),
    mail("b1", "Weekly newsletter", { urgencyReason: BULK_REASON }),
  ],
  teamsPending: [],
  actionItems: [
    {
      id: "task:u1",
      sourceMessageId: "u1",
      originType: "extracted",
      title: "Handle: Budget sign-off",
      priority: "urgent",
      isCompleted: false,
    },
    {
      id: "task:a1",
      sourceMessageId: "a1",
      originType: "extracted",
      title: "Reply to: Please review contract",
      priority: "medium",
      isCompleted: false,
    },
  ],
  thoughts: [],
  stats: {
    scanned: 4,
    unread: 4,
    read: 0,
    urgent: 1,
    action: 1,
    fyi: 2,
    days: 7,
    since: now - 604800,
    generatedAt: now,
  },
});

/** Real browser storage, like the app uses, fed by the plan above instead of Outlook. */
const makeApi = (): PlanApi => ({
  ...createDemoApi(),
  canSync: false,
  getPlanState: async () => synced(),
});
const mount = () =>
  render(<AppShell planApi={makeApi()} vault={null} integrations={createDesktopIntegrations()} />);

const nav = (name: RegExp) =>
  userEvent.click(
    within(screen.getByRole("navigation", { name: "Main" })).getByRole("button", { name }),
  );
const rowOf = async (subject: string) => within((await screen.findByText(subject)).closest("li")!);
const tab = (name: RegExp) => userEvent.click(screen.getByRole("tab", { name }));

beforeEach(() => localStorage.clear());

describe("you decide what is waiting on you", () => {
  it("creates no tasks by itself: mail waits in the inbox to be asked about", async () => {
    mount();
    await screen.findByRole("table");
    expect(screen.queryByText("Handle: Budget sign-off")).not.toBeInTheDocument();
    expect(screen.queryByText("Reply to: Please review contract")).not.toBeInTheDocument();

    await nav(/Inbox/);
    expect(await screen.findByText("Budget sign-off")).toBeInTheDocument();
    expect(screen.getByText("Please review contract")).toBeInTheDocument();
    expect(screen.getByText("Team lunch photos")).toBeInTheDocument();
    expect(screen.getByText(/3 messages need your call/)).toBeInTheDocument();
    // The bulk newsletter is the only thing filed without asking.
    expect(screen.queryByText("Weekly newsletter")).not.toBeInTheDocument();
    expect(screen.getByRole("tab", { name: /Needs your call/ })).toHaveTextContent("3");
  });

  it("Need my action turns mail into a task, and the answer survives a reload", async () => {
    const first = mount();
    await screen.findByRole("table");
    await nav(/Inbox/);
    const row = await rowOf("Budget sign-off");
    await userEvent.click(row.getByRole("button", { name: /^Need my action/ }));
    await waitFor(() => expect(screen.queryByText("Budget sign-off")).not.toBeInTheDocument());
    expect(screen.getByText(/2 messages need your call/)).toBeInTheDocument();
    await tab(/Need my action/);
    expect(await screen.findByText("Budget sign-off")).toBeInTheDocument();

    await nav(/Tasks/);
    expect(await screen.findByText("Handle: Budget sign-off")).toBeInTheDocument();
    expect(screen.queryByText("Reply to: Please review contract")).not.toBeInTheDocument();
    first.unmount();

    mount();
    expect(await screen.findByText("Handle: Budget sign-off")).toBeInTheDocument();
    expect(screen.queryByText("Reply to: Please review contract")).not.toBeInTheDocument();
  });

  it("For awareness files it away without a task, and Ask me again undoes it", async () => {
    mount();
    await screen.findByRole("table");
    await nav(/Inbox/);
    const row = await rowOf("Please review contract");
    await userEvent.click(row.getByRole("button", { name: /^For awareness/ }));
    await waitFor(() =>
      expect(screen.queryByText("Please review contract")).not.toBeInTheDocument(),
    );
    await nav(/Tasks/);
    expect(screen.queryByText("Reply to: Please review contract")).not.toBeInTheDocument();

    await nav(/Inbox/);
    await tab(/For awareness/);
    const filed = await rowOf("Please review contract");
    await userEvent.click(filed.getByRole("button", { name: /^Ask me again/ }));
    await tab(/Needs your call/);
    expect(await screen.findByText("Please review contract")).toBeInTheDocument();
  });

  it("files bulk mail as informational and says so, and you can overrule it", async () => {
    mount();
    await screen.findByRole("table");
    await nav(/Inbox/);
    await tab(/For awareness/);
    const row = await rowOf("Weekly newsletter");
    expect(screen.getByText(/Filed automatically as bulk mail/)).toBeInTheDocument();
    await userEvent.click(row.getByRole("button", { name: /^Need my action/ }));
    await tab(/Need my action/);
    expect(await screen.findByText("Weekly newsletter")).toBeInTheDocument();
    await nav(/Tasks/);
    expect(await screen.findByText("Reply to: Weekly newsletter")).toBeInTheDocument();
  });

  it("makes a task for Need my action when the mail had none", async () => {
    mount();
    await screen.findByRole("table");
    await nav(/Inbox/);
    const row = await rowOf("Team lunch photos");
    await userEvent.click(row.getByRole("button", { name: /^Need my action/ }));
    await nav(/Tasks/);
    expect(await screen.findByText("Reply to: Team lunch photos")).toBeInTheDocument();
  });

  it("My commitment makes a task, and Waiting / follow up makes none", async () => {
    mount();
    await screen.findByRole("table");
    await nav(/Inbox/);
    await userEvent.click(
      (await rowOf("Please review contract")).getByRole("button", { name: /^My commitment/ }),
    );
    await userEvent.click(
      (await rowOf("Team lunch photos")).getByRole("button", { name: /^Waiting \/ follow up/ }),
    );
    await tab(/My commitments/);
    expect(await screen.findByText("Please review contract")).toBeInTheDocument();
    await tab(/Waiting \/ follow up/);
    expect(await screen.findByText("Team lunch photos")).toBeInTheDocument();
    await nav(/Tasks/);
    expect(await screen.findByText("Reply to: Please review contract")).toBeInTheDocument();
    expect(screen.queryByText("Reply to: Team lunch photos")).not.toBeInTheDocument();
  });

  it("counts only what still needs your call in the sidebar", async () => {
    mount();
    await screen.findByRole("table");
    const inbox = () =>
      within(screen.getByRole("navigation", { name: "Main" })).getByRole("button", {
        name: /Inbox/,
      });
    expect(inbox()).toHaveTextContent("3");
    await nav(/Inbox/);
    const row = await rowOf("Team lunch photos");
    await userEvent.click(row.getByRole("button", { name: /^For awareness/ }));
    await waitFor(() => expect(inbox()).toHaveTextContent("2"));
  });

  it("treats Clear on the urgent rail as informational", async () => {
    mount();
    await screen.findByRole("table");
    await nav(/My Work/);
    const rail = within(await screen.findByRole("complementary", { name: "Urgent clearance" }));
    expect(rail.getByText("Budget sign-off")).toBeInTheDocument();
    await userEvent.click(rail.getByRole("button", { name: "Clear" }));
    await waitFor(() => expect(rail.queryByText("Budget sign-off")).not.toBeInTheDocument());
    await nav(/Inbox/);
    await tab(/For awareness/);
    expect(await screen.findByText("Budget sign-off")).toBeInTheDocument();
  });

  it("shows plain task counts, with no made-up time estimate", async () => {
    mount();
    await screen.findByRole("table");
    expect(document.body.textContent).not.toMatch(/estimated|shown ·/);
    await nav(/My Work/);
    expect(document.body.textContent).not.toMatch(/\d+h \d+m/);
  });
});
