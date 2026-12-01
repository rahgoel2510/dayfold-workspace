import assert from "node:assert/strict";
import { test } from "node:test";
import {
  OPEN_PREFIX,
  parseChatName,
  parseWhen,
  pendingFromNames,
  TeamsDesktop,
  type Exec,
} from "../teamsDesktop.js";
import { addTeamsToPlan, buildPlan } from "../triage.js";

// Tuesday 2026-12-01, 15:30 local time.
const NOW = new Date(2026, 11, 1, 15, 30, 0);
const unix = (d: Date) => Math.floor(d.getTime() / 1000);

test("reads the parts of a chat-list entry", () => {
  const c = parseChatName("Chat Doe, Jane (IN) Available 1:03 PM", NOW)!;
  assert.equal(c.kind, "Chat");
  assert.equal(c.title, "Doe, Jane (IN)");
  assert.equal(c.unread, false);
  assert.equal(c.at, unix(new Date(2026, 11, 1, 13, 3)));
});

test("an Unread prefix marks a chat as unread, and the title stays clean", () => {
  const c = parseChatName("Unread Group Platform team, Sam Lee, +9 11/29", NOW)!;
  assert.equal(c.unread, true);
  assert.equal(c.kind, "Group");
  assert.equal(c.title, "Platform team, Sam Lee, +9");
});

test("presence words and status messages are not part of the title", () => {
  for (const name of [
    "Chat Lee, Sam (IN) Away 11/29",
    "Chat Lee, Sam (IN) Offline 11/29",
    "Chat Lee, Sam (IN) Available, in the office 11/29",
    "Chat Lee, Sam (IN) Do not disturb 11/29",
  ]) {
    assert.equal(parseChatName(name, NOW)!.title, "Lee, Sam (IN)", name);
  }
  assert.equal(parseChatName("Group Release crew-Offline 11/29", NOW)!.title, "Release crew");
});

test("anything that is not a chat is ignored", () => {
  for (const name of ["Copilot", "Quick views", "Mentions", "Drafts", "", "Chat", "Chat nobody"]) {
    assert.equal(parseChatName(name, NOW), undefined, name);
  }
});

test("muted chats are flagged", () => {
  const c = parseChatName("Unread Meeting Standup 8:00 AM Muted 7:05 AM", NOW)!;
  assert.equal(c.muted, true);
  assert.equal(c.title, "Standup 8:00 AM");
});

test("times: clock, dates, yesterday and weekdays", () => {
  assert.equal(parseWhen("9:15 AM", NOW), unix(new Date(2026, 11, 1, 9, 15)));
  // A clock time later than now must be from yesterday.
  assert.equal(parseWhen("11:45 PM", NOW), unix(new Date(2026, 10, 30, 23, 45)));
  assert.equal(parseWhen("11/29", NOW), unix(new Date(2026, 10, 29, 12)));
  // 29/11 can only be day/month.
  assert.equal(parseWhen("29/11", NOW), unix(new Date(2026, 10, 29, 12)));
  assert.equal(parseWhen("Yesterday", NOW), unix(new Date(2026, 10, 30, 12)));
  assert.equal(parseWhen("Fri", NOW), unix(new Date(2026, 10, 27, 12)));
  // A date later in the year than today belongs to last year.
  assert.equal(parseWhen("12/20", NOW), unix(new Date(2025, 11, 20, 12)));
});

test("pending chats are the unread, unmuted, non-meeting ones inside the date range", () => {
  const names = [
    "Unread Chat Lee, Sam (IN) Away 1:03 PM",
    "Chat Read, Alex (IN) Available 12:00 PM",
    "Unread Meeting Weekly sync 7:05 AM",
    "Unread Group Muted crew Muted 7:00 AM",
    "Unread Chat Old, Pat (IN) Away 10/01",
    "Unread Group Platform team, +3 11/29",
    "Copilot",
    "Unread Chat Lee, Sam (IN) Away 1:03 PM",
  ];
  const got = pendingFromNames(names, 7, NOW);
  assert.deepEqual(
    got.map((p) => p.topic),
    ["Lee, Sam (IN)", "Platform team, +3"],
  );
  assert.ok(got.every((p) => p.unread && p.webUrl.startsWith(OPEN_PREFIX)));
  assert.notEqual(got[0]!.chatId, got[1]!.chatId);
  // Stable ids, so a second sync does not look like new mail.
  assert.equal(pendingFromNames(names, 7, NOW)[0]!.chatId, got[0]!.chatId);
});

