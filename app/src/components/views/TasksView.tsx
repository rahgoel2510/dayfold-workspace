import { AnimatePresence, LayoutGroup, motion } from "framer-motion";
import { useMemo, useState } from "react";
import { bouncy, spring } from "../../lib/motion";
import { dueLabel } from "../../lib/plan";
import { addDays, dayStart, durationOf, formatDuration, sameDay } from "../../lib/schedule";
import {
  BOARD_COLUMNS,
  STATUS_STYLE,
  boardColumn,
  currentSlot,
  nextSlot,
  statusRank,
  taskStatus,
  type BoardColumn,
  type TaskStatus,
} from "../../lib/taskStatus";
import { allMessages, allTasks } from "../../state/planReducer";
import SourceLink from "../SourceLink";
import type { ActionItemDTO, MessageDTO, Priority } from "../../types";
import Avatar from "../Avatar";
import CountUp from "../fx/CountUp";
import { TASK_MIME, usePlanner } from "../planner/PlannerContext";
import Icon from "../ui/Icon";

type Mode = "table" | "kanban";
type QuickFilter = "all" | "today" | "week" | "overdue" | "high" | "mail";
type SortKey = "title" | "status" | "priority" | "due" | "estimate";

const QUICK_FILTERS: { key: QuickFilter; label: string }[] = [
  { key: "all", label: "All tasks" },
  { key: "today", label: "Today" },
  { key: "week", label: "This week" },
  { key: "overdue", label: "Overdue" },
  { key: "high", label: "High priority" },
  { key: "mail", label: "From mail" },
];

const PRIORITY: Record<Priority, { label: string; bars: number; color: string; text: string }> = {
  urgent: { label: "Urgent", bars: 4, color: "bg-rose-500", text: "text-rose-600" },
  high: { label: "High", bars: 3, color: "bg-amber-500", text: "text-amber-700" },
  medium: { label: "Medium", bars: 2, color: "bg-[#4F8CFF]", text: "text-[#1D4ED8]" },
  low: { label: "Low", bars: 1, color: "bg-slate-400", text: "text-slate-500" },
};
const PRIORITY_RANK: Record<Priority, number> = { urgent: 0, high: 1, medium: 2, low: 3 };

function PriorityIndicator({ p }: { p: Priority }) {
  const s = PRIORITY[p];
  return (
    <span className={`inline-flex items-center gap-2 text-[13px] font-medium ${s.text}`}>
      <span className="flex items-end gap-[2px]" aria-hidden="true">
        {[1, 2, 3, 4].map((i) => (
          <span
            key={i}
            className={`w-[3px] rounded-full ${i <= s.bars ? s.color : "bg-slate-200"}`}
            style={{ height: 4 + i * 2.5 }}
          />
        ))}
      </span>
      {s.label}
    </span>
  );
}

