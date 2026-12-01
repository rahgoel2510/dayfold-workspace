import { motion } from "framer-motion";
import type { ReactNode } from "react";
import { popIn, softSpring, stagger } from "../../lib/motion";
import { addDays, durationOf, formatDuration, plannedMinutes, weekStart } from "../../lib/schedule";
import { STATUS_STYLE, taskStatus, type TaskStatus } from "../../lib/taskStatus";
import { allTasks } from "../../state/planReducer";
import type { Priority } from "../../types";
import CountUp from "../fx/CountUp";
import { usePlanner } from "../planner/PlannerContext";

const DOW = new Intl.DateTimeFormat(undefined, { weekday: "short" });
const PRIORITY_COLOR: Record<Priority, string> = {
  urgent: "bg-rose-500",
  high: "bg-amber-500",
  medium: "bg-[#4F8CFF]",
  low: "bg-slate-400",
};

function Card({
  title,
  children,
  className = "",
}: {
  title: string;
  children: ReactNode;
  className?: string;
}) {
  return (
    <motion.section
      aria-label={title}
      variants={popIn}
      whileHover={{ y: -3, boxShadow: "0 24px 48px -28px rgba(30,50,100,0.35)" }}
      className={`rounded-3xl border border-slate-100 bg-white p-6 shadow-[0_1px_2px_rgba(15,23,42,0.04)] ${className}`}
    >
      <h2 className="text-[11px] font-semibold uppercase tracking-[0.08em] text-slate-400">
        {title}
      </h2>
      {children}
    </motion.section>
  );
}

function Kpi({
  label,
  value,
  suffix,
  sub,
  tone = "",
}: {
  label: string;
  value: number | null;
  suffix?: string;
  sub?: string;
  tone?: string;
}) {
  return (
    <Card title={label}>
      <p className={`mt-2 text-3xl font-semibold tabular-nums tracking-tight ${tone}`}>
        {value === null ? "—" : <CountUp value={value} suffix={suffix} />}
      </p>
      {sub && <p className="mt-1 text-xs text-slate-500">{sub}</p>}
    </Card>
  );
}

/** Horizontal bar that grows from zero. */
function Bar({ pct, className, delay = 0 }: { pct: number; className: string; delay?: number }) {
  return (
    <div className="mt-1.5 h-2 overflow-hidden rounded-full bg-slate-100">
      <motion.div
        className={`h-full rounded-full ${className}`}
        initial={{ width: 0 }}
        animate={{ width: `${pct}%` }}
        transition={{ ...softSpring, delay }}
      />
    </div>
  );
}

