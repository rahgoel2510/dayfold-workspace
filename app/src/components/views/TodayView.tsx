import { forwardRef, useState } from "react";
import { greeting } from "../../lib/plan";
import { addDays, dayStart, formatDuration, plannedMinutes, sameDay } from "../../lib/schedule";
import { allTasks } from "../../state/planReducer";
import DayTimeline from "../planner/DayTimeline";
import { usePlanner } from "../planner/PlannerContext";
import UrgentPanel from "../planner/UrgentPanel";
import WaitingList from "../planner/WaitingList";
import { Stat, ViewHeader } from "./ViewHeader";

const LONG_DATE = new Intl.DateTimeFormat(undefined, {
  weekday: "long",
  day: "numeric",
  month: "long",
});

/** Bordio-style daily planner: waiting list, time-blocked day, urgent rail. */
const TodayView = forwardRef<HTMLInputElement>(function TodayView(_, addRef) {
  const { ctl, nowSec } = usePlanner();
  const [day, setDay] = useState(() => dayStart(nowSec));
  const isToday = sameDay(day, nowSec);

  const tasks = allTasks(ctl.model.plan);
  const onDay = tasks.filter(
    (t) => t.scheduledStart !== undefined && sameDay(t.scheduledStart, day),
  );
  const done = onDay.filter((t) => t.isCompleted).length;
  const pct = onDay.length ? Math.round((done / onDay.length) * 100) : 0;
  const planned = plannedMinutes(tasks, day);

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <ViewHeader
        title={isToday ? `${greeting(new Date(nowSec * 1000))}` : LONG_DATE.format(day * 1000)}
        subtitle={isToday ? LONG_DATE.format(day * 1000) : "Planning ahead"}
        onPrev={() => setDay((d) => addDays(d, -1))}
        onNext={() => setDay((d) => addDays(d, 1))}
        onToday={() => setDay(dayStart(nowSec))}
      >
        <Stat label="Planned" value={formatDuration(planned)} />
        <Stat label="Done" value={`${done}/${onDay.length}`} />
        <div className="w-36 rounded-lg border border-slate-200 px-3 py-1.5 dark:border-slate-700">
          <div className="flex justify-between text-[10px] font-semibold uppercase tracking-wider text-slate-400">
            <span>Progress</span>
            <span className="tabular-nums">{pct}%</span>
          </div>
          <div
            role="progressbar"
            aria-label="Day progress"
            aria-valuenow={pct}
            aria-valuemin={0}
            aria-valuemax={100}
            className="mt-1.5 h-1.5 overflow-hidden rounded-full bg-slate-100 dark:bg-slate-800"
          >
            <div
              className="h-full rounded-full bg-emerald-500 transition-all"
              style={{ width: `${pct}%` }}
            />
          </div>
        </div>
      </ViewHeader>

      <div className="grid min-h-0 flex-1 grid-cols-[300px_minmax(0,1fr)_320px] bg-white dark:bg-slate-900">
        <WaitingList ref={addRef} />
        <div className="flex min-h-0 flex-col">
          <div className="flex items-center justify-between px-5 pb-1 pt-4">
            <h2 className="text-sm font-semibold text-slate-800 dark:text-slate-100">Schedule</h2>
            <p className="text-[11px] text-slate-400">
              Drag to move · drag bottom edge to resize · double-click to add
            </p>
          </div>
          <DayTimeline day={day} />
        </div>
        <UrgentPanel />
      </div>
    </div>
  );
});

export default TodayView;
