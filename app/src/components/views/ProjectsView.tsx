import { motion } from "framer-motion";
import { useState } from "react";
import { fadeUp, stagger } from "../../lib/motion";
import { MAX_NAME, PROJECT_COLORS, projectOfTask, type Project } from "../../lib/projects";
import { byPriority, durationOf, formatDuration } from "../../lib/schedule";
import { STATUS_STYLE, taskStatus } from "../../lib/taskStatus";
import { allTasks } from "../../state/planReducer";
import type { ActionItemDTO } from "../../types";
import { usePlanner } from "../planner/PlannerContext";

export default function ProjectsView() {
  const { ctl, nowSec, select } = usePlanner();
  const tasks = allTasks(ctl.model.plan);
  const { projects } = ctl.projects;

  const [adding, setAdding] = useState(false);
  const [name, setName] = useState("");
  const [color, setColor] = useState<string>(PROJECT_COLORS[0].hex);
  const [error, setError] = useState<string>();
  const [confirmDelete, setConfirmDelete] = useState<string>();

  const create = () => {
    const r = ctl.createProject(name, color);
    if ("error" in r) return setError(r.error);
    setAdding(false);
    setName("");
    setError(undefined);
  };

  const card = (key: string, title: string, accent: string, list: ActionItemDTO[], p?: Project) => {
    const done = list.filter((t) => t.isCompleted).length;
    const open = list.filter((t) => !t.isCompleted).sort(byPriority);
    const pct = list.length ? Math.round((done / list.length) * 100) : 0;
    const remaining = open.reduce((s, t) => s + durationOf(t), 0);
    return (
      <section
        key={key}
        aria-label={title}
        className="rounded-3xl border border-slate-100 bg-white p-6 shadow-[0_1px_2px_rgba(15,23,42,0.04)]"
        style={{ borderTop: `4px solid ${accent}` }}
      >
        <div className="flex items-start gap-3">
          <span
            aria-hidden
            className="mt-1.5 size-3 shrink-0 rounded-full"
            style={{ backgroundColor: accent }}
          />
          <div className="min-w-0 flex-1">
            <h2 className="truncate text-base font-semibold">{title}</h2>
            <p className="text-xs text-slate-500">
              {open.length} open · {done} done
              {remaining > 0 ? ` · ${formatDuration(remaining)} left` : ""}
            </p>
          </div>
          <span className="text-2xl font-semibold tabular-nums">{pct}%</span>
        </div>
        <div className="mt-4 h-2 overflow-hidden rounded-full bg-slate-100">
          <div
            className="h-full rounded-full transition-[width] duration-500"
            style={{ width: `${pct}%`, backgroundColor: accent }}
          />
        </div>
        <ul className="mt-4 space-y-1">
          {open.slice(0, 5).map((t) => {
            const st = STATUS_STYLE[taskStatus(t, nowSec)];
            return (
              <li key={t.id}>
                <button
                  onClick={() => select(t.id)}
                  className="flex w-full items-center gap-2.5 rounded-xl px-2.5 py-2 text-left text-sm transition-colors duration-200 hover:bg-slate-50"
                >
                  <span className={`size-1.5 shrink-0 rounded-full ${st.dot}`} />
                  <span className="flex-1 truncate">{t.title}</span>
                  <span className="text-xs text-slate-500">{st.label}</span>
                </button>
              </li>
            );
          })}
          {open.length > 5 && (
            <li className="px-2.5 text-xs text-slate-500">+{open.length - 5} more in Tasks</li>
          )}
          {open.length === 0 && <li className="px-2.5 text-xs text-slate-500">Nothing open.</li>}
        </ul>
        {p && (
          <div className="mt-4 flex justify-end">
            {confirmDelete === p.id ? (
              <span className="flex items-center gap-2 text-xs">
                <span className="text-slate-600">Tasks stay, without a project.</span>
                <button
                  type="button"
                  onClick={() => {
                    ctl.deleteProject(p.id);
                    setConfirmDelete(undefined);
                  }}
                  className="rounded-lg bg-rose-600 px-2.5 py-1 font-semibold text-white hover:bg-rose-700"
                >
                  Delete {p.name}
                </button>
                <button
                  type="button"
                  onClick={() => setConfirmDelete(undefined)}
                  className="rounded-lg px-2 py-1 text-slate-600 hover:bg-slate-100"
                >
                  Keep
                </button>
              </span>
            ) : (
              <button
                type="button"
                aria-label={`Delete project ${p.name}`}
                onClick={() => setConfirmDelete(p.id)}
                className="rounded-lg px-2 py-1 text-xs text-slate-500 hover:bg-slate-100"
              >
                Delete project
              </button>
            )}
          </div>
        )}
      </section>
    );
  };

  const unassigned = tasks.filter((t) => !projectOfTask(ctl.projects, t));

  return (
    <motion.div
      variants={stagger(0.05)}
      initial="hidden"
      animate="show"
      className="min-h-0 flex-1 overflow-y-auto overflow-x-hidden px-10 py-8"
    >
      <motion.div variants={fadeUp} className="flex items-end justify-between gap-4">
        <div>
          <h1 className="text-[28px] font-semibold tracking-tight">Projects</h1>
          <p className="mt-1 text-sm text-slate-500">
            Your own colour-coded groups. Add mail to a project from the Inbox, or a task from its
            details.
          </p>
        </div>
        {!adding && (
          <button
            type="button"
            onClick={() => setAdding(true)}
            className="rounded-xl bg-[#2F6FE6] px-3.5 py-2 text-sm font-semibold text-white hover:bg-[#1D4ED8]"
          >
            New project
          </button>
        )}
      </motion.div>

      {adding && (
        <form
          aria-label="New project"
          onSubmit={(e) => {
            e.preventDefault();
            create();
          }}
          className="mt-5 flex flex-wrap items-center gap-3 rounded-2xl border border-slate-200 bg-slate-50 p-4"
        >
          <input
            autoFocus
            value={name}
            maxLength={MAX_NAME}
            onChange={(e) => {
              setName(e.target.value);
              setError(undefined);
            }}
            placeholder="Project name"
            aria-label="Project name"
            className="w-64 rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm outline-none focus:border-[#4F8CFF]"
          />
          <div role="radiogroup" aria-label="Project colour" className="flex gap-2">
            {PROJECT_COLORS.map((c) => (
              <button
                key={c.hex}
                type="button"
                role="radio"
                aria-checked={color === c.hex}
                aria-label={c.name}
                title={c.name}
                onClick={() => setColor(c.hex)}
                className={`size-6 rounded-full ring-offset-2 ${color === c.hex ? "ring-2 ring-slate-700" : ""}`}
                style={{ backgroundColor: c.hex }}
              />
            ))}
          </div>
          <button
            type="submit"
            className="rounded-lg bg-[#2F6FE6] px-3 py-2 text-sm font-semibold text-white hover:bg-[#1D4ED8]"
          >
            Create project
          </button>
          <button
            type="button"
            onClick={() => {
              setAdding(false);
              setError(undefined);
            }}
            className="rounded-lg px-3 py-2 text-sm text-slate-600 hover:bg-white"
          >
            Cancel
          </button>
          {error && (
            <p role="alert" className="w-full text-sm text-rose-600">
              {error}
            </p>
          )}
        </form>
      )}

      <motion.div
        variants={stagger(0.06, 0.05)}
        className="mt-6 grid grid-cols-1 gap-5 lg:grid-cols-2 2xl:grid-cols-3"
      >
        {projects.map((p) =>
          card(
            p.id,
            p.name,
            p.color,
            tasks.filter((t) => projectOfTask(ctl.projects, t)?.id === p.id),
            p,
          ),
        )}
        {card("none", "No project", "#94A3B8", unassigned)}
      </motion.div>
      {projects.length === 0 && (
        <p className="mt-6 text-sm text-slate-500">
          No projects yet. Create one, then file mail and tasks into it.
        </p>
      )}
    </motion.div>
  );
}
