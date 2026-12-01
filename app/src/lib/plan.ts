import type { ActionItemDTO, Priority } from "../types";

export type TaskGroupKey = "overdue" | "today" | "thisWeek" | "later" | "anytime";

export const GROUP_LABELS: Record<TaskGroupKey, string> = {
  overdue: "Overdue",
  today: "Today",
  thisWeek: "This week",
  later: "Later",
  anytime: "No date",
};

const GROUP_ORDER: TaskGroupKey[] = ["overdue", "today", "thisWeek", "later", "anytime"];
const RANK: Record<Priority, number> = { urgent: 0, high: 1, medium: 2, low: 3 };
const DAY = 86_400;

export const startOfDay = (nowSec: number): number => {
  const d = new Date(nowSec * 1000);
  d.setHours(0, 0, 0, 0);
  return Math.floor(d.getTime() / 1000);
};

export function groupKey(item: ActionItemDTO, nowSec: number): TaskGroupKey {
  if (item.dueDate === undefined) return "anytime";
  const today = startOfDay(nowSec);
  if (item.dueDate < today) return "overdue";
  if (item.dueDate < today + DAY) return "today";
  if (item.dueDate < today + 7 * DAY) return "thisWeek";
  return "later";
}

/** Open tasks grouped by due bucket; empty groups are omitted. */
export function groupOpenTasks(items: ActionItemDTO[], nowSec: number) {
  const buckets = new Map<TaskGroupKey, ActionItemDTO[]>();
  for (const item of items) {
    if (item.isCompleted) continue;
    const key = groupKey(item, nowSec);
    buckets.set(key, [...(buckets.get(key) ?? []), item]);
  }
  return GROUP_ORDER.filter((k) => buckets.has(k)).map((key) => ({
    key,
    label: GROUP_LABELS[key],
    items: [...buckets.get(key)!].sort(
      (a, b) => RANK[a.priority] - RANK[b.priority] || (a.dueDate ?? 0) - (b.dueDate ?? 0),
    ),
  }));
}

const WEEKDAY = new Intl.DateTimeFormat(undefined, { weekday: "short" });
const SHORT_DATE = new Intl.DateTimeFormat(undefined, { day: "numeric", month: "short" });
const TIME = new Intl.DateTimeFormat(undefined, { hour: "numeric", minute: "2-digit" });

export function relativeTime(ts: number, nowSec: number): string {
  const diff = nowSec - ts;
  if (diff < 60) return "just now";
  if (diff < 3600) return `${Math.floor(diff / 60)}m ago`;
  if (diff < DAY) return `${Math.floor(diff / 3600)}h ago`;
  if (startOfDay(nowSec) - startOfDay(ts) === DAY) return "Yesterday";
  if (diff < 7 * DAY) return WEEKDAY.format(ts * 1000);
  return SHORT_DATE.format(ts * 1000);
}

export function dueLabel(due: number, nowSec: number): string {
  const today = startOfDay(nowSec);
  if (due < today) return `Overdue · ${SHORT_DATE.format(due * 1000)}`;
  if (due < today + DAY) return `Today ${TIME.format(due * 1000)}`;
  if (due < today + 2 * DAY) return "Tomorrow";
  return `${WEEKDAY.format(due * 1000)} ${SHORT_DATE.format(due * 1000)}`;
}

export function greeting(date: Date): string {
  const h = date.getHours();
  return h < 12 ? "Good morning" : h < 18 ? "Good afternoon" : "Good evening";
}

export function initials(name: string): string {
  const parts = name
    .replace(/[^\p{L}\p{N} ]/gu, " ")
    .trim()
    .split(/\s+/)
    .filter(Boolean);
  const first = parts[0]?.[0] ?? "?";
  const last = parts.length > 1 ? (parts[parts.length - 1]?.[0] ?? "") : "";
  return (first + last).toUpperCase();
}
