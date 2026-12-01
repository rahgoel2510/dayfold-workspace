import { describe, expect, it } from "vitest";
import type { ActionItemDTO } from "../types";
import {
  HOUR_PX,
  addDays,
  atMinute,
  dayStart,
  formatDuration,
  layoutDay,
  minuteAtOffset,
  parseQuickAdd,
  parseWhen,
  plannedMinutes,
  weekStart,
} from "./schedule";

const day = Math.floor(new Date(2025, 0, 8, 12).getTime() / 1000); // Wed
const task = (id: string, h: number, m: number, dur: number): ActionItemDTO => ({
  id,
  originType: "thought",
  title: id,
  priority: "medium",
  isCompleted: false,
  scheduledStart: atMinute(day, h * 60 + m),
  durationMinutes: dur,
});

describe("time helpers", () => {
  it("snaps timeline offsets to 15 minutes within the visible day", () => {
    expect(minuteAtOffset(0)).toBe(6 * 60);
    expect(minuteAtOffset(HOUR_PX * 3 + 10)).toBe(9 * 60 + 15);
    expect(minuteAtOffset(-50)).toBe(6 * 60);
    expect(minuteAtOffset(99_999)).toBe(23 * 60 - 15);
  });

  it("finds Monday as week start", () => {
    expect(new Date(weekStart(day) * 1000).getDay()).toBe(1);
    expect(addDays(dayStart(day), 1) - dayStart(day)).toBeGreaterThan(80_000);
  });

  it("formats durations", () => {
    expect(formatDuration(45)).toBe("45m");
    expect(formatDuration(90)).toBe("1h 30m");
    expect(formatDuration(120)).toBe("2h");
  });
});

describe("layoutDay", () => {
  it("puts overlapping tasks in separate lanes and others full width", () => {
    const blocks = layoutDay(
      [task("a", 9, 0, 60), task("b", 9, 30, 30), task("c", 11, 0, 30)],
      day,
    );
    const byId = Object.fromEntries(blocks.map((b) => [b.task.id, b]));
    expect(byId.a?.lanes).toBe(2);
    expect(byId.b?.lane).toBe(1);
    expect(byId.c?.lanes).toBe(1);
    expect(byId.a?.top).toBe(3 * HOUR_PX);
    expect(byId.a?.height).toBe(HOUR_PX);
  });

  it("ignores tasks on other days and sums planned time", () => {
    const other = { ...task("x", 9, 0, 60), scheduledStart: addDays(day, 1) };
    expect(layoutDay([other], day)).toHaveLength(0);
    expect(plannedMinutes([task("a", 9, 0, 60), task("b", 10, 0, 30), other], day)).toBe(90);
  });
});

describe("parseWhen", () => {
  // Wednesday 2025-01-15 10:00 local
  const now = new Date(2025, 0, 15, 10, 0, 0);
  const at = (d: Date | undefined) => (d ? Math.floor(d.getTime() / 1000) : undefined);

  it("parses weekday plus time and strips the phrase", () => {
    const r = parseWhen("Review sales deck Friday 2pm", now);
    expect(r.text).toBe("Review sales deck");
    expect(r.ts).toBe(at(new Date(2025, 0, 17, 14, 0)));
  });
  it("defaults a bare day to 9am", () => {
    expect(parseWhen("Call bank tomorrow", now).ts).toBe(at(new Date(2025, 0, 16, 9, 0)));
  });
  it("rolls a past time to tomorrow and a same weekday to next week", () => {
    expect(parseWhen("stand up at 9am", now).ts).toBe(at(new Date(2025, 0, 16, 9, 0)));
    expect(parseWhen("retro wednesday 4pm", now).ts).toBe(at(new Date(2025, 0, 15, 16, 0)));
    expect(parseWhen("retro wednesday 8am", now).ts).toBe(at(new Date(2025, 0, 22, 8, 0)));
  });
  it("leaves plain text alone", () => {
    expect(parseWhen("Plain task", now)).toEqual({ text: "Plain task" });
  });
});

describe("parseQuickAdd", () => {
  it("extracts priority and duration tokens", () => {
    expect(parseQuickAdd("Call bank !high 30m")).toEqual({
      title: "Call bank",
      priority: "high",
      durationMinutes: 30,
    });
    expect(parseQuickAdd("Write plan 1.5h").durationMinutes).toBe(90);
    expect(parseQuickAdd("Plain task")).toEqual({ title: "Plain task" });
  });
});