export default function ReportsView() {
  const { ctl, nowSec } = usePlanner();
  const plan = ctl.model.plan;
  const tasks = allTasks(plan);
  const done = tasks.filter((t) => t.isCompleted).length;
  const rate = tasks.length ? Math.round((done / tasks.length) * 100) : 0;
  const byStatus = tasks.reduce<Record<TaskStatus, number>>(
    (acc, t) => ((acc[taskStatus(t, nowSec)] += 1), acc),
    { todo: 0, scheduled: 0, inProgress: 0, overdue: 0, done: 0 },
  );
  const open = tasks.filter((t) => !t.isCompleted);
  const byPriority = (["urgent", "high", "medium", "low"] as Priority[]).map((p) => ({
    p,
    n: open.filter((t) => t.priority === p).length,
  }));
  const maxP = Math.max(1, ...byPriority.map((x) => x.n));
  const ws = weekStart(nowSec);
  const week = Array.from({ length: 7 }, (_, i) => addDays(ws, i)).map((d) => ({
    d,
    m: plannedMinutes(tasks, d),
  }));
  const maxM = Math.max(60, ...week.map((x) => x.m));
  const backlog = open.reduce((s, t) => s + durationOf(t), 0);
  const stats = plan.stats;

  return (
    <motion.div
      variants={stagger(0.06)}
      initial="hidden"
      animate="show"
      className="min-h-0 flex-1 overflow-y-auto overflow-x-hidden px-10 py-8"
    >
      <motion.h1 variants={popIn} className="text-[28px] font-semibold tracking-tight">
        Reports
      </motion.h1>
      <motion.p variants={popIn} className="mt-1 text-sm text-slate-500">
        How your work and inbox look right now.
      </motion.p>

      <motion.div variants={stagger(0.06)} className="mt-6 grid grid-cols-2 gap-5 xl:grid-cols-4">
        <Kpi
          label="Completion"
          value={rate}
          suffix="%"
          sub={`${done} of ${tasks.length} tasks done`}
        />
        <Kpi
          label="Open tasks"
          value={open.length}
          sub={`${formatDuration(backlog)} of estimated work`}
        />
        <Kpi
          label="Overdue"
          value={byStatus.overdue}
          tone={byStatus.overdue ? "text-rose-600" : ""}
          sub="Past their due date"
        />
        <Kpi
          label="Inbox scanned"
          value={stats ? stats.scanned : null}
          sub={
            stats
              ? `${stats.unread} unread · last ${stats.days} days`
              : "Sync Outlook in the desktop app"
          }
        />
      </motion.div>

      <motion.div variants={stagger(0.08)} className="mt-5 grid grid-cols-1 gap-5 xl:grid-cols-3">
        <Card title="Planned time this week" className="xl:col-span-2">
          <div className="mt-6 flex h-44 items-end gap-4">
            {week.map(({ d, m }, i) => (
              <div key={d} className="flex flex-1 flex-col items-center gap-2">
                <span className="text-xs tabular-nums text-slate-500">
                  {m ? formatDuration(m) : ""}
                </span>
                <div className="flex h-32 w-full items-end overflow-hidden rounded-xl bg-slate-50">
                  <motion.div
                    className="w-full rounded-xl bg-gradient-to-t from-[#4F8CFF] to-[#86AEFF]"
                    initial={{ height: 0 }}
                    animate={{ height: `${(m / maxM) * 100}%` }}
                    whileHover={{ filter: "brightness(1.08)" }}
                    transition={{ ...softSpring, delay: 0.15 + i * 0.06 }}
                  />
                </div>
                <span className="text-xs font-medium text-slate-500">{DOW.format(d * 1000)}</span>
              </div>
            ))}
          </div>
        </Card>

        <Card title="Open work by priority">
          <ul className="mt-5 space-y-4">
            {byPriority.map(({ p, n }, i) => (
              <li key={p}>
                <div className="flex justify-between text-sm">
                  <span className="capitalize text-slate-600">{p}</span>
                  <span className="font-medium tabular-nums">
                    <CountUp value={n} />
                  </span>
                </div>
                <Bar pct={(n / maxP) * 100} className={PRIORITY_COLOR[p]} delay={0.2 + i * 0.07} />
              </li>
            ))}
          </ul>
        </Card>
      </motion.div>

      <motion.div variants={stagger(0.08)} className="mt-5 grid grid-cols-1 gap-5 xl:grid-cols-2">
        <Card title="Tasks by status">
          <div className="mt-5 flex h-3 overflow-hidden rounded-full bg-slate-100">
            {(Object.keys(byStatus) as TaskStatus[]).map((s, i) =>
              byStatus[s] ? (
                <motion.div
                  key={s}
                  className={STATUS_STYLE[s].dot}
                  initial={{ width: 0 }}
                  animate={{ width: `${(byStatus[s] / Math.max(1, tasks.length)) * 100}%` }}
                  transition={{ ...softSpring, delay: 0.25 + i * 0.08 }}
                  title={`${STATUS_STYLE[s].label}: ${byStatus[s]}`}
                />
              ) : null,
            )}
          </div>
          <ul className="mt-4 grid grid-cols-2 gap-2 text-sm">
            {(Object.keys(byStatus) as TaskStatus[]).map((s) => (
              <li key={s} className="flex items-center gap-2">
                <span className={`size-2 rounded-full ${STATUS_STYLE[s].dot}`} />
                <span className="flex-1 text-slate-600">{STATUS_STYLE[s].label}</span>
                <span className="font-medium tabular-nums">{byStatus[s]}</span>
              </li>
            ))}
          </ul>
        </Card>

        <Card title="Inbox triage">
          {stats ? (
            <ul className="mt-5 space-y-3 text-sm">
              {[
                { label: "Urgent", n: stats.urgent, c: "bg-rose-500" },
                { label: "Needs action", n: stats.action, c: "bg-[#4F8CFF]" },
                { label: "FYI", n: stats.fyi, c: "bg-slate-400" },
              ].map((r, i) => (
                <li key={r.label}>
                  <div className="flex justify-between">
                    <span className="text-slate-600">{r.label}</span>
                    <span className="font-medium tabular-nums">{r.n}</span>
                  </div>
                  <Bar
                    pct={(r.n / Math.max(1, stats.scanned)) * 100}
                    className={r.c}
                    delay={0.3 + i * 0.08}
                  />
                </li>
              ))}
            </ul>
          ) : (
            <p className="mt-5 text-sm text-slate-500">
              No mail scan yet. Outlook sync runs in the Windows desktop app.
            </p>
          )}
        </Card>
      </motion.div>
    </motion.div>
  );
}