function StatusBadge({ s }: { s: TaskStatus }) {
  const st = STATUS_STYLE[s];
  return (
    <span
      className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-xs font-medium ${st.chip}`}
    >
      <span className={`size-1.5 rounded-full ${st.dot}`} />
      {st.label}
    </span>
  );
}

function MeAvatar() {
  return (
    <span
      title="You"
      className="flex size-7 shrink-0 items-center justify-center rounded-full bg-gradient-to-br from-[#4F8CFF] to-[#7A5CFF] text-[11px] font-semibold text-white ring-2 ring-white"
    >
      Me
    </span>
  );
}

export default function TasksView() {
  const { ctl, nowSec, select, selectedId, drag } = usePlanner();
  const [mode, setMode] = useState<Mode>("table");
  const [filter, setFilter] = useState<QuickFilter>("all");
  const [showDone, setShowDone] = useState(false);
  const [q, setQ] = useState("");
  const [sort, setSort] = useState<{ key: SortKey; dir: 1 | -1 }>({ key: "status", dir: 1 });
  const [overCol, setOverCol] = useState<BoardColumn | null>(null);

  const plan = ctl.model.plan;
  const messages = useMemo(() => {
    const m = new Map<string, MessageDTO>();
    for (const x of allMessages(plan)) m.set(x.id, x);
    return m;
  }, [plan]);

  const tasks = allTasks(plan);
  const weekEnd = addDays(dayStart(nowSec), 7);

  const visible = useMemo(() => {
    const needle = q.trim().toLowerCase();
    const list = tasks.filter((t) => {
      const s = taskStatus(t, nowSec);
      if (!showDone && mode === "table" && s === "done") return false;
      if (needle && !t.title.toLowerCase().includes(needle)) return false;
      const when = t.scheduledStart ?? t.dueDate;
      switch (filter) {
        case "today":
          return when !== undefined && sameDay(when, nowSec);
        case "week":
          return when !== undefined && when < weekEnd;
        case "overdue":
          return s === "overdue";
        case "high":
          return t.priority === "urgent" || t.priority === "high";
        case "mail":
          return !!t.sourceMessageId;
        default:
          return true;
      }
    });
    const cmp: Record<SortKey, (a: ActionItemDTO, b: ActionItemDTO) => number> = {
      title: (a, b) => a.title.localeCompare(b.title),
      status: (a, b) => statusRank(taskStatus(a, nowSec)) - statusRank(taskStatus(b, nowSec)),
      priority: (a, b) => PRIORITY_RANK[a.priority] - PRIORITY_RANK[b.priority],
      due: (a, b) => (a.dueDate ?? Infinity) - (b.dueDate ?? Infinity),
      estimate: (a, b) => durationOf(a) - durationOf(b),
    };
    return [...list].sort(
      (a, b) =>
        sort.dir * cmp[sort.key](a, b) || PRIORITY_RANK[a.priority] - PRIORITY_RANK[b.priority],
    );
  }, [tasks, q, filter, showDone, mode, sort, nowSec, weekEnd]);

  const openCount = tasks.filter((t) => !t.isCompleted).length;

  const moveTo = (task: ActionItemDTO, col: BoardColumn) => {
    const from = boardColumn(taskStatus(task, nowSec));
    if (from === col) return;
    if (col === "done") return ctl.toggleItem(task.id, true);
    if (task.isCompleted) ctl.toggleItem(task.id, false);
    if (col === "todo") ctl.updateItem(task.id, { scheduledStart: undefined });
    if (col === "scheduled") ctl.updateItem(task.id, { scheduledStart: nextSlot(nowSec) });
    if (col === "inProgress") ctl.updateItem(task.id, { scheduledStart: currentSlot(nowSec) });
  };

  const header = (key: SortKey, label: string, className = "") => (
    <th
      scope="col"
      className={`sticky top-0 z-10 bg-white/90 px-4 py-3 text-left backdrop-blur ${className}`}
    >
      <button
        onClick={() => setSort((s) => ({ key, dir: s.key === key ? (-s.dir as 1 | -1) : 1 }))}
        className="inline-flex items-center gap-1 text-[11px] font-semibold uppercase tracking-[0.08em] text-slate-400 transition duration-200 hover:text-slate-700"
        aria-label={`Sort by ${label}`}
      >
        {label}
        {sort.key === key && <span aria-hidden="true">{sort.dir === 1 ? "↑" : "↓"}</span>}
      </button>
    </th>
  );

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      {/* Header */}
      <header className="shrink-0 px-10 pb-5 pt-8">
        <div className="flex flex-wrap items-end justify-between gap-4">
          <div>
            <div className="flex items-baseline gap-3">
              <h1 className="text-[28px] font-semibold tracking-tight text-slate-900">Tasks</h1>
              <motion.span
                key={openCount}
                initial={{ scale: 0.8, opacity: 0.6 }}
                animate={{ scale: 1, opacity: 1, transition: bouncy }}
                className="rounded-full bg-slate-100 px-2.5 py-0.5 text-sm font-medium tabular-nums text-slate-600"
              >
                <CountUp value={openCount} /> open
              </motion.span>
            </div>
            <p className="mt-1 text-sm text-slate-500">
              Showing <CountUp value={visible.length} /> of {tasks.length}{" "}
              {tasks.length === 1 ? "task" : "tasks"}. Mail you mark as waiting on you appears here.
            </p>
          </div>

          <div className="flex items-center gap-3">
            <label className="flex w-64 items-center gap-2 rounded-xl border border-slate-200 bg-white px-3 py-2 shadow-[0_1px_2px_rgba(15,23,42,0.04)] transition duration-200 focus-within:border-[#4F8CFF] focus-within:ring-4 focus-within:ring-[#4F8CFF]/15">
              <Icon name="search" className="size-4 text-slate-400" />
              <input
                value={q}
                onChange={(e) => setQ(e.target.value)}
                placeholder="Filter tasks"
                aria-label="Filter tasks"
                className="w-full bg-transparent text-sm outline-none placeholder:text-slate-400"
              />
            </label>
            <div role="radiogroup" aria-label="View" className="flex rounded-xl bg-slate-100 p-1">
              {(["table", "kanban"] as Mode[]).map((m) => (
                <button
                  key={m}
                  role="radio"
                  aria-checked={mode === m}
                  onClick={() => setMode(m)}
                  className={`relative flex items-center gap-1.5 rounded-lg px-3.5 py-1.5 text-sm font-medium capitalize transition-colors duration-200 ${
                    mode === m ? "text-slate-900" : "text-slate-600 hover:text-slate-900"
                  }`}
                >
                  {mode === m && (
                    <motion.span
                      layoutId="view-toggle"
                      transition={spring}
                      className="absolute inset-0 rounded-lg bg-white shadow-sm"
                    />
                  )}
                  <Icon name={m === "table" ? "list" : "calendar"} className="relative size-4" />
                  <span className="relative">{m === "table" ? "Table" : "Kanban"}</span>
                </button>
              ))}
            </div>
          </div>
        </div>

        <div className="mt-5 flex flex-wrap items-center gap-2">
          {QUICK_FILTERS.map((f) => (
            <motion.button
              key={f.key}
              aria-pressed={filter === f.key}
              onClick={() => setFilter(f.key)}
              whileHover={{ y: -1 }}
              whileTap={{ scale: 0.95 }}
              className={`relative rounded-full border px-3.5 py-1.5 text-[13px] font-medium transition-colors duration-200 ${
                filter === f.key
                  ? "border-[#4F8CFF]/30 text-[#1D4ED8]"
                  : "border-slate-200 bg-white text-slate-600 hover:border-slate-300 hover:text-slate-900"
              }`}
            >
              {filter === f.key && (
                <motion.span
                  layoutId="quick-filter"
                  transition={spring}
                  className="absolute inset-0 rounded-full bg-[#4F8CFF]/10 shadow-[0_6px_16px_-10px_rgba(79,140,255,0.8)]"
                />
              )}
              <span className="relative">{f.label}</span>
            </motion.button>
          ))}
          {mode === "table" && (
            <label className="ml-auto flex cursor-pointer items-center gap-2 text-[13px] text-slate-500">
              <input
                type="checkbox"
                checked={showDone}
                onChange={(e) => setShowDone(e.target.checked)}
                className="size-4 accent-[#4F8CFF]"
              />
              Show completed
            </label>
          )}
        </div>
      </header>

      {mode === "table" ? (
        <div className="min-h-0 flex-1 overflow-y-auto overflow-x-hidden px-8 pb-8">
          <table className="w-full table-fixed border-separate border-spacing-y-1.5 text-sm">
            <thead>
              <tr>
                {header("title", "Task", "pl-6")}
                {header("status", "Status", "w-[140px]")}
                {header("priority", "Priority", "w-[130px]")}
                <th
                  scope="col"
                  className="sticky top-0 z-10 hidden w-[110px] bg-white/90 px-4 py-3 text-left text-[11px] font-semibold uppercase tracking-[0.08em] text-slate-400 backdrop-blur xl:table-cell"
                >
                  Assignee
                </th>
                {header("due", "Due", "w-[150px]")}
                {header("estimate", "Estimate", "w-[120px] pr-6 text-right")}
              </tr>
            </thead>
            <tbody>
              <AnimatePresence initial={true}>
                {visible.map((t, i) => {
                  const s = taskStatus(t, nowSec);
                  const source = t.sourceMessageId ? messages.get(t.sourceMessageId) : undefined;
                  const selected = selectedId === t.id;
                  const cell = `px-4 py-3.5 transition-colors duration-200 ${selected ? "bg-[#4F8CFF]/[0.07]" : "bg-white group-hover:bg-[#F5F8FF]"} border-y border-slate-100 group-hover:border-[#4F8CFF]/15`;
                  return (
                    <motion.tr
                      key={t.id}
                      layout="position"
                      initial={{ opacity: 0, y: 12 }}
                      animate={{
                        opacity: 1,
                        y: 0,
                        transition: { ...spring, delay: Math.min(i * 0.025, 0.3) },
                      }}
                      exit={{ opacity: 0, scale: 0.98, transition: { duration: 0.18 } }}
                      whileHover={{ y: -2 }}
                      onClick={() => select(t.id)}
                      className="group cursor-pointer hover:drop-shadow-[0_10px_18px_rgba(30,50,100,0.09)]"
                    >
                      <td className={`${cell} rounded-l-2xl border-l pl-6`}>
                        <div className="flex items-center gap-3">
                          <input
                            type="checkbox"
                            aria-label={`Mark "${t.title}" done`}
                            checked={t.isCompleted}
                            onClick={(e) => e.stopPropagation()}
                            onChange={(e) => ctl.toggleItem(t.id, e.target.checked)}
                            className="size-[18px] shrink-0 cursor-pointer rounded-md accent-[#4F8CFF]"
                          />
                          <div className="min-w-0">
                            <p
                              className={`truncate font-medium ${t.isCompleted ? "text-slate-400 line-through" : "text-slate-800"}`}
                            >
                              {t.title}
                            </p>
                            {source ? (
                              <p className="mt-0.5 flex items-center gap-1.5 truncate text-xs text-slate-400">
                                <Icon
                                  name={
                                    source.sourceApp === "teams"
                                      ? "chat"
                                      : source.sourceApp === "jira"
                                        ? "check"
                                        : "mail"
                                  }
                                  className="size-3"
                                />{" "}
                                {source.senderName}
                              </p>
                            ) : t.sourceMessageId ? (
                              <p className="mt-0.5 flex items-center gap-1.5 text-xs text-slate-400">
                                <Icon name="mail" className="size-3" /> Outlook
                              </p>
                            ) : null}
                          </div>
                          {(source ||
                            (t.sourceMessageId &&
                              !t.sourceMessageId.startsWith("teams:") &&
                              !t.sourceMessageId.startsWith("jira:"))) && (
                            <SourceLink
                              variant="icon"
                              message={source ?? { id: t.sourceMessageId!, sourceApp: "outlook" }}
                              className="ml-auto opacity-0 transition-opacity duration-200 group-hover:opacity-100 focus:opacity-100"
                            />
                          )}
                        </div>
                      </td>
                      <td className={cell}>
                        <StatusBadge s={s} />
                      </td>
                      <td className={cell}>
                        <PriorityIndicator p={t.priority} />
                      </td>
                      <td className={`${cell} hidden xl:table-cell`}>
                        <div className="flex items-center">
                          <MeAvatar />
                          {source && (
                            <span
                              className="-ml-2 rounded-full ring-2 ring-white"
                              title={`Requested by ${source.senderName}`}
                            >
                              <Avatar name={source.senderName} />
                            </span>
                          )}
                        </div>
                      </td>
                      <td
                        className={`${cell} whitespace-nowrap text-[13px] ${s === "overdue" ? "font-medium text-rose-600" : "text-slate-500"}`}
                      >
                        {t.dueDate !== undefined ? (
                          dueLabel(t.dueDate, nowSec)
                        ) : (
                          <span className="text-slate-300">—</span>
                        )}
                      </td>
                      <td className={`${cell} rounded-r-2xl border-r pr-6 text-right`}>
                        <span className="inline-flex items-center gap-1.5 rounded-lg bg-slate-50 px-2 py-1 text-[13px] font-medium tabular-nums text-slate-600">
                          <Icon name="clock" className="size-3.5 text-slate-400" />
                          {formatDuration(durationOf(t))}
                        </span>
                      </td>
                    </motion.tr>
                  );
                })}
              </AnimatePresence>
            </tbody>
          </table>
          {visible.length === 0 && (
            <motion.div
              initial={{ opacity: 0, scale: 0.97 }}
              animate={{ opacity: 1, scale: 1 }}
              className="mx-2 mt-2 rounded-2xl border border-dashed border-slate-200 py-16 text-center"
            >
              <motion.div
                animate={{ y: [0, -6, 0], rotate: [0, -6, 6, 0] }}
                transition={{ duration: 3, repeat: Infinity, ease: "easeInOut" }}
                className="mx-auto w-fit"
              >
                <Icon name="check" className="size-6 text-slate-300" />
              </motion.div>
              <p className="mt-2 text-sm font-medium text-slate-700">No tasks match</p>
              <p className="mt-1 text-xs text-slate-500">
                Try another filter, or press N to add a task.
              </p>
            </motion.div>
          )}
        </div>
      ) : (
        <LayoutGroup>
          <div className="grid min-h-0 flex-1 grid-cols-4 gap-5 overflow-hidden px-10 pb-8">
            {BOARD_COLUMNS.map((col) => {
              const items = visible.filter((t) => boardColumn(taskStatus(t, nowSec)) === col.key);
              const st = STATUS_STYLE[col.key];
              return (
                <section
                  key={col.key}
                  aria-label={col.label}
                  onDragOver={(e) => {
                    if (!e.dataTransfer.types.includes(TASK_MIME)) return;
                    e.preventDefault();
                    setOverCol(col.key);
                  }}
                  onDragLeave={(e) => {
                    if (!e.currentTarget.contains(e.relatedTarget as Node)) setOverCol(null);
                  }}
                  onDrop={(e) => {
                    e.preventDefault();
                    setOverCol(null);
                    const id = e.dataTransfer.getData(TASK_MIME) || drag.current.taskId;
                    const task = tasks.find((t) => t.id === id);
                    if (task) moveTo(task, col.key);
                  }}
                  className={`flex min-h-0 min-w-0 flex-col rounded-3xl border p-3 transition duration-200 ${
                    overCol === col.key
                      ? "border-[#4F8CFF]/40 bg-[#4F8CFF]/[0.06]"
                      : "border-slate-100 bg-slate-50/80"
                  }`}
                >
                  <header className="flex items-center justify-between px-2 pb-3 pt-1">
                    <span className="flex items-center gap-2 text-sm font-semibold text-slate-700">
                      <span className={`size-2 rounded-full ${st.dot}`} />
                      {col.label}
                    </span>
                    <span className="rounded-full bg-white px-2 py-0.5 text-xs font-medium tabular-nums text-slate-500 shadow-sm">
                      {items.length}
                    </span>
                  </header>
                  <div className="flex-1 space-y-2.5 overflow-y-auto overflow-x-hidden px-0.5 pb-1">
                    {items.map((t) => {
                      const s = taskStatus(t, nowSec);
                      const source = t.sourceMessageId
                        ? messages.get(t.sourceMessageId)
                        : undefined;
                      return (
                        <motion.div
                          key={t.id}
                          layoutId={`card-${t.id}`}
                          layout
                          initial={{ opacity: 0, scale: 0.92, y: 10 }}
                          animate={{ opacity: 1, scale: 1, y: 0 }}
                          exit={{ opacity: 0, scale: 0.9 }}
                          transition={spring}
                          whileHover={{ y: -3, rotate: s === "done" ? 0 : -0.4 }}
                        >
                          <article
                            draggable
                            tabIndex={0}
                            aria-label={t.title}
                            onDragStart={(e) => {
                              e.dataTransfer.setData(TASK_MIME, t.id);
                              drag.current = { taskId: t.id, grabOffsetMinutes: 0 };
                            }}
                            onDragEnd={() =>
                              (drag.current = { taskId: null, grabOffsetMinutes: 0 })
                            }
                            onClick={() => select(t.id)}
                            onKeyDown={(e) => e.key === "Enter" && select(t.id)}
                            className={`cursor-grab rounded-2xl border bg-white p-3.5 shadow-[0_1px_2px_rgba(15,23,42,0.05)] transition-shadow duration-200 hover:shadow-[0_14px_28px_-12px_rgba(30,50,100,0.28)] active:cursor-grabbing ${
                              selectedId === t.id
                                ? "border-[#4F8CFF]/50 ring-4 ring-[#4F8CFF]/10"
                                : "border-slate-100"
                            }`}
                          >
                            <div className="flex items-start justify-between gap-2">
                              <p
                                className={`text-[13.5px] font-medium leading-snug ${t.isCompleted ? "text-slate-400 line-through" : "text-slate-800"}`}
                              >
                                {t.title}
                              </p>
                              {s === "overdue" && <StatusBadge s={s} />}
                            </div>
                            <div className="mt-3 flex items-center justify-between">
                              <PriorityIndicator p={t.priority} />
                              <div className="flex items-center gap-2">
                                <span className="inline-flex items-center gap-1 text-xs tabular-nums text-slate-500">
                                  <Icon name="clock" className="size-3.5" />
                                  {formatDuration(durationOf(t))}
                                </span>
                                <span className="flex">
                                  <MeAvatar />
                                  {source && (
                                    <span className="-ml-2 rounded-full ring-2 ring-white">
                                      <Avatar name={source.senderName} />
                                    </span>
                                  )}
                                </span>
                              </div>
                            </div>
                            {(t.dueDate !== undefined || t.scheduledStart !== undefined) && (
                              <p className="mt-2.5 border-t border-slate-100 pt-2.5 text-xs text-slate-500">
                                {t.scheduledStart !== undefined
                                  ? `Planned ${new Date(t.scheduledStart * 1000).toLocaleString(undefined, { weekday: "short", hour: "numeric", minute: "2-digit" })}`
                                  : `Due ${dueLabel(t.dueDate!, nowSec)}`}
                              </p>
                            )}
                          </article>
                        </motion.div>
                      );
                    })}
                    {items.length === 0 && (
                      <p className="rounded-2xl border border-dashed border-slate-200 py-8 text-center text-xs text-slate-400">
                        Drop tasks here
                      </p>
                    )}
                  </div>
                </section>
              );
            })}
          </div>
        </LayoutGroup>
      )}
    </div>
  );
}
