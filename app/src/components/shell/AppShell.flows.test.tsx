import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { PlanApi } from "../../api";
import { createDemoApi } from "../../api/demo";
import { createDesktopIntegrations } from "../../api/integrations";
import { createWebVaultApi } from "../../api/webVault";
import type { PlanStateDTO } from "../../types";
import ErrorBoundary from "../ErrorBoundary";
import AppShell from "./AppShell";

/** Real storage-backed API (no mocks) so reloads are genuine. Outlook sync is off. */
const realApi = (): PlanApi => ({ ...createDemoApi(), canSync: false });
const mount = (api: PlanApi = realApi(), vault = createWebVaultApi()) =>
  render(<AppShell planApi={api} vault={vault} integrations={createDesktopIntegrations()} />);

const nav = (name: RegExp) =>
  userEvent.click(
    within(screen.getByRole("navigation", { name: "Main" })).getByRole("button", { name }),
  );

async function openNewTask() {
  await userEvent.keyboard("n");
  return within(await screen.findByRole("dialog", { name: "New task" }));
}

async function addTask(title: string) {
  const dialog = await openNewTask();
  await userEvent.type(dialog.getByLabelText("Task title"), title);
  await userEvent.keyboard("{Enter}");
}

beforeEach(() => localStorage.clear());

describe("happy path: a day of work survives a reload", () => {
  it("creates a task and finds it after remounting", async () => {
    const first = mount();
    await screen.findByRole("table");
    await addTask("Call the bank !high 30m");
    await waitFor(() => expect(screen.getAllByText("Call the bank").length).toBeGreaterThan(0));
    first.unmount();

    mount(); // a fresh API reading the same localStorage
    await screen.findByRole("table");
    expect(screen.getAllByText("Call the bank").length).toBeGreaterThan(0);
  });

  it("clears and defers urgent mail, and keeps both decisions after a reload", async () => {
    const first = mount();
    await screen.findByRole("table");
    await nav(/My Work/);
    const rail = within(await screen.findByRole("complementary", { name: "Urgent clearance" }));
    expect(rail.getByText(/Contract sign-off needed today/)).toBeInTheDocument();
    await userEvent.click(rail.getAllByRole("button", { name: "Clear" })[0]!);
    // The cleared card animates out first; wait for it so only one Defer menu is left.
    await waitFor(() => expect(rail.queryByText(/Contract sign-off/)).not.toBeInTheDocument());
    await userEvent.selectOptions(rail.getByLabelText("Defer until"), "3h");
    await waitFor(() => expect(rail.queryByText(/Contract sign-off/)).not.toBeInTheDocument());
    first.unmount();

    mount();
    await screen.findByRole("table");
    await nav(/My Work/);
    const again = within(await screen.findByRole("complementary", { name: "Urgent clearance" }));
    expect(again.queryByText(/Contract sign-off/)).not.toBeInTheDocument();
    expect(again.queryByText(/prod deploy/)).not.toBeInTheDocument();
  });
});

describe("negative: bad input and hostile content", () => {
  it("renders markup in a task title as plain text", async () => {
    mount();
    await screen.findByRole("table");
    await addTask('<img src=x onerror="alert(1)"> <script>alert(2)</script>');
    await waitFor(() =>
      expect(screen.getAllByText(/<img src=x onerror/).length).toBeGreaterThan(0),
    );
    expect(document.querySelector("img[src='x']")).toBeNull();
    expect(document.querySelector("script")).toBeNull();
  });

  it("does not create a task from an empty or whitespace title", async () => {
    mount();
    await screen.findByRole("table");
    const before = screen.getAllByRole("row").length;
    const dialog = await openNewTask();
    await userEvent.type(dialog.getByLabelText("Task title"), "   ");
    await userEvent.keyboard("{Enter}");
    expect(screen.getAllByRole("row")).toHaveLength(before);
  });

  it("recovers from corrupt saved data by falling back to the sample plan", async () => {
    localStorage.setItem("dayfold.plan.v1", "{not json");
    mount();
    expect(await screen.findByRole("table")).toBeInTheDocument();
    expect(screen.getAllByText(/Reply to legal with final terms/).length).toBeGreaterThan(0);
  });

  it("ignores saved data with the wrong shape", async () => {
    localStorage.setItem("dayfold.plan.v1", JSON.stringify({ plan: { actionItems: "x" } }));
    mount();
    expect(await screen.findByRole("table")).toBeInTheDocument();
  });

  it("keeps working when storage is full or blocked", async () => {
    const set = vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
      throw new DOMException("quota", "QuotaExceededError");
    });
    mount();
    await screen.findByRole("table");
    await addTask("Still works without storage");
    await waitFor(() =>
      expect(screen.getAllByText("Still works without storage").length).toBeGreaterThan(0),
    );
    set.mockRestore();
  });
});

