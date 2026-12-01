import type { ActionItemDTO, MessageDTO } from "../types";
import { STATUS_STYLE, statusRank, taskStatus } from "./taskStatus";

export interface TaskHit {
  kind: "task";
  task: ActionItemDTO;
  score: number;
}
export interface MailHit {
  kind: "mail";
  message: MessageDTO;
  score: number;
}

const PRIORITY_RANK = { urgent: 0, high: 1, medium: 2, low: 3 } as const;

export const tokenize = (q: string) =>
  q
    .toLowerCase()
    .split(/\s+/)
    .map((t) => t.trim())
    .filter(Boolean);

/**
 * Scores a document made of weighted fields. Every token must appear in some
 * field (AND search). Title hits and prefix hits score higher.
 */
function score(tokens: string[], fields: [text: string | undefined, weight: number][]): number {
  let total = 0;
  for (const tok of tokens) {
    let best = 0;
    for (const [text, weight] of fields) {
      if (!text) continue;
      const t = text.toLowerCase();
      const i = t.indexOf(tok);
      if (i < 0) continue;
      const wordStart = i === 0 || /\W/.test(t[i - 1]!);
      best = Math.max(best, weight * (wordStart ? 2 : 1));
    }
    if (best === 0) return 0;
    total += best;
  }
  return total;
}

/** Global search across every task (open and done) and every synced email. */
export function searchAll(
  query: string,
  tasks: ActionItemDTO[],
  messages: MessageDTO[],
  nowSec: number,
  limits = { tasks: 8, mail: 5 },
): { tasks: TaskHit[]; mail: MailHit[] } {
  const tokens = tokenize(query);
  const byId = new Map(messages.map((m) => [m.id, m]));

  if (tokens.length === 0) {
    // No query: the most pressing open work.
    const open = tasks
      .filter((t) => !t.isCompleted)
      .sort(
        (a, b) =>
          statusRank(taskStatus(a, nowSec)) - statusRank(taskStatus(b, nowSec)) ||
          PRIORITY_RANK[a.priority] - PRIORITY_RANK[b.priority],
      )
      .slice(0, 6)
      .map<TaskHit>((task) => ({ kind: "task", task, score: 0 }));
    return { tasks: open, mail: [] };
  }

  const taskHits = tasks
    .map<TaskHit>((task) => {
      const src = task.sourceMessageId ? byId.get(task.sourceMessageId) : undefined;
      return {
        kind: "task",
        task,
        score: score(tokens, [
          [task.title, 6],
          [task.notes, 2],
          [task.priority, 3],
          [STATUS_STYLE[taskStatus(task, nowSec)].label, 3],
          [src?.senderName, 2],
          [src?.subject, 2],
          [task.sourceMessageId ? "mail email outlook" : "personal mine", 1],
        ]),
      };
    })
    .filter((h) => h.score > 0)
    .sort((a, b) => b.score - a.score || Number(a.task.isCompleted) - Number(b.task.isCompleted))
    .slice(0, limits.tasks);

  const mailHits = messages
    .map<MailHit>((message) => ({
      kind: "mail",
      message,
      score: score(tokens, [
        [message.subject, 5],
        [message.senderName, 4],
        [message.snippet, 1],
      ]),
    }))
    .filter((h) => h.score > 0)
    .sort((a, b) => b.score - a.score || b.message.receivedAt - a.message.receivedAt)
    .slice(0, limits.mail);

  return { tasks: taskHits, mail: mailHits };
}

/** Splits `text` into plain and matched segments for highlighting. */
export function highlight(text: string, query: string): { text: string; match: boolean }[] {
  const tokens = tokenize(query).filter((t) => t.length > 0);
  if (!tokens.length) return [{ text, match: false }];
  const escaped = tokens.map((t) => t.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"));
  const re = new RegExp(`(${escaped.join("|")})`, "gi");
  return text
    .split(re)
    .filter(Boolean)
    .map((part) => ({ text: part, match: tokens.includes(part.toLowerCase()) }));
}
