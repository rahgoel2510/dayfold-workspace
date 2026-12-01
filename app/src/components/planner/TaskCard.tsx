import { motion } from "framer-motion";
import { spring } from "../../lib/motion";
import { dueLabel } from "../../lib/plan";
import { durationOf, formatDuration } from "../../lib/schedule";
import type { ActionItemDTO } from "../../types";
import Icon from "../ui/Icon";
import { ProjectChip } from "../ui/ProjectPicker";
import { projectOfTask } from "../../lib/projects";
import { TASK_MIME, usePlanner } from "./PlannerContext";
import { PRIORITY_STYLE } from "./taskStyle";

/** Animated wrapper: cards spring in and glide to new positions in their list. */
export default function TaskCard(props: { task: ActionItemDTO; compact?: boolean }) {
  return (
    <motion.div
      layout
      initial={{ opacity: 0, y: 10, scale: 0.97 }}
      animate={{ opacity: 1, y: 0, scale: 1 }}
      exit={{ opacity: 0, scale: 0.95 }}
      transition={spring}
      whileHover={{ y: -2 }}
      whileTap={{ scale: 0.985 }}
    >
      <TaskCardInner {...props} />
    </motion.div>
  );
}

function TaskCardInner({ task, compact = false }: { task: ActionItemDTO; compact?: boolean }) {
  const { ctl, nowSec, select, selectedId, drag } = usePlanner();
  const style = PRIORITY_STYLE[task.priority];
  const overdue = task.dueDate !== undefined && !task.isCompleted && task.dueDate < nowSec;
  const selected = selectedId === task.id;
  const project = projectOfTask(ctl.projects, task);

  return (
    <div
      role="group"
      draggable={!task.isCompleted}
      aria-label={task.title}
      onDragStart={(e) => {
        e.dataTransfer.setData(TASK_MIME, task.id);
        e.dataTransfer.effectAllowed = "move";
        drag.current = { taskId: task.id, grabOffsetMinutes: 0 };
      }}
      onDragEnd={() => (drag.current = { taskId: null, grabOffsetMinutes: 0 })}
      onClick={() => select(task.id)}
      className={`group relative flex cursor-grab gap-2.5 overflow-hidden rounded-lg border bg-white py-2 pl-3 pr-2.5 text-left shadow-[0_1px_2px_rgba(15,23,42,0.04)] transition hover:shadow-md active:cursor-grabbing dark:bg-slate-900 ${
        selected
          ? "border-[#4F8CFF] ring-2 ring-[#4F8CFF]/15 dark:ring-indigo-950"
          : "border-slate-200 dark:border-slate-800"
      } ${task.isCompleted ? "opacity-60" : ""}`}
    >
      <span className={`absolute inset-y-0 left-0 w-1 ${style.bar}`} aria-hidden="true" />
      <input
        type="checkbox"
        aria-label={`Mark "${task.title}" done`}
        checked={task.isCompleted}
        onClick={(e) => e.stopPropagation()}
        onChange={(e) => ctl.toggleItem(task.id, e.target.checked)}
        className="mt-0.5 size-4 shrink-0 cursor-pointer rounded accent-[#4F8CFF]"
      />
      <div className="min-w-0 flex-1">
        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            select(task.id);
          }}
          className={`block w-full cursor-pointer text-left text-[13px] leading-snug ${task.isCompleted ? "text-slate-500 line-through" : "font-medium text-slate-800 dark:text-slate-100"} ${compact ? "truncate" : "line-clamp-2"}`}
        >
          {task.title}
        </button>
        <div className="mt-1.5 flex flex-wrap items-center gap-1.5 text-[11px] text-slate-500 dark:text-slate-400">
          <span className={`rounded px-1.5 py-px font-medium ${style.chip}`}>{style.label}</span>
          {project && <ProjectChip project={project} />}
          <span className="inline-flex items-center gap-1">
            <Icon name="clock" className="size-3" />
            {formatDuration(durationOf(task))}
          </span>
          {task.sourceMessageId && (
            <span className="inline-flex items-center gap-1" title="From email">
              <Icon name="mail" className="size-3" />
            </span>
          )}
          {task.dueDate !== undefined && (
            <span className={overdue ? "font-medium text-rose-600 dark:text-rose-400" : ""}>
              {dueLabel(task.dueDate, nowSec)}
            </span>
          )}
        </div>
      </div>
    </div>
  );
}
