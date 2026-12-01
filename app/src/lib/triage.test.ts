import { beforeEach, describe, expect, it } from "vitest";
import type { ActionItemDTO, MessageDTO, PlanStateDTO } from "../types";
import {
  applyDecisions,
  BULK_REASON,
  decisionOf,
  isAutoTask,
  loadDecisions,
  saveDecisions,
  sortMessages,
} from "./triage";

const msg = (id: string, over: Partial<MessageDTO> = {}): MessageDTO => ({
  id,
  sourceApp: "outlook",
  senderName: "Sam",
  snippet: "s",
  receivedAt: 100,
  ...over,
});
const task = (id: string, over: Partial<ActionItemDTO> = {}): ActionItemDTO => ({
  id,
  originType: "extracted",
  title: id,
  priority: "medium",
  isCompleted: false,
  ...over,
});

const plan = (): PlanStateDTO => ({
  urgentMessages: [msg("u1", { receivedAt: 300 })],
  actionMessages: [msg("a1", { receivedAt: 200 })],
  fyiMessages: [msg("f1", { receivedAt: 100 }), msg("bulk", { urgencyReason: BULK_REASON })],
  teamsPending: [msg("teams:1", { sourceApp: "teams", receivedAt: 400 })],
  actionItems: [
    task("task:u1", { sourceMessageId: "u1" }),
    task("task:a1", { sourceMessageId: "a1" }),
    task("typed-by-me", { sourceMessageId: "a1" }),
  ],
  thoughts: [task("thought", { originType: "thought" })],
});

beforeEach(() => localStorage.clear());

describe("auto-made tasks", () => {
  it("are recognised by their id and the message they point at", () => {
    expect(isAutoTask(task("task:x", { sourceMessageId: "x" }))).toBe(true);
    expect(isAutoTask(task("task:x"))).toBe(false);
    expect(isAutoTask(task("mine-1", { sourceMessageId: "x" }))).toBe(false);
  });

  it("stay hidden until the mail is marked as waiting on me", () => {
    const none = applyDecisions(plan(), {});
    expect(none.actionItems.map((t) => t.id)).toEqual(["typed-by-me"]);
    expect(none.thoughts).toHaveLength(1);

    const some = applyDecisions(plan(), { u1: "action", a1: "info" });
    expect(some.actionItems.map((t) => t.id)).toEqual(["task:u1", "typed-by-me"]);
  });

  it("never hide tasks the user made themselves", () => {
    const all = applyDecisions(plan(), { a1: "info", u1: "info" });
    expect(all.actionItems.map((t) => t.id)).toContain("typed-by-me");
  });
});

describe("sorting messages", () => {
  it("asks about everything except bulk mail, newest first", () => {
    const s = sortMessages(plan(), {});
    expect(s.undecided.map((m) => m.id)).toEqual(["teams:1", "u1", "a1", "f1"]);
    expect(s.info.map((m) => m.id)).toEqual(["bulk"]);
    expect(s.action).toEqual([]);
  });

  it("moves messages by the user's decision, which beats the bulk filing", () => {
    const s = sortMessages(plan(), { u1: "action", f1: "info", bulk: "commitment" });
    expect(s.action.map((m) => m.id)).toEqual(["u1"]);
    expect(s.commitment.map((m) => m.id)).toEqual(["bulk"]);
    expect(s.info.map((m) => m.id)).toEqual(["f1"]);
    expect(s.undecided.map((m) => m.id)).toEqual(["teams:1", "a1"]);
  });

  it("lists a message once even if several buckets contain it", () => {
    const p = plan();
    p.fyiMessages = [...(p.fyiMessages ?? []), msg("u1")];
    const total = Object.values(sortMessages(p, {})).flat();
    expect(total.filter((m) => m.id === "u1")).toHaveLength(1);
  });

  it("decisionOf answers only for decided or bulk messages", () => {
    expect(decisionOf(msg("x"), {})).toBeUndefined();
    expect(decisionOf(msg("x", { urgencyReason: BULK_REASON }), {})).toBe("info");
    expect(decisionOf(msg("x", { urgencyReason: BULK_REASON }), { x: "waiting" })).toBe("waiting");
  });
});

describe("the four categories", () => {
  it("only action and commitment put a task on the list", () => {
    for (const d of ["action", "commitment"] as const)
      expect(applyDecisions(plan(), { u1: d }).actionItems.map((t) => t.id)).toContain("task:u1");
    for (const d of ["waiting", "info"] as const)
      expect(applyDecisions(plan(), { u1: d }).actionItems.map((t) => t.id)).not.toContain(
        "task:u1",
      );
  });

  it("puts a waiting message in its own bucket", () => {
    const s = sortMessages(plan(), { a1: "waiting" });
    expect(s.waiting.map((m) => m.id)).toEqual(["a1"]);
  });

  it("reads answers saved by earlier versions: mine means need my action", () => {
    localStorage.setItem("dayfold.triage.v1", JSON.stringify({ a: "mine", b: "info" }));
    expect(loadDecisions()).toEqual({ a: "action", b: "info" });
  });
});

describe("saved decisions", () => {
  it("round-trip", () => {
    saveDecisions({ a: "action", b: "info" });
    expect(loadDecisions()).toEqual({ a: "action", b: "info" });
  });

  it("survive corrupt or hostile storage", () => {
    for (const bad of ["{oops", "[]", "null", '"x"', '{"a":"maybe","b":5,"c":"mine"}']) {
      localStorage.setItem("dayfold.triage.v1", bad);
      const d = loadDecisions();
      expect(
        Object.values(d).every((v) => ["action", "commitment", "waiting", "info"].includes(v)),
      ).toBe(true);
    }
    expect(loadDecisions()).toEqual({ c: "action" });
  });

  it("do not crash when storage is blocked", () => {
    const set = Storage.prototype.setItem;
    Storage.prototype.setItem = () => {
      throw new Error("blocked");
    };
    expect(() => saveDecisions({ a: "action" })).not.toThrow();
    Storage.prototype.setItem = set;
  });
});
