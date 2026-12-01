import { describe, expect, it } from "vitest";
import type { ActionItemDTO } from "../types";
import { groupKey, groupOpenTasks, initials, relativeTime, startOfDay } from "./plan";

const now = Math.floor(new Date(2025, 0, 8, 10, 0).getTime() / 1000); // Wed 10:00 local
const today = startOfDay(now);
const DAY = 86_400;

const task = (id: string, over: Partial<ActionItemDTO> = {}): ActionItemDTO => ({
  id,
  originType: "extracted",
  title: id,
  priority: "medium",
  isCompleted: false,
  ...over,
});

describe("task grouping", () => {
  it("buckets by due date", () => {
    expect(groupKey(task("a", { dueDate: today - 1 }), now)).toBe("overdue");
    expect(groupKey(task("b", { dueDate: today + 3600 }), now)).toBe("today");
    expect(groupKey(task("c", { dueDate: today + 3 * DAY }), now)).toBe("thisWeek");
    expect(groupKey(task("d", { dueDate: today + 30 * DAY }), now)).toBe("later");
    expect(groupKey(task("e"), now)).toBe("anytime");
  });

  it("omits done tasks and empty groups, and sorts by priority", () => {
    const groups = groupOpenTasks(
      [
        task("low", { priority: "low" }),
        task("urgent", { priority: "urgent" }),
        task("done", { isCompleted: true }),
        task("late", { dueDate: today - 10 }),
      ],
      now,
    );
    expect(groups.map((g) => g.key)).toEqual(["overdue", "anytime"]);
    expect(groups[1]?.items.map((i) => i.id)).toEqual(["urgent", "low"]);
  });
});

describe("formatting", () => {
  it("formats relative times", () => {
    expect(relativeTime(now - 10, now)).toBe("just now");
    expect(relativeTime(now - 300, now)).toBe("5m ago");
    expect(relativeTime(now - 7200, now)).toBe("2h ago");
    expect(relativeTime(today - 3600, now)).toBe("11h ago");
    expect(relativeTime(now - 25 * 3600, now)).toBe("Yesterday");
  });

  it("builds initials", () => {
    expect(initials("Priya Nair")).toBe("PN");
    expect(initials("cher")).toBe("C");
    expect(initials("")).toBe("?");
  });
});
