import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it } from "vitest";
import type { PlanApi } from "../../api";
import { createDemoApi } from "../../api/demo";
import { createDesktopIntegrations } from "../../api/integrations";
import type { MessageDTO, PlanStateDTO } from "../../types";
import AppShell from "./AppShell";

const now = Math.floor(Date.now() / 1000);
const D = 86400;
const mail = (id: string, subject: string, ageSec: number): MessageDTO => ({
  id,
  sourceApp: "outlook",
  senderName: "Alex Kim",
  subject,
  snippet: `${subject} body`,
  receivedAt: now - ageSec,
  isRead: true,
});

/** Tasks the test has completed, so a reload of the plan keeps them done. */
const done = new Set<string>();

const synced = (): PlanStateDTO => ({
  urgentMessages: [],
  actionMessages: [mail("w1", "Contract question", 4 * D)],
  fyiMessages: [],
  teamsPending: [],
  actionItems: [
    {
      id: "late",
      originType: "extracted",
      title: "Send the invoice",
      priority: "high",
      isCompleted: done.has("late"),
      dueDate: now - 3600,
    },
  ],
  thoughts: [],
  stats: {
    scanned: 1,
    unread: 0,
    read: 1,
    urgent: 0,
    action: 1,
    fyi: 0,
    days: 7,
    since: now - 604800,
    generatedAt: now,
  },
});

const makeApi = (): PlanApi => ({
  ...createDemoApi(),
  canSync: false,
  getPlanState: async () => synced(),
  toggleActionItem: async (id, isCompleted) => {
    if (isCompleted) done.add(id);
    else done.delete(id);
    return {
      ...synced().actionItems.find((t) => t.id === id)!,
      isCompleted,
    };
  },
});
const mount = () =>
  render(<AppShell planApi={makeApi()} vault={null} integrations={createDesktopIntegrations()} />);

const bell = () => screen.findByRole("button", { name: /^Reminders/ });
const nav = (name: RegExp) =>
  userEvent.click(
    within(screen.getByRole("navigation", { name: "Main" })).getByRole("button", { name }),
  );

beforeEach(() => {
  localStorage.clear();
  done.clear();
});

describe("reminders", () => {
  it("counts an overdue task on the bell and lists it", async () => {
    mount();
    await screen.findByRole("table");
    expect(await bell()).toHaveAccessibleName("Reminders 1");
    await userEvent.click(await bell());
    const dialog = within(screen.getByRole("dialog", { name: "Reminders" }));
    expect(dialog.getByText("Send the invoice")).toBeInTheDocument();
    expect(dialog.getByText("Overdue by 1h")).toBeInTheDocument();
  });

  it("Done completes the task and clears the reminder", async () => {
    mount();
    await screen.findByRole("table");
    await userEvent.click(await bell());
    await userEvent.click(screen.getByRole("button", { name: "Done: Send the invoice" }));
    await waitFor(() =>
      expect(screen.getByRole("button", { name: /^Reminders/ })).toHaveAccessibleName("Reminders"),
    );
  });

  it("Snooze hides a reminder, and Show snoozed brings it back", async () => {
    mount();
    await screen.findByRole("table");
    await userEvent.click(await bell());
    await userEvent.click(screen.getByRole("button", { name: "Snooze 1 hour: Send the invoice" }));
    expect(screen.getByText(/All clear/)).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Show 1 snoozed" }));
    expect(
      within(screen.getByRole("dialog", { name: "Reminders" })).getByText("Send the invoice"),
    ).toBeInTheDocument();
  });

  it("a snooze survives a reload", async () => {
    const first = mount();
    await screen.findByRole("table");
    await userEvent.click(await bell());
    await userEvent.click(
      screen.getByRole("button", { name: "Snooze until tomorrow: Send the invoice" }),
    );
    first.unmount();
    mount();
    await screen.findByRole("table");
    expect(await bell()).toHaveAccessibleName("Reminders");
  });

  it("reminds you to follow up on mail you are waiting on, and Got a reply clears it", async () => {
    mount();
    await screen.findByRole("table");
    await nav(/Inbox/);
    const row = within((await screen.findByText("Contract question")).closest("li")!);
    await userEvent.click(row.getByRole("button", { name: /^Waiting \/ follow up/ }));
    await userEvent.click(await bell());
    const dialog = within(screen.getByRole("dialog", { name: "Reminders" }));
    expect(dialog.getByText("Contract question")).toBeInTheDocument();
    expect(dialog.getByText(/No reply for 4d/)).toBeInTheDocument();
    await userEvent.click(dialog.getByRole("button", { name: "Got a reply: Contract question" }));
    expect(screen.queryByText(/No reply for 4d/)).not.toBeInTheDocument();
  });
});
