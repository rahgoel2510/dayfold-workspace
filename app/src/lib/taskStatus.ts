import type { ActionItemDTO } from "../types";
import { durationOf } from "./schedule";

export type TaskStatus = "todo" | "scheduled" | "inProgress" | "overdue" | "done";
/** Kanban columns. Overdue tasks sit in "To do" with an overdue badge. */
export type BoardColumn = "todo" | "scheduled" | "inProgress" | "done";

export const STATUS_STYLE: Record<TaskStatus, { label: string; chip: string; dot: string }> = {
  todo: { label: "To do", chip: "bg-slate-100 text-slate-600", dot: "bg-slate-400" },
  scheduled: { label: "Scheduled", chip: "bg-[#4F8CFF]/10 text-[#1D4ED8]", dot: "bg-[#4F8CFF]" },
  inProgress: {
    label: "In progress",
    chip: "bg-violet-100/80 text-violet-700",
    dot: "bg-violet-500",
  },
  overdue: { label: "Overdue", chip: "bg-rose-100/80 text-rose-700", dot: "bg-rose-500" },
  done: { label: "Done", chip: "bg-emerald-100/80 text-emerald-700", dot: "bg-emerald-500" },
};

export const BOARD_COLUMNS: { key: BoardColumn; label: string }[] = [
  { key: "todo", label: "To do" },
  { key: "scheduled", label: "Scheduled" },
  { key: "inProgress", label: "In progress" },
  { key: "done", label: "Done" },
];

export function taskStatus(t: ActionItemDTO, nowSec: number): TaskStatus {
  if (t.isCompleted) return "done";
  if (t.scheduledStart !== undefined) {
    const end = t.scheduledStart + durationOf(t) * 60;
    if (nowSec >= t.scheduledStart && nowSec < end) return "inProgress";
  }
  if (t.dueDate !== undefined && t.dueDate < nowSec) return "overdue";
  if (t.scheduledStart !== undefined && t.scheduledStart > nowSec) return "scheduled";
  return "todo";
}

export const boardColumn = (s: TaskStatus): BoardColumn => (s === "overdue" ? "todo" : s);

const STATUS_RANK: Record<TaskStatus, number> = {
  overdue: 0,
  inProgress: 1,
  todo: 2,
  scheduled: 3,
  done: 4,
};
export const statusRank = (s: TaskStatus) => STATUS_RANK[s];

/** Start of the next quarter hour after `nowSec`. */
export function nextSlot(nowSec: number): number {
  const q = 15 * 60;
  return Math.ceil((nowSec + 60) / q) * q;
}

/** Current quarter hour, so a task moved to "In progress" covers now. */
export function currentSlot(nowSec: number): number {
  const q = 15 * 60;
  return Math.floor(nowSec / q) * q;
}
