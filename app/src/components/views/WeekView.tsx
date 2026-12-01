import { useState } from "react";
import {
  addDays,
  atMinute,
  byPriority,
  formatDuration,
  minuteOfDay,
  plannedMinutes,
  sameDay,
  weekStart,
} from "../../lib/schedule";
import { allTasks } from "../../state/planReducer";
import { TASK_MIME, usePlanner } from "../planner/PlannerContext";
import TaskCard from "../planner/TaskCard";
import WaitingList from "../planner/WaitingList";
import { ViewHeader } from "./ViewHeader";

const DOW = new Intl.DateTimeFormat(undefined, { weekday: "short" });
const DATE = new Intl.DateTimeFormat(undefined, { day: "numeric", month: "short" });
const DEFAULT_START_MINUTE = 9 * 60;
const CAPACITY_MINUTES = 8 * 60;

/** Week board: one column per day, drag tasks between days. */
export default function WeekView() {
  const { ctl, nowSec, drag } = usePlanner();
  const [start, setStart] = useState(() => weekStart(nowSec));
  const [overDay, setOverDay] = useState<number | null>(null);
  const days = Array.from({ length: 7 }, (_, i) => addDays(start, i));
  const tasks = allTasks(ctl.model.plan);

  const dropOn = (day: number, id: string) => {
    const task = tasks.find((t) => t.id === id);
    if (!task) return;
    const minute =
      task.scheduledStart !== undefined ? minuteOfDay(task.scheduledStart) : DEFAULT_START_MINUTE;
    ctl.updateItem(id, { scheduledStart: atMinute(day, minute) });
  };

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <ViewHeader
        title={`Week of ${DATE.format(start * 1000)}`}
        subtitle={`${DATE.format(start * 1000)} – ${DATE.format(addDays(start, 6) * 1000)}`}
        onPrev={() => setStart((s) => addDays(s, -7))}
        onNext={() => setStart((s) => addDays(s, 7))}
        onToday={() => setStart(weekStart(nowSec))}
      />
      <div className="grid min-h-0 flex-1 grid-cols-[300px_minmax(0,1fr)] bg-white dark:bg-slate-900">
        <WaitingList />
        <div className="grid min-h-0 grid-cols-7 divide-x divide-slate-200 overflow-hidden dark:divide-slate-800">
          {days.map((day) => {
            const list = tasks
              .filter((t) => t.scheduledStart !== undefined && sameDay(t.scheduledStart, day))
              .sort((a, b) => a.scheduledStart! - b.scheduledStart! || byPriority(a, b));
            const mins = plannedMinutes(tasks, day);
            const load = Math.min(100, Math.round((mins / CAPACITY_MINUTES) * 100));
            const today = sameDay(day, nowSec);
            return (
              <section
                key={day}
                aria-label={`${DOW.format(day * 1000)} ${DATE.format(day * 1000)}`}
                onDragOver={(e) => {
                  if (!e.dataTransfer.types.includes(TASK_MIME)) return;
                  e.preventDefault();
                  setOverDay(day);
                }}
                onDragLeave={(e) => {
                  if (!e.currentTarget.contains(e.relatedTarget as Node)) setOverDay(null);
                }}
                onDrop={(e) => {
                  e.preventDefault();
                  setOverDay(null);
                  const id = e.dataTransfer.getData(TASK_MIME) || drag.current.taskId;
                  if (id) dropOn(day, id);
                }}
                className={`flex min-w-0 flex-col transition ${overDay === day ? "bg-[#4F8CFF]/[0.08] dark:bg-indigo-950/30" : ""}`}
              >
                <header className="px-3 pb-2 pt-3">
                  <div className="flex items-baseline justify-between">
                    <span
                      className={`text-[11px] font-semibold uppercase tracking-wider ${today ? "text-[#1D4ED8] dark:text-[#1D4ED8]" : "text-slate-400"}`}
                    >
                      {DOW.format(day * 1000)}
                    </span>
                    <span className="text-[11px] tabular-nums text-slate-400">
                      {formatDuration(mins)}
                    </span>
                  </div>
                  <p
                    className={`text-lg font-semibold ${today ? "text-[#1D4ED8] dark:text-[#1D4ED8]" : ""}`}
                  >
                    {new Date(day * 1000).getDate()}
                  </p>
                  <div
                    className="mt-1.5 h-1 overflow-hidden rounded-full bg-slate-100 dark:bg-slate-800"
                    title={`${load}% of an 8h day`}
                  >
                    <div
                      className={`h-full rounded-full ${load > 90 ? "bg-rose-500" : "bg-[#4F8CFF]"}`}
                      style={{ width: `${load}%` }}
                    />
                  </div>
                </header>
                <div className="flex-1 space-y-2 overflow-y-auto overflow-x-hidden px-2 pb-3">
                  {list.map((t) => (
                    <TaskCard key={t.id} task={t} compact />
                  ))}
                </div>
              </section>
            );
          })}
        </div>
      </div>
    </div>
  );
}
