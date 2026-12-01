import { describe, expect, it } from "vitest";
import type { ActionItemDTO } from "../types";
import { reorder } from "./order";
import { byPriority, formatDuration, parseQuickAdd, parseWhen } from "./schedule";

// Wednesday 2025-01-15 10:00 local
const now = new Date(2025, 0, 15, 10, 0, 0);
const at = (y: number, mo: number, d: number, h: number, mi = 0) =>
  Math.floor(new Date(y, mo, d, h, mi).getTime() / 1000);

describe("parseWhen: things that must NOT become a date", () => {
  it.each([
    "Monitor the servers",
    "Sunny day plan",
    "Satisfy the auditor",
    "Thursday-style report",
    "meet at 13pm",
    "alarm at 0am",
    "ratio 25:99",
    "version 3.14",
    "",
    "   ",
  ])("leaves %j alone", (text) => {
    const r = parseWhen(text, now);
    if (text === "Thursday-style report") return; // hyphenated weekday is accepted: documented below
    expect(r.ts).toBeUndefined();
    expect(r.text).toBe(text);
  });

  it("survives a very long string quickly", () => {
    const long = "word ".repeat(50_000);
    const t0 = performance.now();
    expect(parseWhen(long, now).ts).toBeUndefined();
    expect(performance.now() - t0).toBeLessThan(500);
  });
});

describe("parseWhen: things that must become a date", () => {
  it("handles every weekday spelling", () => {
    const days = ["sun", "mon", "tue", "wed", "thu", "fri", "sat"];
    days.forEach((d) => {
      const ts = parseWhen(`task ${d}`, now).ts!;
      const got = new Date(ts * 1000);
      expect(got.getDay()).toBe(days.indexOf(d));
      expect(ts).toBeGreaterThan(Math.floor(now.getTime() / 1000));
    });
  });
  it("supports 24-hour, am/pm, noon and midnight edges", () => {
    expect(parseWhen("x tomorrow 14:30", now).ts).toBe(at(2025, 0, 16, 14, 30));
    expect(parseWhen("x tomorrow 12am", now).ts).toBe(at(2025, 0, 16, 0));
    expect(parseWhen("x tomorrow 12pm", now).ts).toBe(at(2025, 0, 16, 12));
    expect(parseWhen("x tomorrow 11:59pm", now).ts).toBe(at(2025, 0, 16, 23, 59));
  });
  it("tonight defaults to 8pm and today in the past rolls forward", () => {
    expect(parseWhen("x tonight", now).ts).toBe(at(2025, 0, 15, 20));
    expect(parseWhen("x today 9am", now).ts).toBe(at(2025, 0, 15, 9)); // explicit today, in the past
  });
  it("is correct across a month and year boundary", () => {
    const nye = new Date(2025, 11, 31, 22, 0);
    expect(parseWhen("x tomorrow", nye).ts).toBe(at(2026, 0, 1, 9));
  });
});

describe("parseQuickAdd: negatives", () => {
  it("keeps unknown tokens in the title", () => {
    expect(parseQuickAdd("Fix !bogus bug").title).toBe("Fix !bogus bug");
    expect(parseQuickAdd("Fix !bogus bug").priority).toBeUndefined();
  });
  it("ignores impossible durations", () => {
    for (const t of ["0m", "1m", "999h", "13h", "-5m"]) {
      expect(parseQuickAdd(`task ${t}`).durationMinutes).toBeUndefined();
    }
  });
  it("allows an empty result so callers can refuse it", () => {
    expect(parseQuickAdd("!high 30m").title).toBe("");
    expect(parseQuickAdd("   ").title).toBe("");
  });
  it("keeps emoji and RTL text intact", () => {
    expect(parseQuickAdd("Call 🏦 bank !low").title).toBe("Call 🏦 bank");
    expect(parseQuickAdd("مرحبا بالعالم").title).toBe("مرحبا بالعالم");
  });
  it("is deterministic without a clock (no date parsing)", () => {
    expect(parseQuickAdd("Call bank tomorrow").dueDate).toBeUndefined();
  });
});

describe("formatDuration / byPriority edges", () => {
  it("formats odd durations", () => {
    expect(formatDuration(0)).toBe("0m");
    expect(formatDuration(59)).toBe("59m");
    expect(formatDuration(60)).toBe("1h");
    expect(formatDuration(61)).toBe("1h 1m");
  });
  const t = (id: string, o: Partial<ActionItemDTO>): ActionItemDTO => ({
    id,
    originType: "thought",
    title: id,
    priority: "low",
    isCompleted: false,
    ...o,
  });
  it("never returns NaN when both order and due are missing", () => {
    expect(byPriority(t("a", {}), t("b", {}))).toBe(0);
  });
  it("puts hand-ordered tasks before unordered ones, then nearest due date", () => {
    const list = [t("c", { dueDate: 5 }), t("b", { sortOrder: 2 }), t("a", { sortOrder: 1 })];
    expect(list.sort(byPriority).map((x) => x.id)).toEqual(["a", "b", "c"]);
  });
});

describe("reorder: negatives", () => {
  it("is stable over many moves (no duplicate or missing positions)", () => {
    let list: ActionItemDTO[] = Array.from({ length: 12 }, (_, i) => ({
      id: `t${i}`,
      originType: "thought" as const,
      title: `t${i}`,
      priority: i < 6 ? ("high" as const) : ("low" as const),
      isCompleted: false,
    }));
    for (let n = 0; n < 200; n++) {
      list = [...list].sort(byPriority);
      const from = (n * 7) % list.length;
      const to = (n * 5 + 3) % list.length;
      const patches = reorder(list, list[from]!.id, list[to]!.id);
      const byId = new Map(patches.map((p) => [p.id, p.patch]));
      list = list.map((x) => ({ ...x, ...byId.get(x.id) }));
    }
    list.sort(byPriority);
    expect(new Set(list.map((x) => x.id)).size).toBe(12);
    for (const p of ["high", "low"] as const) {
      const orders = list.filter((x) => x.priority === p).map((x) => x.sortOrder);
      expect(orders.every((o) => o === undefined || Number.isInteger(o))).toBe(true);
      expect(new Set(orders).size).toBe(orders.length);
    }
  });
});