describe("negative: backend failures", () => {
  it("shows a retry screen when the workspace cannot load, then recovers", async () => {
    const api = realApi();
    const get = vi
      .fn<PlanApi["getPlanState"]>()
      .mockRejectedValueOnce(new Error("database is locked"))
      .mockImplementation(api.getPlanState);
    mount({ ...api, getPlanState: get });
    const alert = await screen.findByRole("alert");
    expect(alert).toHaveTextContent("Could not load your workspace");
    expect(alert).toHaveTextContent("database is locked");
    await userEvent.click(screen.getByRole("button", { name: "Retry" }));
    expect(await screen.findByRole("table")).toBeInTheDocument();
  });

  it("rolls back and explains when saving a task fails", async () => {
    const api = realApi();
    mount({ ...api, createActionItem: vi.fn().mockRejectedValue(new Error("disk full")) });
    await screen.findByRole("table");
    await addTask("Doomed task");
    expect(await screen.findByRole("status")).toHaveTextContent(/disk full/);
    await waitFor(() => expect(screen.queryByText("Doomed task")).not.toBeInTheDocument());
  });

  it("explains a failed completion", async () => {
    const api = realApi();
    mount({ ...api, toggleActionItem: vi.fn().mockRejectedValue(new Error("write failed")) });
    await screen.findByRole("table");
    await userEvent.click(screen.getAllByRole("checkbox", { name: /Mark ".*" done/ })[0]!);
    expect(await screen.findByRole("status")).toHaveTextContent(/write failed/);
  });
});

describe("negative: the crash screen", () => {
  it("shows the error and lets the user try again", async () => {
    let boom = true;
    function Bomb() {
      if (boom) throw new Error("render exploded");
      return <p>recovered</p>;
    }
    const spy = vi.spyOn(console, "error").mockImplementation(() => {});
    render(
      <ErrorBoundary>
        <Bomb />
      </ErrorBoundary>,
    );
    expect(screen.getByRole("alert")).toHaveTextContent("render exploded");
    boom = false;
    await userEvent.click(screen.getByRole("button", { name: "Try again" }));
    expect(screen.getByText("recovered")).toBeInTheDocument();
    spy.mockRestore();
  });
});

describe("browser vault through the real UI", () => {
  const fill = async (user: string, pw: string, again?: string) => {
    await userEvent.type(screen.getByLabelText("Username"), user);
    await userEvent.type(screen.getByLabelText("Master password"), pw);
    if (again !== undefined) await userEvent.type(screen.getByLabelText("Confirm password"), again);
  };

  it("creates a vault, locks it, rejects a wrong password", async () => {
    mount();
    await screen.findByRole("table");
    await nav(/Notes/);
    await screen.findByText("Create your vault");
    await fill("me", "a long passphrase", "a long passphrase");
    await userEvent.click(screen.getByRole("button", { name: "Create vault" }));
    await screen.findByLabelText("Secrets", {}, { timeout: 8000 });
    expect(localStorage.getItem("dayfold.vault.v1")).not.toBeNull();

    await userEvent.click(screen.getByRole("button", { name: /Lock now/ }));
    await screen.findByText("Vault is locked");
    await fill("me", "wrong passphrase");
    await userEvent.click(screen.getByRole("button", { name: "Unlock" }));
    expect(await screen.findByRole("alert", {}, { timeout: 8000 })).toHaveTextContent(/Wrong/);
  }, 40_000);

  it("refuses a weak master password", async () => {
    mount();
    await screen.findByRole("table");
    await nav(/Notes/);
    await screen.findByText("Create your vault");
    await fill("me", "short", "short");
    await userEvent.click(screen.getByRole("button", { name: "Create vault" }));
    expect(await screen.findByRole("alert")).toHaveTextContent(/at least 8/);
  });
});

describe("scale", () => {
  it("renders 2,000 tasks in the Tasks view without hanging", async () => {
    const big: PlanStateDTO = {
      urgentMessages: [],
      fyiMessages: [],
      thoughts: [],
      actionItems: Array.from({ length: 2000 }, (_, i) => ({
        id: `x${i}`,
        originType: "thought" as const,
        title: `Task number ${i}`,
        priority: (["urgent", "high", "medium", "low"] as const)[i % 4]!,
        isCompleted: false,
      })),
    };
    const api = { ...realApi(), getPlanState: async () => big };
    const t0 = performance.now();
    mount(api);
    await screen.findByRole("table", {}, { timeout: 15_000 });
    expect(performance.now() - t0).toBeLessThan(10_000);
  }, 30_000);
});
