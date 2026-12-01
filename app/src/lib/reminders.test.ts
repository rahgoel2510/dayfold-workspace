import { beforeEach, describe, expect, it } from "vitest";
import type { ActionItemDTO, MessageDTO, PlanStateDTO } from "../types";
import {
  buildReminders,
  isSnoozed,
  loadSnoozes,
  saveSnoozes,
  untilTomorrowMorning,
} from "./reminders";

const NOW = 1_800_000_000;
const H = 3600;
const D = 86400;

const msg = (id: string, ageSec: number, over: Partial<MessageDTO> = {}): MessageDTO => ({
  id,
  sourceApp: "outlook",
  senderName: "Sam",
  subject: `Subject ${id}`,
  snippet: "s",
  receivedAt: NOW - ageSec,
  ...over,
});
const task = (id: string, over: Partial<ActionItemDTO> = {}): ActionItemDTO => ({
  id,
  originType: "extracted",
  title: `Task ${id}`,
  priority: "medium",
  isCompleted: false,
  ...over,
});
const plan = (over: Partial<PlanStateDTO> = {}): PlanStateDTO => ({
  urgentMessages: [],
  actionItems: [],
  thoughts: [],
  ...over,
});

beforeEach(() => localStorage.clear());

describe("task reminders", () => {
  it("flags overdue tasks and tasks due within a day, and nothing else", () => {
    const r = buildReminders(
      plan({
        actionItems: [
          task("late", { dueDate: NOW - 3 * H }),
          task("soon", { dueDate: NOW + 5 * H }),
          task("later", { dueDate: NOW + 3 * D }),
          task("none"),
          task("done", { dueDate: NOW - D, isCompleted: true }),
        ],
      }),
      {},
      NOW,
    );
    expect(r.map((x) => [x.id, x.kind, x.detail])).toEqual([
      ["overdue:late", "overdue", "Overdue by 3h"],
      ["due:soon", "due", "Due in 5h"],
    ]);
  });

  it("puts overdue first, then due, each oldest first", () => {
    const r = buildReminders(
      plan({
        actionItems: [
          task("d2", { dueDate: NOW + 8 * H }),
          task("o2", { dueDate: NOW - H }),
          task("d1", { dueDate: NOW + 2 * H }),
          task("o1", { dueDate: NOW - 2 * D }),
        ],
      }),
      {},
      NOW,
    );
    expect(r.map((x) => x.id)).toEqual(["overdue:o1", "overdue:o2", "due:d1", "due:d2"]);
  });
});

describe("pending actions", () => {
  const withMail = (ageDays: number) =>
    plan({
      actionMessages: [msg("m1", ageDays * D)],
      actionItems: [task("t1", { sourceMessageId: "m1" })],
    });

  it("remind about filed action mail left untouched for two days", () => {
    const r = buildReminders(withMail(3), { m1: "action" }, NOW);
    expect(r).toHaveLength(1);
    expect(r[0]).toMatchObject({ kind: "pending", taskId: "t1" });
    expect(r[0]?.detail).toContain("3d");
  });

  it("stay quiet for recent mail, planned tasks and mail not filed as action", () => {
    expect(buildReminders(withMail(1), { m1: "action" }, NOW)).toEqual([]);
    expect(buildReminders(withMail(3), { m1: "info" }, NOW)).toEqual([]);
    expect(buildReminders(withMail(3), {}, NOW)).toEqual([]);
    const planned = withMail(3);
    planned.actionItems = [task("t1", { sourceMessageId: "m1", scheduledStart: NOW + H })];
    expect(buildReminders(planned, { m1: "action" }, NOW)).toEqual([]);
  });
});

describe("follow-ups", () => {
  const waiting = (ageDays: number) => plan({ actionMessages: [msg("w1", ageDays * D)] });

  it("remind when mail you are waiting on has had no answer for two days", () => {
    const r = buildReminders(waiting(4), { w1: "waiting" }, NOW);
    expect(r).toEqual([
      expect.objectContaining({
        id: "followup:w1",
        kind: "followup",
        messageId: "w1",
        title: "Subject w1",
      }),
    ]);
    expect(r[0]?.detail).toBe("No reply for 4d. Nudge Sam?");
  });

  it("wait their turn, and go away once the mail is filed another way", () => {
    expect(buildReminders(waiting(1), { w1: "waiting" }, NOW)).toEqual([]);
    expect(buildReminders(waiting(4), { w1: "info" }, NOW)).toEqual([]);
    expect(buildReminders(waiting(4), {}, NOW)).toEqual([]);
  });

  it("sort after due tasks and before pending ones", () => {
    const p = plan({
      actionMessages: [msg("w1", 5 * D), msg("m1", 3 * D)],
      actionItems: [task("t1", { sourceMessageId: "m1" }), task("late", { dueDate: NOW - H })],
    });
    const kinds = buildReminders(p, { w1: "waiting", m1: "action" }, NOW).map((x) => x.kind);
    expect(kinds).toEqual(["overdue", "followup", "pending"]);
  });
});

describe("snoozing", () => {
  it("a snooze hides a reminder until it ends", () => {
    expect(isSnoozed({ a: NOW + 60 }, "a", NOW)).toBe(true);
    expect(isSnoozed({ a: NOW - 1 }, "a", NOW)).toBe(false);
    expect(isSnoozed({}, "a", NOW)).toBe(false);
  });

  it("is saved, minus the ones that already ended", () => {
    saveSnoozes({ keep: NOW + D, gone: NOW - D }, NOW);
    expect(loadSnoozes()).toEqual({ keep: NOW + D });
  });

  it("survives corrupt storage", () => {
    for (const bad of ["{oops", "[]", "null", '{"a":"x","b":5}']) {
      localStorage.setItem("dayfold.reminders.v1", bad);
      const s = loadSnoozes();
      expect(Object.values(s).every((v) => typeof v === "number")).toBe(true);
    }
  });

  it("tomorrow morning is 8:00 on the next day", () => {
    const t = untilTomorrowMorning(NOW);
    const d = new Date(t * 1000);
    expect(d.getHours()).toBe(8);
    expect(t).toBeGreaterThan(NOW);
    expect(t - NOW).toBeLessThanOrEqual(2 * D);
  });
});
