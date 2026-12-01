import { allMessages, allTasks } from "../state/planReducer";
import type { MessageDTO, PlanStateDTO } from "../types";
import { decisionOf, makesTask, type Decisions } from "./triage";

/**
 * Smart reminders, worked out from what is on screen. Nothing is guessed from message text:
 *   overdue   a task past its due date
 *   due       a task due in the next day
 *   pending   mail you filed as needing action or a commitment, still untouched after a couple of days
 *   followup  mail you are waiting on, with no answer filed for a couple of days
 */
export type ReminderKind = "overdue" | "due" | "pending" | "followup";

export interface Reminder {
  /** Stable, so a snooze survives a reload. */
  id: string;
  kind: ReminderKind;
  title: string;
  detail: string;
  taskId?: string;
  messageId?: string;
}

export interface ReminderOptions {
  dueSoonHours: number;
  pendingDays: number;
  followUpDays: number;
}

export const DEFAULT_REMINDER_OPTIONS: ReminderOptions = {
  dueSoonHours: 24,
  pendingDays: 2,
  followUpDays: 2,
};

const HOUR = 3600;
const DAY = 86400;
const ORDER: Record<ReminderKind, number> = { overdue: 0, due: 1, followup: 2, pending: 3 };

const span = (sec: number) => {
  if (sec < HOUR) return `${Math.max(1, Math.round(sec / 60))}m`;
  if (sec < DAY) return `${Math.round(sec / HOUR)}h`;
  return `${Math.floor(sec / DAY)}d`;
};

/** `plan` is the plan after decisions are applied (tasks you have not accepted are hidden). */
export function buildReminders(
  plan: PlanStateDTO,
  decisions: Decisions,
  nowSec: number,
  opts: ReminderOptions = DEFAULT_REMINDER_OPTIONS,
): Reminder[] {
  const out: (Reminder & { rank: number })[] = [];
  const messages = new Map<string, MessageDTO>(allMessages(plan).map((m) => [m.id, m]));
  const overdueMail = new Set<string>();

  for (const t of allTasks(plan)) {
    if (t.isCompleted) continue;
    if (t.dueDate !== undefined && t.dueDate < nowSec) {
      out.push({
        id: `overdue:${t.id}`,
        kind: "overdue",
        title: t.title,
        detail: `Overdue by ${span(nowSec - t.dueDate)}`,
        taskId: t.id,
        rank: t.dueDate,
      });
      if (t.sourceMessageId) overdueMail.add(t.sourceMessageId);
    } else if (t.dueDate !== undefined && t.dueDate - nowSec <= opts.dueSoonHours * HOUR) {
      out.push({
        id: `due:${t.id}`,
        kind: "due",
        title: t.title,
        detail: `Due in ${span(t.dueDate - nowSec)}`,
        taskId: t.id,
        rank: t.dueDate,
      });
    } else if (t.sourceMessageId && t.dueDate === undefined && t.scheduledStart === undefined) {
      const m = messages.get(t.sourceMessageId);
      if (
        m &&
        makesTask(decisionOf(m, decisions)) &&
        nowSec - m.receivedAt >= opts.pendingDays * DAY
      ) {
        out.push({
          id: `pending:${t.id}`,
          kind: "pending",
          title: t.title,
          detail: `Waiting on you for ${span(nowSec - m.receivedAt)}, not planned yet`,
          taskId: t.id,
          rank: m.receivedAt,
        });
      }
    }
  }

  for (const m of messages.values()) {
    if (decisionOf(m, decisions) !== "waiting") continue;
    if (nowSec - m.receivedAt < opts.followUpDays * DAY) continue;
    out.push({
      id: `followup:${m.id}`,
      kind: "followup",
      title: m.subject ?? `Message from ${m.senderName}`,
      detail: `No reply for ${span(nowSec - m.receivedAt)}. Nudge ${m.senderName}?`,
      messageId: m.id,
      rank: m.receivedAt,
    });
  }

  return out
    .sort((a, b) => ORDER[a.kind] - ORDER[b.kind] || a.rank - b.rank || a.id.localeCompare(b.id))
    .map((r) => {
      const { rank, ...rest } = r;
      return rank === undefined ? r : rest;
    });
}

// ---- snoozing ----

const KEY = "dayfold.reminders.v1";
export type Snoozes = Record<string, number>;

export function loadSnoozes(): Snoozes {
  try {
    const raw = JSON.parse(localStorage.getItem(KEY) ?? "{}") as unknown;
    if (!raw || typeof raw !== "object" || Array.isArray(raw)) return {};
    const out: Snoozes = {};
    for (const [id, until] of Object.entries(raw))
      if (typeof until === "number" && Number.isFinite(until)) out[id] = until;
    return out;
  } catch {
    return {};
  }
}

export function saveSnoozes(s: Snoozes, nowSec: number): void {
  try {
    // Forget snoozes that have ended so the list does not grow forever.
    const live = Object.fromEntries(Object.entries(s).filter(([, until]) => until > nowSec));
    localStorage.setItem(KEY, JSON.stringify(live));
  } catch {
    /* storage unavailable: snoozes last for this session only */
  }
}

export const isSnoozed = (s: Snoozes, id: string, nowSec: number) => (s[id] ?? 0) > nowSec;

/** Seconds until the next 8:00 local time. */
export function untilTomorrowMorning(nowSec: number): number {
  const d = new Date(nowSec * 1000);
  d.setDate(d.getDate() + 1);
  d.setHours(8, 0, 0, 0);
  return Math.floor(d.getTime() / 1000);
}
