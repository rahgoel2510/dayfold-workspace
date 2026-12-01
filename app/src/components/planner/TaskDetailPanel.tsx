import { motion } from "framer-motion";
import { useEffect, useRef, useState } from "react";
import { bouncy, fadeUp, spring, stagger } from "../../lib/motion";
import { relativeTime } from "../../lib/plan";
import {
  DURATIONS,
  atMinute,
  dayStart,
  durationOf,
  formatDuration,
  minuteOfDay,
} from "../../lib/schedule";
import { allMessages, allTasks } from "../../state/planReducer";
import SourceLink from "../SourceLink";
import Icon from "../ui/Icon";
import ProjectPicker from "../ui/ProjectPicker";
import { projectOfTask } from "../../lib/projects";
import { usePlanner } from "./PlannerContext";
import { PRIORITIES, PRIORITY_STYLE } from "./taskStyle";

const pad = (n: number) => String(n).padStart(2, "0");

function toDateInput(ts?: number) {
  if (ts === undefined) return "";
  const d = new Date(ts * 1000);
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

function toTimeInput(ts?: number) {
  if (ts === undefined) return "";
  const m = minuteOfDay(ts);
  return `${pad(Math.floor(m / 60))}:${pad(m % 60)}`;
}

function fromDateInput(v: string): number | undefined {
  if (!v) return undefined;
  const [y, mo, d] = v.split("-").map(Number);
  return Math.floor(new Date(y!, mo! - 1, d!).getTime() / 1000);
}

/** Right-hand drawer to edit the selected task. Saves as you edit. */
export default function TaskDetailPanel() {
  const { ctl, nowSec, selectedId, select } = usePlanner();
  const live = allTasks(ctl.model.plan).find((t) => t.id === selectedId);
  // Keep rendering the last task while the panel animates out.
  const last = useRef(live);
  if (live) last.current = live;
  const task = live ?? last.current;
  const [title, setTitle] = useState("");
  const [notes, setNotes] = useState("");

  useEffect(() => {
    setTitle(task?.title ?? "");
    setNotes(task?.notes ?? "");
    // Reset local drafts only when a different task is opened.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [task?.id]);

  if (!task) return null;

  const source = task.sourceMessageId
    ? allMessages(ctl.model.plan).find((m) => m.id === task.sourceMessageId)
    : undefined;
  // Even when the email is outside the synced window, its id still opens it in Outlook.
  const sourceRef =
    source ??
    (task.sourceMessageId && !task.sourceMessageId.startsWith("teams:")
      ? { id: task.sourceMessageId, sourceApp: "outlook" as const }
      : undefined);
  const scheduleDay = task.scheduledStart !== undefined ? dayStart(task.scheduledStart) : undefined;

  const setSchedule = (dateV: string, timeV: string) => {
    const day = fromDateInput(dateV);
    if (day === undefined) return ctl.updateItem(task.id, { scheduledStart: undefined });
    const [h, m] = (timeV || "09:00").split(":").map(Number);
    ctl.updateItem(task.id, { scheduledStart: atMinute(day, h! * 60 + m!) });
  };

  const commitTitle = () => {
    const t = title.trim();
    if (t && t !== task.title) ctl.updateItem(task.id, { title: t });
    else setTitle(task.title);
  };

  const label = "text-[11px] font-semibold uppercase tracking-wider text-slate-400";
  const field =
    "w-full rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-sm outline-none focus:border-[#4F8CFF] focus:ring-4 focus:ring-[#4F8CFF]/15 dark:border-slate-700 dark:bg-slate-900 dark:focus:ring-indigo-950";

  return (
    <motion.aside
      aria-label="Task details"
      initial={{ x: "105%", opacity: 0.6 }}
      animate={{ x: 0, opacity: 1, transition: spring }}
      exit={{ x: "105%", opacity: 0.4, transition: { duration: 0.22, ease: [0.4, 0, 1, 1] } }}
      className="absolute inset-y-2 right-2 z-30 flex w-[392px] flex-col rounded-3xl border border-slate-100 bg-white/95 shadow-[0_30px_70px_-20px_rgba(16,33,75,0.4)] backdrop-blur-xl"
    >
      <header className="flex items-center justify-between border-b border-slate-200 px-5 py-3 dark:border-slate-800">
        <label className="flex items-center gap-2 text-sm font-medium">
          <input
            type="checkbox"
            checked={task.isCompleted}
            onChange={(e) => ctl.toggleItem(task.id, e.target.checked)}
            className="size-4 accent-[#4F8CFF]"
          />
          {task.isCompleted ? "Completed" : "Mark complete"}
        </label>
        <button
          onClick={() => select(null)}
          aria-label="Close details"
          className="rounded-md p-1 text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800"
        >
          <Icon name="x" />
        </button>
      </header>

      <motion.div
        key={task.id}
        variants={stagger(0.05, 0.08)}
        initial="hidden"
        animate="show"
        className="flex-1 space-y-5 overflow-y-auto overflow-x-hidden px-5 py-4 [&>*]:will-change-transform"
      >
        <motion.textarea
          variants={fadeUp}
          aria-label="Title"
          value={title}
          rows={2}
          maxLength={500}
          onChange={(e) => setTitle(e.target.value)}
          onBlur={commitTitle}
          onKeyDown={(e) => {
            if (e.key === "Enter") {
              e.preventDefault();
              (e.target as HTMLTextAreaElement).blur();
            }
          }}
          className="w-full resize-none bg-transparent text-lg font-semibold leading-snug outline-none"
        />

        <motion.div variants={fadeUp}>
          <p className={label}>Project</p>
          <div className="mt-1.5">
            <ProjectPicker
              projects={ctl.projects.projects}
              value={projectOfTask(ctl.projects, task)?.id}
              onPick={(id) =>
                ctl.assignProject(
                  id
                    ? [task.id]
                    : [task.id, ...(task.sourceMessageId ? [task.sourceMessageId] : [])],
                  id,
                )
              }
              onCreate={ctl.createProject}
            />
          </div>
        </motion.div>

        <motion.div variants={fadeUp}>
          <p className={label}>Priority</p>
          <div className="mt-1.5 grid grid-cols-4 gap-1.5">
            {PRIORITIES.map((p) => (
              <motion.button
                key={p}
                aria-pressed={task.priority === p}
                onClick={() => ctl.updateItem(task.id, { priority: p })}
                whileTap={{ scale: 0.92 }}
                className={`relative flex items-center justify-center gap-1.5 rounded-lg border px-2 py-1.5 text-xs font-medium transition-colors duration-200 ${
                  task.priority === p
                    ? "border-transparent text-white"
                    : "border-slate-200 hover:bg-slate-50"
                }`}
              >
                {task.priority === p && (
                  <motion.span
                    layoutId="detail-priority"
                    transition={bouncy}
                    className="absolute inset-0 rounded-lg bg-[#10214B]"
                  />
                )}
                <span className={`relative size-2 rounded-full ${PRIORITY_STYLE[p].dot}`} />
                <span className="relative">{PRIORITY_STYLE[p].label}</span>
              </motion.button>
            ))}
          </div>
        </motion.div>

        <motion.div variants={fadeUp} className="grid grid-cols-2 gap-3">
          <label className="block">
            <span className={label}>Scheduled</span>
            <input
              type="date"
              value={toDateInput(task.scheduledStart)}
              onChange={(e) => setSchedule(e.target.value, toTimeInput(task.scheduledStart))}
              className={`${field} mt-1.5`}
            />
          </label>
          <label className="block">
            <span className={label}>Start</span>
            <input
              type="time"
              step={900}
              disabled={scheduleDay === undefined}
              value={toTimeInput(task.scheduledStart)}
              onChange={(e) => setSchedule(toDateInput(task.scheduledStart), e.target.value)}
              className={`${field} mt-1.5 disabled:opacity-50`}
            />
          </label>
          <label className="block">
            <span className={label}>Estimate</span>
            <select
              value={durationOf(task)}
              onChange={(e) => ctl.updateItem(task.id, { durationMinutes: Number(e.target.value) })}
              className={`${field} mt-1.5`}
            >
              {[...new Set([...DURATIONS, durationOf(task)])]
                .sort((a, b) => a - b)
                .map((d) => (
                  <option key={d} value={d}>
                    {formatDuration(d)}
                  </option>
                ))}
            </select>
          </label>
          <label className="block">
            <span className={label}>Due</span>
            <input
              type="date"
              value={toDateInput(task.dueDate)}
              onChange={(e) => {
                const d = fromDateInput(e.target.value);
                ctl.updateItem(task.id, {
                  dueDate: d === undefined ? undefined : atMinute(d, 17 * 60),
                });
              }}
              className={`${field} mt-1.5`}
            />
          </label>
        </motion.div>

        {task.scheduledStart !== undefined && (
          <button
            onClick={() => ctl.updateItem(task.id, { scheduledStart: undefined })}
            className="text-xs font-medium text-[#1D4ED8] hover:underline dark:text-[#1D4ED8]"
          >
            Move back to waiting list
          </button>
        )}

        <motion.label variants={fadeUp} className="block">
          <span className={label}>Notes</span>
          <textarea
            value={notes}
            rows={5}
            maxLength={20000}
            placeholder="Add details, links, next steps…"
            onChange={(e) => setNotes(e.target.value)}
            onBlur={() =>
              notes !== (task.notes ?? "") && ctl.updateItem(task.id, { notes: notes || undefined })
            }
            className={`${field} mt-1.5 resize-y`}
          />
        </motion.label>

        {source && (
          <motion.div variants={fadeUp}>
            <div className="flex items-center justify-between">
              <p className={label}>
                {source.sourceApp === "teams"
                  ? "From Teams"
                  : source.sourceApp === "jira"
                    ? "From Jira"
                    : "From email"}
              </p>
              <SourceLink message={source} />
            </div>
            <div className="mt-1.5 rounded-lg border border-slate-200 bg-slate-50 p-3 text-xs dark:border-slate-700 dark:bg-slate-800/60">
              <div className="flex items-center justify-between text-slate-500">
                <span className="font-medium text-slate-700 dark:text-slate-200">
                  {source.senderName}
                </span>
                <span>{relativeTime(source.receivedAt, nowSec)}</span>
              </div>
              <p className="mt-1 font-semibold text-slate-800 dark:text-slate-100">
                {source.subject}
              </p>
              <p className="mt-1 leading-relaxed text-slate-600 dark:text-slate-300">
                {source.snippet}
              </p>
            </div>
          </motion.div>
        )}
        {task.sourceMessageId && !source && (
          <div className="flex items-center justify-between gap-2 text-xs text-slate-500">
            <span className="flex items-center gap-1.5">
              <Icon name="mail" className="size-3.5" /> Created from an Outlook email.
            </span>
            {sourceRef && <SourceLink message={sourceRef} />}
          </div>
        )}
      </motion.div>

      <footer className="flex items-center justify-between border-t border-slate-200 px-5 py-3 dark:border-slate-800">
        <button
          onClick={() => {
            ctl.deleteItem(task.id);
            select(null);
          }}
          className="flex items-center gap-1.5 rounded-md px-2 py-1 text-xs font-medium text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-950"
        >
          <Icon name="trash" className="size-3.5" /> Delete task
        </button>
        <span className="text-[11px] text-slate-400">Changes save automatically</span>
      </footer>
    </motion.aside>
  );
}
