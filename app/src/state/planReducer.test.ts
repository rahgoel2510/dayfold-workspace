import { describe, expect, it } from "vitest";
import type { ActionItemDTO, MessageDTO } from "../types";
import { initialModel, planReducer, type PlanModel } from "./planReducer";

const msg = (id: string, receivedAt: number): MessageDTO => ({
  id,
  sourceApp: "outlook",
  senderName: "A",
  snippet: "s",
  receivedAt,
});

const task = (id: string, over: Partial<ActionItemDTO> = {}): ActionItemDTO => ({
  id,
  originType: "thought",
  title: id,
  priority: "low",
  isCompleted: false,
  ...over,
});

const ready = (over: Partial<PlanModel["plan"]> = {}): PlanModel => ({
  ...initialModel,
  status: "ready",
  plan: { urgentMessages: [], actionItems: [], thoughts: [], ...over },
});

describe("planReducer", () => {
  it("starts in loading state", () => {
    expect(initialModel.status).toBe("loading");
  });

  it("removes and restores a message in newest-first order", () => {
    const start = ready({ urgentMessages: [msg("new", 20), msg("old", 10)] });
    const removed = planReducer(start, { type: "message_removed", id: "new" });
    expect(removed.plan.urgentMessages.map((m) => m.id)).toEqual(["old"]);
    const restored = planReducer(removed, { type: "message_restored", message: msg("new", 20) });
    expect(restored.plan.urgentMessages.map((m) => m.id)).toEqual(["new", "old"]);
  });

  it("does not duplicate a restored message", () => {
    const start = ready({ urgentMessages: [msg("a", 1)] });
    expect(planReducer(start, { type: "message_restored", message: msg("a", 1) })).toBe(start);
  });

  it("puts items into the list matching their origin, replacing by id", () => {
    let m = planReducer(ready(), { type: "item_put", item: task("t") });
    m = planReducer(m, { type: "item_put", item: task("e", { originType: "extracted" }) });
    expect(m.plan.thoughts.map((t) => t.id)).toEqual(["t"]);
    expect(m.plan.actionItems.map((t) => t.id)).toEqual(["e"]);
    m = planReducer(m, { type: "item_put", item: task("t", { isCompleted: true }) });
    expect(m.plan.thoughts).toHaveLength(1);
    expect(m.plan.thoughts[0]?.isCompleted).toBe(true);
    m = planReducer(m, { type: "item_removed", id: "e" });
    expect(m.plan.actionItems).toHaveLength(0);
  });

  it("tracks sync state and notices", () => {
    const syncing = planReducer(initialModel, { type: "syncing", value: true });
    expect(syncing.syncing).toBe(true);
    const withNotice = planReducer(initialModel, { type: "notice", text: "boom" });
    expect(withNotice.notice).toBe("boom");
    expect(planReducer(withNotice, { type: "notice_dismissed" }).notice).toBeUndefined();
  });
});
