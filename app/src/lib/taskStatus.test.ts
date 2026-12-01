import { describe, expect, it } from "vitest";
import type { ActionItemDTO } from "../types";
import { boardColumn, currentSlot, nextSlot, taskStatus } from "./taskStatus";

const now = 1_700_000_000;
const t = (over: Partial<ActionItemDTO> = {}): ActionItemDTO => ({
  id: "x",
  originType: "thought",
  title: "x",
  priority: "medium",
  isCompleted: false,
  durationMinutes: 30,
  ...over,
});

describe("taskStatus", () => {
  it("derives status from completion, schedule and due date", () => {
    expect(taskStatus(t({ isCompleted: true, dueDate: now - 10 }), now)).toBe("done");
    expect(taskStatus(t({ scheduledStart: now - 60 }), now)).toBe("inProgress");
    expect(taskStatus(t({ scheduledStart: now + 3600 }), now)).toBe("scheduled");
    expect(taskStatus(t({ dueDate: now - 1 }), now)).toBe("overdue");
    expect(taskStatus(t({ scheduledStart: now - 7200 }), now)).toBe("todo");
    expect(taskStatus(t(), now)).toBe("todo");
  });

  it("maps overdue to the To do column", () => {
    expect(boardColumn("overdue")).toBe("todo");
    expect(boardColumn("done")).toBe("done");
  });

  it("rounds to quarter-hour slots", () => {
    expect(nextSlot(now) % 900).toBe(0);
    expect(nextSlot(now)).toBeGreaterThan(now);
    expect(currentSlot(now)).toBeLessThanOrEqual(now);
    expect(now - currentSlot(now)).toBeLessThan(900);
  });
});
