import type { Priority } from "../../types";

/** Bordio-style colour coding: one hue per priority, used consistently everywhere. */
export const PRIORITY_STYLE: Record<
  Priority,
  { label: string; card: string; bar: string; chip: string; dot: string }
> = {
  urgent: {
    label: "Urgent",
    card: "bg-rose-50 border-rose-200 dark:bg-rose-950/40 dark:border-rose-900",
    bar: "bg-rose-500",
    chip: "bg-rose-100 text-rose-700 dark:bg-rose-950 dark:text-rose-300",
    dot: "bg-rose-500",
  },
  high: {
    label: "High",
    card: "bg-amber-50 border-amber-200 dark:bg-amber-950/30 dark:border-amber-900",
    bar: "bg-amber-500",
    chip: "bg-amber-100 text-amber-800 dark:bg-amber-950 dark:text-amber-300",
    dot: "bg-amber-500",
  },
  medium: {
    label: "Medium",
    card: "bg-sky-50 border-sky-200 dark:bg-sky-950/30 dark:border-sky-900",
    bar: "bg-sky-500",
    chip: "bg-sky-100 text-sky-700 dark:bg-sky-950 dark:text-sky-300",
    dot: "bg-sky-500",
  },
  low: {
    label: "Low",
    card: "bg-slate-50 border-slate-200 dark:bg-slate-800/60 dark:border-slate-700",
    bar: "bg-slate-400",
    chip: "bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-300",
    dot: "bg-slate-400",
  },
};

export const PRIORITIES: Priority[] = ["urgent", "high", "medium", "low"];
