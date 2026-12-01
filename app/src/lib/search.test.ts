import { describe, expect, it } from "vitest";
import type { ActionItemDTO, MessageDTO } from "../types";
import { highlight, searchAll } from "./search";

const now = 1_700_000_000;
const task = (id: string, title: string, over: Partial<ActionItemDTO> = {}): ActionItemDTO => ({
  id,
  originType: "thought",
  title,
  priority: "medium",
  isCompleted: false,
  ...over,
});
const mail = (id: string, subject: string, senderName: string): MessageDTO => ({
  id,
  sourceApp: "outlook",
  subject,
  senderName,
  snippet: "body text",
  receivedAt: now - 100,
});

const tasks = [
  task("a", "Reply to legal about contract", { sourceMessageId: "m1", priority: "urgent" }),
  task("b", "Book venue for offsite"),
  task("c", "Contract archive cleanup", { isCompleted: true }),
  task("d", "Budget review", { notes: "check contract numbers" }),
];
const messages = [mail("m1", "Contract sign-off", "Priya Nair"), mail("m2", "Lunch", "Sam")];

describe("searchAll", () => {
  it("ranks title matches above notes and includes completed tasks", () => {
    const { tasks: hits } = searchAll("contract", tasks, messages, now);
    expect(hits.map((h) => h.task.id)).toEqual(["a", "c", "d"]);
  });

  it("requires every word to match and searches the source email", () => {
    expect(searchAll("priya legal", tasks, messages, now).tasks.map((h) => h.task.id)).toEqual([
      "a",
    ]);
    expect(searchAll("priya venue", tasks, messages, now).tasks).toHaveLength(0);
  });

  it("matches by priority and status words", () => {
    expect(searchAll("urgent", tasks, messages, now).tasks.map((h) => h.task.id)).toEqual(["a"]);
    expect(searchAll("done", tasks, messages, now).tasks.map((h) => h.task.id)).toEqual(["c"]);
  });

  it("searches mail by sender and subject", () => {
    expect(searchAll("sam", tasks, messages, now).mail.map((h) => h.message.id)).toEqual(["m2"]);
  });

  it("returns pressing open tasks for an empty query", () => {
    const { tasks: hits, mail: m } = searchAll("", tasks, messages, now);
    expect(hits[0]?.task.id).toBe("a");
    expect(hits.some((h) => h.task.isCompleted)).toBe(false);
    expect(m).toHaveLength(0);
  });
});

describe("highlight", () => {
  it("marks matched segments case-insensitively", () => {
    expect(highlight("Contract sign-off", "contract")).toEqual([
      { text: "Contract", match: true },
      { text: " sign-off", match: false },
    ]);
    expect(highlight("a+b", "+")).toEqual([
      { text: "a", match: false },
      { text: "+", match: true },
      { text: "b", match: false },
    ]);
  });
});
