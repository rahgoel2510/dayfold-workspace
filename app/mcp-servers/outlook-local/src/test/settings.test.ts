import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { test } from "node:test";
import { isEntryId, type OutlookBackend } from "../backend.js";
import { DEFAULT_SETTINGS, readSettings, saveSettings, SettingsError } from "../settings.js";
import type { TeamsDesktop } from "../teamsDesktop.js";

test("settings are validated and persisted", () => {
  const dir = mkdtempSync(path.join(tmpdir(), "dayfold-"));
  const file = path.join(dir, "settings.json");
  try {
    assert.deepEqual(readSettings(file), DEFAULT_SETTINGS);
    const saved = saveSettings({ outlook: { syncDays: 14 }, teams: { enabled: true } }, file);
    assert.equal(saved.outlook.syncDays, 14);
    assert.equal(saved.outlook.autoSyncMinutes, 15);
    assert.equal(readSettings(file).teams.enabled, true);
    assert.throws(() => saveSettings({ outlook: { syncDays: 99 } }, file), SettingsError);
    assert.throws(() => saveSettings({ outlook: { autoSyncMinutes: 7 } }, file), SettingsError);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("old settings that still hold a Teams client id are read without it", () => {
  const dir = mkdtempSync(path.join(tmpdir(), "dayfold-"));
  const file = path.join(dir, "settings.json");
  try {
    saveSettings({ teams: { enabled: true } }, file);
    const next = saveSettings({ teams: { clientId: "x", tenantId: "y", enabled: true } }, file);
    assert.deepEqual(next.teams, { enabled: true });
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("only hex Outlook entry ids are accepted", () => {
  assert.ok(isEntryId("00000000A1B2C3D4E5F60718293A4B5C"));
  assert.ok(!isEntryId("../../etc"));
  assert.ok(!isEntryId("abc"));
});

// ---- the scan, with a fake Outlook and a fake Teams window ----

const outlook = { listRecent: async () => [] } as unknown as OutlookBackend;
const teams = (over: Partial<Pick<TeamsDesktop, "status" | "pendingChats">>) =>
  ({
    status: async () => ({ ready: true }),
    pendingChats: async () => [],
    ...over,
  }) as Pick<TeamsDesktop, "status" | "pendingChats">;
const on = { ...DEFAULT_SETTINGS, teams: { enabled: true } };

// runScan writes plan.json, so point the data folder at a throwaway one before it is loaded.
process.env.DAYFOLD_DATA_DIR = mkdtempSync(path.join(tmpdir(), "dayfold-scan-"));
const { runScan } = await import("../scan.js");

test("a scan adds Teams chats when the Teams app is ready", async () => {
  const plan = await runScan(
    outlook,
    on,
    teams({
      pendingChats: async () => [
        {
          chatId: "chat-1",
          topic: "Lee, Sam",
          senderName: "Lee, Sam",
          text: "Unread in Teams",
          createdAt: new Date().toISOString(),
          webUrl: "teams-desktop:Lee, Sam",
          mentionsMe: false,
          importance: "normal",
          unread: true,
        },
      ],
    }),
    7,
  );
  assert.equal(plan.stats.teams, 1);
  assert.equal(plan.teamsPending[0]?.id, "teams:chat-1");
  assert.equal(plan.stats.teamsError, undefined);
});

test("a scan reports why Teams was skipped and still returns the mail", async () => {
  const notReady = await runScan(
    outlook,
    on,
    teams({ status: async () => ({ ready: false, reason: "Open the Chat tab in Teams." }) }),
    7,
  );
  assert.equal(notReady.stats.teamsError, "Open the Chat tab in Teams.");
  const broken = await runScan(
    outlook,
    on,
    teams({
      status: async () => {
        throw new Error("Teams automation failed");
      },
    }),
    7,
  );
  assert.match(broken.stats.teamsError ?? "", /automation failed/);
});

test("a scan leaves Teams alone when it is switched off", async () => {
  let asked = false;
  const plan = await runScan(
    outlook,
    DEFAULT_SETTINGS,
    teams({
      status: async () => {
        asked = true;
        return { ready: true };
      },
    }),
    7,
  );
  assert.equal(asked, false);
  assert.equal(plan.stats.teams, undefined);
});
