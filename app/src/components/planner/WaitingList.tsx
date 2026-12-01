import { forwardRef, useMemo, useState } from "react";
import { allTasks } from "../../state/planReducer";
import { reorder } from "../../lib/order";
import { byPriority, parseQuickAdd } from "../../lib/schedule";
import Icon from "../ui/Icon";
import { TASK_MIME, usePlanner } from "./PlannerContext";
import TaskCard from "./TaskCard";

type Filter = "all" | "mail" | "mine";

const FILTERS: { key: Filter; label: string }[] = [
  { key: "all", label: "All" },
  { key: "mail", label: "From mail" },
  { key: "mine", label: "Mine" },
];

/** Unscheduled open tasks. Dropping a scheduled task here unschedules it. */
const WaitingList = forwardRef<HTMLInputElement>(function WaitingList(_, inputRef) {
  const { ctl, drag } = usePlanner();
  const [text, setText] = useState("");
  const [filter, setFilter] = useState<Filter>("all");
  const [over, setOver] = useState(false);

  // Ordering runs on the full list so a filter never hides tasks from the renumbering.
  const ordered = useMemo(
    () =>
      allTasks(ctl.model.plan)
        .filter((t) => !t.isCompleted && t.scheduledStart === undefined)
        .sort(byPriority),
    [ctl.model.plan],
  );
  const tasks = useMemo(
    () =>
      ordered.filter((t) =>
        filter === "all" ? true : filter === "mail" ? !!t.sourceMessageId : !t.sourceMessageId,
      ),
    [ordered, filter],
  );

  /** Moves a task one place up or down within what is shown. */
  const move = (id: string, dir: -1 | 1) => {
    const i = tasks.findIndex((t) => t.id === id);
    const neighbor = tasks[i + dir];
    if (!neighbor) return;
    for (const p of reorder(ordered, id, neighbor.id)) ctl.updateItem(p.id, p.patch);
  };

  return (
    <section
      aria-label="Waiting list"
      onDragOver={(e) => {
        if (!e.dataTransfer.types.includes(TASK_MIME)) return;
        e.preventDefault();
        setOver(true);
      }}
      onDragLeave={() => setOver(false)}
      onDrop={(e) => {
        e.preventDefault();
        setOver(false);
        const id = e.dataTransfer.getData(TASK_MIME) || drag.current.taskId;
        if (id) ctl.updateItem(id, { scheduledStart: undefined });
      }}
      className={`flex min-h-0 flex-col border-r border-slate-200 bg-slate-50/60 transition dark:border-slate-800 dark:bg-slate-900/40 ${over ? "bg-[#4F8CFF]/[0.08] dark:bg-indigo-950/30" : ""}`}
    >
      <header className="px-4 pb-2 pt-4">
        <div className="flex items-baseline justify-between">
          <h2 className="text-sm font-semibold text-slate-800 dark:text-slate-100">Waiting list</h2>
          <span className="text-xs tabular-nums text-slate-400">
            {tasks.length} {tasks.length === 1 ? "task" : "tasks"}
          </span>
        </div>
        <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
          Drag a task onto the day to plan it. Alt+↑/↓ reorders.
        </p>

        <form
          className="mt-3"
          onSubmit={(e) => {
            e.preventDefault();
            const parsed = parseQuickAdd(text);
            if (parsed.title) ctl.createTask(parsed);
            setText("");
          }}
        >
          <label className="flex items-center gap-2 rounded-lg border border-slate-200 bg-white px-2.5 py-2 shadow-sm focus-within:border-[#4F8CFF] focus-within:ring-4 focus-within:ring-[#4F8CFF]/15 dark:border-slate-700 dark:bg-slate-900 dark:focus-within:ring-indigo-950">
            <Icon name="plus" className="size-4 text-slate-400" />
            <input
              ref={inputRef}
              aria-label="Add a task"
              value={text}
              maxLength={500}
              onChange={(e) => setText(e.target.value)}
              placeholder="Add a task…  e.g. Call bank !high 30m"
              className="w-full bg-transparent text-sm outline-none placeholder:text-slate-400"
            />
            <kbd className="hidden rounded border border-slate-200 px-1 text-[10px] text-slate-400 xl:block dark:border-slate-700">
              N
            </kbd>
          </label>
        </form>

        <div role="tablist" aria-label="Filter tasks" className="mt-3 flex gap-1">
          {FILTERS.map((f) => (
            <button
              key={f.key}
              role="tab"
              aria-selected={filter === f.key}
              onClick={() => setFilter(f.key)}
              className={`rounded-md px-2 py-1 text-xs font-medium transition ${
                filter === f.key
                  ? "bg-slate-900 text-white dark:bg-slate-100 dark:text-slate-900"
                  : "text-slate-500 hover:bg-slate-200/70 dark:hover:bg-slate-800"
              }`}
            >
              {f.label}
            </button>
          ))}
        </div>
      </header>

      <div className="flex-1 space-y-2 overflow-y-auto overflow-x-hidden px-4 pb-4 pt-1">
        {tasks.length === 0 && (
          <div className="rounded-lg border border-dashed border-slate-300 px-3 py-8 text-center text-xs text-slate-500 dark:border-slate-700">
            Nothing waiting. Everything is planned.
          </div>
        )}
        {tasks.map((t, i) => (
          <div
            key={t.id}
            className="group/row relative"
            onKeyDown={(e) => {
              if (!e.altKey || (e.key !== "ArrowUp" && e.key !== "ArrowDown")) return;
              e.preventDefault();
              move(t.id, e.key === "ArrowUp" ? -1 : 1);
            }}
          >
            <TaskCard task={t} />
            <div className="absolute right-1.5 top-1.5 flex flex-col opacity-0 transition focus-within:opacity-100 group-hover/row:opacity-100">
              <button
                type="button"
                aria-label={`Move "${t.title}" up`}
                disabled={i === 0}
                onClick={() => move(t.id, -1)}
                className="rounded px-1 text-[10px] leading-4 text-slate-400 hover:bg-slate-100 hover:text-slate-700 disabled:invisible dark:hover:bg-slate-800"
              >
                ▲
              </button>
              <button
                type="button"
                aria-label={`Move "${t.title}" down`}
                disabled={i === tasks.length - 1}
                onClick={() => move(t.id, 1)}
                className="rounded px-1 text-[10px] leading-4 text-slate-400 hover:bg-slate-100 hover:text-slate-700 disabled:invisible dark:hover:bg-slate-800"
              >
                ▼
              </button>
            </div>
          </div>
        ))}
      </div>
    </section>
  );
});

export default WaitingList;
