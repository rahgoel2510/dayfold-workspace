import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import type { IntegrationsApi } from "../../api";
import { DEFAULT_SETTINGS } from "../../api/integrations";
import type { McpConnection, McpStatus } from "../../types";
import McpPanel from "./McpPanel";

const now = 1_800_000_000;
const outlook = (over: Partial<McpConnection> = {}): McpConnection => ({
  id: "outlook",
  name: "Outlook (this PC)",
  enabled: true,
  state: "connected",
  detail: "Read 120 emails on the last sync.",
  lastSyncAt: now - 300,
  capabilities: ["Read recent and unread mail"],
  tools: ["list_unread_emails"],
  ...over,
});
const teams = (over: Partial<McpConnection> = {}): McpConnection => ({
  id: "teams",
  name: "Microsoft Teams",
  enabled: true,
  state: "disconnected",
  detail: "Signed out. Sign in from Settings.",
  capabilities: ["Chats waiting for your reply"],
  tools: ["teams_pending_replies"],
  ...over,
});

function setup(status: McpStatus, extra: Partial<IntegrationsApi> = {}) {
  const integrations = {
    mcpStatus: vi.fn().mockResolvedValue(status),
    saveSettings: vi.fn().mockResolvedValue(DEFAULT_SETTINGS),
    mcpTest: vi.fn().mockResolvedValue({ ok: true, tools: ["a", "b", "c"] }),
    ...extra,
  } as unknown as IntegrationsApi;
  const onManage = vi.fn();
  const onSettings = vi.fn();
  render(
    <McpPanel
      integrations={integrations}
      nowSec={now}
      onSettings={onSettings}
      onManage={onManage}
    />,
  );
  return { integrations, onManage, onSettings };
}

const openPanel = async () => {
  const button = await screen.findByRole("button", { name: /^Powered by MCP/ });
  await userEvent.click(button);
};

describe("Powered by MCP panel", () => {
  it("summarises health in the header button", async () => {
    setup({ supported: true, connections: [outlook(), teams()] });
    expect(await screen.findByRole("button", { name: "Powered by MCP: 1 of 2 connected" }));
  });

  it("lists each system with its status, last sync and capabilities", async () => {
    setup({ supported: true, connections: [outlook(), teams()] });
    await openPanel();
    const dialog = screen.getByRole("dialog");
    expect(dialog).toHaveTextContent("Outlook (this PC)");
    expect(dialog).toHaveTextContent("Connected");
    expect(dialog).toHaveTextContent("Last sync 5m ago");
    expect(dialog).toHaveTextContent("Read recent and unread mail");
    expect(dialog).toHaveTextContent("Microsoft Teams");
    expect(dialog).toHaveTextContent("Signed out. Sign in from Settings.");
    expect(dialog).toHaveTextContent("No sync yet");
  });

  it("shows a failed connection as a problem with its reason", async () => {
    setup({
      supported: true,
      connections: [
        outlook({ state: "error", detail: "Last sync failed: Outlook is not running." }),
      ],
    });
    expect(await screen.findByRole("button", { name: "Powered by MCP: 1 with a problem" }));
    await openPanel();
    expect(screen.getByRole("dialog")).toHaveTextContent("Outlook is not running.");
    expect(screen.getByRole("dialog")).toHaveTextContent("Problem");
  });

  it("disconnects and reconnects a system", async () => {
    const { integrations, onSettings } = setup({
      supported: true,
      connections: [outlook(), teams({ enabled: false })],
    });
    await openPanel();
    await userEvent.click(screen.getByRole("button", { name: "Disconnect Outlook (this PC)" }));
    await waitFor(() =>
      expect(integrations.saveSettings).toHaveBeenCalledWith({ mcp: { outlook: false } }),
    );
    expect(onSettings).toHaveBeenCalled();
    await userEvent.click(screen.getByRole("button", { name: "Connect Microsoft Teams" }));
    await waitFor(() =>
      expect(integrations.saveSettings).toHaveBeenCalledWith({ mcp: { teams: true } }),
    );
  });

  it("runs a live check and reports the result", async () => {
    setup({ supported: true, connections: [outlook()] });
    await openPanel();
    await userEvent.click(screen.getByRole("button", { name: "Run a live check" }));
    expect(await screen.findByText("Working: 3 tools answered.")).toBeInTheDocument();
  });

  it("reports a failed live check instead of throwing", async () => {
    setup(
      { supported: true, connections: [outlook()] },
      { mcpTest: vi.fn().mockRejectedValue(new Error("MCP server is not built.")) },
    );
    await openPanel();
    await userEvent.click(screen.getByRole("button", { name: "Run a live check" }));
    expect(await screen.findByText("MCP server is not built.")).toBeInTheDocument();
  });

  it("opens Settings from the panel and closes on Escape", async () => {
    const { onManage } = setup({ supported: true, connections: [outlook()] });
    await openPanel();
    await userEvent.keyboard("{Escape}");
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
    await openPanel();
    await userEvent.click(screen.getByRole("button", { name: "Manage in Settings" }));
    expect(onManage).toHaveBeenCalled();
  });

  it("explains that the local server is needed when it is not there", async () => {
    setup({ supported: false, connections: [] });
    expect(await screen.findByRole("button", { name: "Powered by MCP: Needs the local server" }));
    await openPanel();
    expect(screen.getByRole("dialog")).toHaveTextContent("local Dayfold server");
    expect(screen.getByRole("button", { name: "Run a live check" })).toBeDisabled();
  });

  it("survives the status call failing", async () => {
    setup(
      { supported: true, connections: [] },
      {
        mcpStatus: vi.fn().mockRejectedValue(new Error("down")),
      },
    );
    expect(await screen.findByRole("button", { name: "Powered by MCP: Needs the local server" }));
  });
});
