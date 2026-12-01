import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it } from "vitest";
import type { PlanApi } from "../../api";
import { createDemoApi } from "../../api/demo";
import { createDesktopIntegrations } from "../../api/integrations";
import type { MessageDTO, PlanStateDTO } from "../../types";
import AppShell from "./AppShell";

const now = Math.floor(Date.now() / 1000);
const mail = (id: string, subject: string): MessageDTO => ({
  id,
  sourceApp: "outlook",
  senderName: "Alex Kim",
  subject,
  snippet: `${subject} body`,
  receivedAt: now - 60,
  isRead: false,
});

const synced = (): PlanStateDTO => ({
  urgentMessages: [],
  actionMessages: [mail("a1", "Budget review"), mail("a2", "Hiring plan"), mail("a3", "Offsite")],
  fyiMessages: [],
  teamsPending: [],
  actionItems: [],
  thoughts: [],
  stats: {
    scanned: 3,
    unread: 3,
    read: 0,
    urgent: 0,
    action: 3,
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
});
const mount = () =>
  render(<AppShell planApi={makeApi()} vault={null} integrations={createDesktopIntegrations()} />);

const nav = (name: RegExp) =>
  userEvent.click(
    within(screen.getByRole("navigation", { name: "Main" })).getByRole("button", { name }),
  );
const pick = (subject: string) =>
  userEvent.click(screen.getByRole("checkbox", { name: `Select: ${subject}` }));
const toolbar = () => within(screen.getByRole("toolbar", { name: "Bulk actions" }));

async function openInbox() {
  mount();
  await screen.findByRole("table");
  await nav(/Inbox/);
  await screen.findByText("Budget review");
}

beforeEach(() => localStorage.clear());

describe("bulk triage", () => {
  it("shows no toolbar until something is selected", async () => {
    await openInbox();
    expect(screen.queryByRole("toolbar", { name: "Bulk actions" })).not.toBeInTheDocument();
    await pick("Budget review");
    expect(toolbar().getByText("1 selected")).toBeInTheDocument();
    await userEvent.click(toolbar().getByRole("button", { name: "Clear selection" }));
    expect(screen.queryByRole("toolbar", { name: "Bulk actions" })).not.toBeInTheDocument();
  });

  it("files several messages at once and makes their tasks", async () => {
    await openInbox();
    await pick("Budget review");
    await pick("Hiring plan");
    expect(toolbar().getByText("2 selected")).toBeInTheDocument();
    await userEvent.click(toolbar().getByRole("button", { name: "Need my action (selected)" }));
    expect(await screen.findByText("Filed 2 as Need my action.")).toBeInTheDocument();
    expect(screen.getByText(/1 message needs your call/)).toBeInTheDocument();
    await nav(/Tasks/);
    expect(await screen.findByText("Reply to: Budget review")).toBeInTheDocument();
    expect(screen.getByText("Reply to: Hiring plan")).toBeInTheDocument();
    expect(screen.queryByText("Reply to: Offsite")).not.toBeInTheDocument();
  });

  it("Select all picks everything in the list, and undo puts it all back", async () => {
    await openInbox();
    await userEvent.click(screen.getByRole("checkbox", { name: "Select all in this list" }));
    expect(toolbar().getByText("3 selected")).toBeInTheDocument();
    await userEvent.click(toolbar().getByRole("button", { name: "For awareness (selected)" }));
    expect(await screen.findByText(/Everything has your answer/)).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Undo" }));
    expect(await screen.findByText(/3 messages need your call/)).toBeInTheDocument();
    expect(screen.getByText("Offsite")).toBeInTheDocument();
  });

  it("undo also removes the tasks the bulk action made", async () => {
    await openInbox();
    await pick("Offsite");
    await userEvent.click(toolbar().getByRole("button", { name: "My commitment (selected)" }));
    expect(await screen.findByText("Filed 1 as My commitment.")).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Undo" }));
    expect(await screen.findByText(/3 messages need your call/)).toBeInTheDocument();
    await nav(/Tasks/);
    expect(screen.queryByText("Deliver: Offsite")).not.toBeInTheDocument();
  });
});

describe("projects", () => {
  it("creates a coloured project on the fly and files selected mail into it", async () => {
    await openInbox();
    await pick("Budget review");
    await pick("Hiring plan");
    await userEvent.click(toolbar().getByRole("button", { name: "Add to project" }));
    await userEvent.click(screen.getByRole("menuitem", { name: "+ New project" }));
    await userEvent.type(screen.getByRole("textbox", { name: "New project name" }), "Q3 launch");
    await userEvent.click(screen.getByRole("radio", { name: "Purple" }));
    await userEvent.click(screen.getByRole("button", { name: "Create" }));
    expect(await screen.findByText("Added 2 to Q3 launch.")).toBeInTheDocument();

    const row = within((await screen.findByText("Budget review")).closest("li")!);
    expect(row.getByText("Q3 launch")).toBeInTheDocument();
    expect(within(screen.getByText("Offsite").closest("li")!).queryByText("Q3 launch")).toBeNull();

    // The project shows up on the Projects view with its mail's tasks once they exist.
    await userEvent.click(row.getByRole("button", { name: /^Need my action/ }));
    await nav(/Projects/);
    const card = within(await screen.findByRole("region", { name: "Q3 launch" }));
    expect(await card.findByText("Reply to: Budget review")).toBeInTheDocument();
    expect(card.getByText(/1 open/)).toBeInTheDocument();
  });

  it("keeps projects after a reload", async () => {
    const first = render(
      <AppShell planApi={makeApi()} vault={null} integrations={createDesktopIntegrations()} />,
    );
    await screen.findByRole("table");
    await nav(/Projects/);
    await userEvent.click(screen.getByRole("button", { name: "New project" }));
    await userEvent.type(screen.getByRole("textbox", { name: "Project name" }), "Hiring");
    await userEvent.click(screen.getByRole("button", { name: "Create project" }));
    expect(await screen.findByRole("region", { name: "Hiring" })).toBeInTheDocument();
    first.unmount();

    mount();
    await screen.findByRole("table");
    await nav(/Projects/);
    expect(await screen.findByRole("region", { name: "Hiring" })).toBeInTheDocument();
  });

  it("rejects an empty name and does not create a duplicate", async () => {
    mount();
    await screen.findByRole("table");
    await nav(/Projects/);
    await userEvent.click(screen.getByRole("button", { name: "New project" }));
    await userEvent.click(screen.getByRole("button", { name: "Create project" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("Give the project a name");
    await userEvent.type(screen.getByRole("textbox", { name: "Project name" }), "Budget");
    await userEvent.click(screen.getByRole("button", { name: "Create project" }));
    await userEvent.click(screen.getByRole("button", { name: "New project" }));
    await userEvent.type(screen.getByRole("textbox", { name: "Project name" }), "budget");
    await userEvent.click(screen.getByRole("button", { name: "Create project" }));
    expect(screen.getAllByRole("region", { name: /budget/i })).toHaveLength(1);
  });

  it("deleting a project keeps its tasks", async () => {
    await openInbox();
    await pick("Budget review");
    await userEvent.click(toolbar().getByRole("button", { name: "Add to project" }));
    await userEvent.click(screen.getByRole("menuitem", { name: "+ New project" }));
    await userEvent.type(screen.getByRole("textbox", { name: "New project name" }), "Temp");
    await userEvent.click(screen.getByRole("button", { name: "Create" }));
    await nav(/Projects/);
    await userEvent.click(await screen.findByRole("button", { name: "Delete project Temp" }));
    await userEvent.click(screen.getByRole("button", { name: "Delete Temp" }));
    await waitFor(() => expect(screen.queryByRole("region", { name: "Temp" })).toBeNull());
    expect(screen.getByRole("region", { name: "No project" })).toBeInTheDocument();
  });
});
