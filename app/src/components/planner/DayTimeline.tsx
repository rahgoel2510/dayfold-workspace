import { useEffect, useMemo, useRef, useState } from "react";
import { allTasks } from "../../state/planReducer";
import {
  DAY_END_HOUR,
  DAY_START_HOUR,
  HOUR_PX,
  SNAP_MINUTES,
  atMinute,
  durationOf,
  formatDuration,
  layoutDay,
  minuteAtOffset,
  minuteOfDay,
  sameDay,
} from "../../lib/schedule";
import type { ActionItemDTO } from "../../types";
import { TASK_MIME, usePlanner } from "./PlannerContext";
import { PRIORITY_STYLE } from "./taskStyle";

const HOURS = Array.from({ length: DAY_END_HOUR - DAY_START_HOUR }, (_, i) => DAY_START_HOUR + i);
const GRID_HEIGHT = HOURS.length * HOUR_PX;
const TIME = new Intl.DateTimeFormat(undefined, { hour: "numeric", minute: "2-digit" });
const HOUR_LABEL = new Intl.DateTimeFormat(undefined, { hour: "numeric" });

function hourLabel(h: number) {
  const d = new Date();
  d.setHours(h, 0, 0, 0);
  return HOUR_LABEL.format(d);
}

/** Day calendar with drag-to-schedule, drag-to-move and drag-to-resize. */
export default function DayTimeline({ day }: { day: number }) {
  const { ctl, nowSec, select, selectedId, drag } = usePlanner();
  const gridRef = useRef<HTMLDivElement>(null);
  const scrollRef = useRef<HTMLDivElement>(null);
  const [ghost, setGhost] = useState<{ minute: number; duration: number } | null>(null);
  const [resize, setResize] = useState<{ id: string; duration: number } | null>(null);

  const tasks = allTasks(ctl.model.plan);
  const blocks = useMemo(() => layoutDay(tasks, day), [tasks, day]);
  const isToday = sameDay(day, nowSec);
  const nowTop = ((minuteOfDay(nowSec) - DAY_START_HOUR * 60) / 60) * HOUR_PX;

  // Scroll so the current hour (or 8am on other days) is near the top.
  useEffect(() => {
    const target = isToday ? Math.max(nowTop - HOUR_PX * 1.5, 0) : (8 - DAY_START_HOUR) * HOUR_PX;
    if (scrollRef.current) scrollRef.current.scrollTop = target;
    // Only on day change, not every minute tick.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [day]);

  const offsetMinute = (clientY: number) => {
    const rect = gridRef.current!.getBoundingClientRect();
    return minuteAtOffset(clientY - rect.top);
  };

  const draggedTask = (): ActionItemDTO | undefined =>
    tasks.find((t) => t.id === drag.current.taskId);

  const startResize = (task: ActionItemDTO, e: React.PointerEvent) => {
    e.stopPropagation();
    e.preventDefault();
    const startY = e.clientY;
    const startDur = durationOf(task);
    let current = startDur;
    const move = (ev: PointerEvent) => {
      const delta = ((ev.clientY - startY) / HOUR_PX) * 60;
      current = Math.max(
        SNAP_MINUTES,
        Math.round((startDur + delta) / SNAP_MINUTES) * SNAP_MINUTES,
      );
      setResize({ id: task.id, duration: current });
    };
    const up = () => {
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", up);
      setResize(null);
      if (current !== startDur) ctl.updateItem(task.id, { durationMinutes: current });
    };
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", up);
  };

  return (
    <div ref={scrollRef} className="relative min-h-0 flex-1 overflow-y-auto overflow-x-hidden">
      <div className="flex" style={{ height: GRID_HEIGHT + 16 }}>
        <div className="w-16 shrink-0 select-none pt-2 text-right" aria-hidden="true">
          {HOURS.map((h) => (
            <div
              key={h}
              style={{ height: HOUR_PX }}
              className="-mt-2 pr-3 text-[11px] text-slate-400"
            >
              {hourLabel(h)}
            </div>
          ))}
        </div>

        <div
          ref={gridRef}
          role="group"
          aria-label="Day schedule"
          className="relative mr-4 mt-2 flex-1 border-l border-slate-200 dark:border-slate-800"
          style={{ height: GRID_HEIGHT }}
          onDragOver={(e) => {
            if (!e.dataTransfer.types.includes(TASK_MIME)) return;
            e.preventDefault();
            e.dataTransfer.dropEffect = "move";
            const t = draggedTask();
            const minute = Math.max(
              offsetMinute(e.clientY) - drag.current.grabOffsetMinutes,
              DAY_START_HOUR * 60,
            );
            setGhost({ minute, duration: t ? durationOf(t) : 30 });
          }}
          onDragLeave={(e) => {
            if (!e.currentTarget.contains(e.relatedTarget as Node)) setGhost(null);
          }}
          onDrop={(e) => {
            e.preventDefault();
            const id = e.dataTransfer.getData(TASK_MIME) || drag.current.taskId;
            const minute = Math.max(
              offsetMinute(e.clientY) - drag.current.grabOffsetMinutes,
              DAY_START_HOUR * 60,
            );
            setGhost(null);
            if (id) ctl.updateItem(id, { scheduledStart: atMinute(day, minute) });
          }}
          onDoubleClick={(e) => {
            if (e.target !== e.currentTarget) return;
            const id = ctl.createTask({
              title: "New task",
              scheduledStart: atMinute(day, offsetMinute(e.clientY)),
            });
            select(id);
          }}
        >
          {HOURS.map((h, i) => (
            <div
              key={h}
              className="absolute inset-x-0"
              style={{ top: i * HOUR_PX }}
              aria-hidden="true"
            >
              <div className="border-t border-slate-200 dark:border-slate-800" />
              <div
                className="border-t border-dashed border-slate-100 dark:border-slate-800/60"
                style={{ marginTop: HOUR_PX / 2 - 1 }}
              />
            </div>
          ))}

          {ghost && (
            <div
              className="pointer-events-none absolute inset-x-1 rounded-lg border-2 border-dashed border-[#4F8CFF] bg-[#4F8CFF]/[0.08] px-2 py-1 text-[11px] font-medium text-[#1D4ED8] dark:bg-indigo-950/50 dark:text-indigo-300"
              style={{
                top: ((ghost.minute - DAY_START_HOUR * 60) / 60) * HOUR_PX,
                height: (ghost.duration / 60) * HOUR_PX,
              }}
            >
              {TIME.format(atMinute(day, ghost.minute) * 1000)}
            </div>
          )}

          {blocks.map(({ task, top, height, lane, lanes }) => {
            const s = PRIORITY_STYLE[task.priority];
            const dur = resize?.id === task.id ? resize.duration : durationOf(task);
            const h = resize?.id === task.id ? (dur / 60) * HOUR_PX : height;
            const start = task.scheduledStart!;
            const width = `calc(${100 / lanes}% - 6px)`;
            return (
              <div
                key={task.id}
                role="group"
                draggable
                aria-label={`${task.title}, ${TIME.format(start * 1000)}`}
                onDragStart={(e) => {
                  e.dataTransfer.setData(TASK_MIME, task.id);
                  e.dataTransfer.effectAllowed = "move";
                  const grab =
                    minuteAtOffset(e.clientY - gridRef.current!.getBoundingClientRect().top) -
                    minuteOfDay(start);
                  drag.current = { taskId: task.id, grabOffsetMinutes: Math.max(0, grab) };
                }}
                onDragEnd={() => {
                  drag.current = { taskId: null, grabOffsetMinutes: 0 };
                  setGhost(null);
                }}
                onClick={() => select(task.id)}
                className={`group absolute cursor-grab overflow-hidden rounded-lg border px-2.5 py-1.5 shadow-sm transition-[top,height,left,width,box-shadow] duration-200 ease-smooth hover:shadow-md active:cursor-grabbing ${s.card} ${
                  selectedId === task.id ? "ring-2 ring-[#4F8CFF]" : ""
                } ${task.isCompleted ? "opacity-55" : ""}`}
                style={{ top, height: h - 2, left: `calc(${(100 / lanes) * lane}% + 3px)`, width }}
              >
                <span className={`absolute inset-y-0 left-0 w-1 ${s.bar}`} aria-hidden="true" />
                <div className="flex items-start gap-1.5">
                  <input
                    type="checkbox"
                    aria-label={`Mark "${task.title}" done`}
                    checked={task.isCompleted}
                    onClick={(e) => e.stopPropagation()}
                    onChange={(e) => ctl.toggleItem(task.id, e.target.checked)}
                    className="mt-0.5 size-3.5 shrink-0 accent-[#4F8CFF]"
                  />
                  <div className="min-w-0">
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        select(task.id);
                      }}
                      className={`block w-full cursor-pointer truncate text-left text-[12.5px] font-semibold text-slate-800 dark:text-slate-100 ${task.isCompleted ? "line-through" : ""}`}
                    >
                      {task.title}
                    </button>
                    {h > 36 && (
                      <p className="text-[11px] text-slate-500 dark:text-slate-400">
                        {TIME.format(start * 1000)} · {formatDuration(dur)}
                      </p>
                    )}
                  </div>
                </div>
                <div
                  role="separator"
                  aria-label="Resize"
                  onPointerDown={(e) => startResize(task, e)}
                  className="absolute inset-x-0 bottom-0 h-2 cursor-ns-resize opacity-0 group-hover:opacity-100"
                >
                  <div className="mx-auto mt-0.5 h-1 w-8 rounded-full bg-slate-400/60" />
                </div>
              </div>
            );
          })}

          {isToday && nowTop >= 0 && nowTop <= GRID_HEIGHT && (
            <div
              className="pointer-events-none absolute inset-x-0 z-10"
              style={{ top: nowTop }}
              aria-hidden="true"
            >
              <div className="relative border-t-2 border-rose-500">
                <span className="absolute -left-1.5 -top-[5px] size-2 rounded-full bg-rose-500" />
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