test("pending Teams chats become tasks in the plan", () => {
  const plan = buildPlan([], 7, NOW);
  addTeamsToPlan(plan, pendingFromNames(["Unread Chat Lee, Sam (IN) Away 1:03 PM"], 7, NOW), NOW);
  assert.equal(plan.teamsPending.length, 1);
  assert.equal(plan.teamsPending[0]!.sourceApp, "teams");
  assert.equal(plan.teamsPending[0]!.deepLink, `${OPEN_PREFIX}Lee, Sam (IN)`);
  assert.equal(plan.actionItems[0]!.title, "Reply in Teams: Lee, Sam (IN)");
});

// ---- talking to the Teams window ----

const fake =
  (reply: unknown, seen?: { env?: NodeJS.ProcessEnv; script?: string }): Exec =>
  async (_f, args, opts) => {
    if (seen) {
      seen.env = opts.env;
      seen.script = Buffer.from(args.at(-1)!, "base64").toString("utf16le");
    }
    return { stdout: JSON.stringify(reply), stderr: "" };
  };
const onlyWindows = process.platform === "win32" ? test : test.skip;

onlyWindows("tells the user what to do when Teams is not ready", async () => {
  const cases: [unknown, RegExp][] = [
    [{ running: false, window: false, names: [] }, /not running/],
    [{ running: true, window: false, names: [] }, /closed or minimised/],
    [{ running: true, window: true, names: ["Copilot", "Quick views"] }, /Chat tab/],
  ];
  for (const [reply, message] of cases) {
    const status = await new TeamsDesktop(fake(reply)).status();
    assert.equal(status.ready, false);
    assert.match(status.reason ?? "", message);
    await assert.rejects(new TeamsDesktop(fake(reply)).pendingChats(7), message);
  }
});

onlyWindows("is ready and lists unread chats when the chat list is visible", async () => {
  const reply = {
    running: true,
    window: true,
    names: ["Copilot", "Unread Chat Lee, Sam (IN) Away 1:03 PM"],
  };
  const t = new TeamsDesktop(fake(reply));
  assert.deepEqual(await t.status(), { ready: true });
  const todayChat = await t.pendingChats(30);
  assert.equal(todayChat.length, 1);
});

onlyWindows(
  "opening a chat passes the title through the environment, never the script",
  async () => {
    const seen: { env?: NodeJS.ProcessEnv; script?: string } = {};
    const evil = `x'; Remove-Item C:\\ -Recurse; '`;
    await new TeamsDesktop(fake({ opened: true }, seen)).openChat(evil);
    assert.equal(seen.env!.DAYFOLD_ACTION, "open");
    assert.equal(seen.env!.DAYFOLD_TITLE, evil);
    assert.ok(!seen.script!.includes("Remove-Item"));
  },
);

onlyWindows("opening a chat that is not listed, or has no title, is an error", async () => {
  await assert.rejects(
    new TeamsDesktop(fake({ opened: false })).openChat("Ghost"),
    /not in the Teams list/,
  );
  await assert.rejects(
    new TeamsDesktop(fake({ opened: true })).openChat("   "),
    /not a Teams chat/,
  );
});

onlyWindows("unreadable output becomes a clear error", async () => {
  const exec: Exec = async () => ({ stdout: "not json", stderr: "" });
  await assert.rejects(new TeamsDesktop(exec).status(), /unreadable/);
});
