import { AnimatePresence, motion } from "framer-motion";
import { spring } from "../../lib/motion";
import { relativeTime } from "../../lib/plan";
import { decisionOf } from "../../lib/triage";
import { allTasks } from "../../state/planReducer";
import Avatar from "../Avatar";
import SourceLink from "../SourceLink";
import Icon from "../ui/Icon";
import { usePlanner } from "./PlannerContext";

const SNOOZE_OPTIONS: [string, string][] = [
  ["1h", "In 1 hour"],
  ["3h", "In 3 hours"],
  ["tomorrow", "Tomorrow 9 AM"],
];

/** Unix seconds for a snooze preset. */
function snoozeUntil(key: string, nowSec: number): number {
  if (key === "tomorrow") {
    const d = new Date(nowSec * 1000);
    d.setDate(d.getDate() + 1);
    d.setHours(9, 0, 0, 0);
    return Math.floor(d.getTime() / 1000);
  }
  return nowSec + (key === "3h" ? 3 : 1) * 3600;
}

/** Right rail on Today: urgent mail that needs a decision first. */
export default function UrgentPanel() {
  const { ctl, nowSec, select } = usePlanner();
  // Mail you called informational leaves the rail; the rest are waiting for your answer.
  const messages = ctl.model.plan.urgentMessages.filter(
    (m) => decisionOf(m, ctl.decisions) !== "info",
  );
  const tasks = allTasks(ctl.model.plan);

  return (
    <aside
      aria-label="Urgent clearance"
      className="flex min-h-0 flex-col border-l border-slate-200 dark:border-slate-800"
    >
      <header className="flex items-center justify-between px-4 pb-2 pt-4">
        <div>
          <h2 className="flex items-center gap-2 text-sm font-semibold text-slate-800 dark:text-slate-100">
            <span className="size-2 rounded-full bg-rose-500" />
            Urgent clearance
          </h2>
          <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
            Decide on these first.
          </p>
        </div>
        <span className="rounded-full bg-rose-100 px-2 py-0.5 text-xs font-semibold tabular-nums text-rose-700 dark:bg-rose-950 dark:text-rose-300">
          {messages.length}
        </span>
      </header>

      <div className="flex-1 space-y-2 overflow-y-auto overflow-x-hidden px-4 pb-4 pt-1">
        {messages.length === 0 && (
          <div className="rounded-lg border border-dashed border-slate-300 px-3 py-8 text-center dark:border-slate-700">
            <Icon name="check" className="mx-auto size-5 text-emerald-500" />
            <p className="mt-2 text-xs text-slate-500">Nothing urgent is waiting on you.</p>
          </div>
        )}
        <AnimatePresence initial={false}>
          {messages.map((m) => {
            const linked = tasks.find((t) => t.sourceMessageId === m.id);
            return (
              <motion.article
                key={m.id}
                layout
                initial={{ opacity: 0, x: 24 }}
                animate={{ opacity: 1, x: 0, transition: spring }}
                exit={{ opacity: 0, x: 60, scale: 0.92, transition: { duration: 0.22 } }}
                aria-label={m.subject ?? m.senderName}
                className="rounded-lg border border-slate-200 bg-white p-3 shadow-[0_1px_2px_rgba(15,23,42,0.04)] dark:border-slate-800 dark:bg-slate-900"
              >
                <div className="flex items-start gap-2.5">
                  <Avatar name={m.senderName} />
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center justify-between gap-2 text-[11px] text-slate-500">
                      <span className="truncate font-medium text-slate-700 dark:text-slate-200">
                        {m.senderName}
                      </span>
                      <span className="flex shrink-0 items-center gap-1">
                        {m.isRead === false && (
                          <span title="Unread" className="size-1.5 rounded-full bg-[#4F8CFF]" />
                        )}
                        {relativeTime(m.receivedAt, nowSec)}
                      </span>
                    </div>
                    <p className="mt-0.5 line-clamp-2 text-[13px] font-semibold leading-snug">
                      {m.subject ?? "(no subject)"}
                    </p>
                    <p className="mt-0.5 line-clamp-2 text-xs text-slate-500 dark:text-slate-400">
                      {m.snippet}
                    </p>
                    {m.urgencyReason && (
                      <span className="mt-1.5 inline-block rounded bg-rose-50 px-1.5 py-px text-[10.5px] font-medium text-rose-700 dark:bg-rose-950 dark:text-rose-300">
                        {m.urgencyReason}
                      </span>
                    )}
                  </div>
                </div>
                <div className="mt-2.5 flex gap-1.5">
                  <button
                    onClick={() => ctl.clearMessage(m)}
                    className="rounded-md bg-slate-900 px-2.5 py-1 text-xs font-medium text-white hover:bg-slate-700 dark:bg-slate-100 dark:text-slate-900"
                  >
                    Clear
                  </button>
                  <select
                    aria-label="Defer until"
                    value=""
                    onChange={(e) => {
                      if (e.target.value) ctl.deferMessage(m, snoozeUntil(e.target.value, nowSec));
                    }}
                    className="rounded-md border border-slate-200 bg-transparent px-1.5 py-1 text-xs font-medium hover:bg-slate-50 dark:border-slate-700 dark:hover:bg-slate-800"
                  >
                    <option value="">Defer…</option>
                    {SNOOZE_OPTIONS.map(([key, text]) => (
                      <option key={key} value={key}>
                        {text}
                      </option>
                    ))}
                  </select>
                  <SourceLink message={m} variant="icon" />
                  <button
                    onClick={() => {
                      const id = linked?.id ?? ctl.triage(m, "action", { priority: "urgent" });
                      if (id) select(id);
                    }}
                    className="ml-auto rounded-md px-2 py-1 text-xs font-medium text-[#1D4ED8] hover:bg-[#4F8CFF]/10 dark:text-[#1D4ED8] dark:hover:bg-indigo-950"
                  >
                    {linked ? "Open task" : "Need my action"}
                  </button>
                </div>
              </motion.article>
            );
          })}
        </AnimatePresence>
      </div>
    </aside>
  );
}
