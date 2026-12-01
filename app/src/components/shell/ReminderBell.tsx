import { AnimatePresence, motion } from "framer-motion";
import { useEffect, useMemo, useRef, useState } from "react";
import {
  buildReminders,
  isSnoozed,
  loadSnoozes,
  saveSnoozes,
  untilTomorrowMorning,
  type Reminder,
  type ReminderKind,
  type Snoozes,
} from "../../lib/reminders";
import { usePlanner } from "../planner/PlannerContext";

const KIND: Record<ReminderKind, { label: string; dot: string }> = {
  overdue: { label: "Overdue", dot: "bg-rose-500" },
  due: { label: "Due soon", dot: "bg-amber-500" },
  followup: { label: "Follow up", dot: "bg-violet-500" },
  pending: { label: "Still pending", dot: "bg-sky-500" },
};

/** The bell in the top bar: what needs attention next, with one-click Snooze and Done. */
export default function ReminderBell({ onOpenInbox }: { onOpenInbox: () => void }) {
  const { ctl, nowSec, select } = usePlanner();
  const [open, setOpen] = useState(false);
  const [snoozes, setSnoozes] = useState<Snoozes>(loadSnoozes);
  const box = useRef<HTMLDivElement>(null);

  const all = useMemo(
    () => buildReminders(ctl.model.plan, ctl.decisions, nowSec),
    [ctl.model.plan, ctl.decisions, nowSec],
  );
  const list = all.filter((r) => !isSnoozed(snoozes, r.id, nowSec));
  const hidden = all.length - list.length;

  useEffect(() => saveSnoozes(snoozes, nowSec), [snoozes, nowSec]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    const onDown = (e: MouseEvent) => {
      if (box.current && !box.current.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener("keydown", onKey);
    document.addEventListener("mousedown", onDown);
    return () => {
      document.removeEventListener("keydown", onKey);
      document.removeEventListener("mousedown", onDown);
    };
  }, [open]);

  const snooze = (r: Reminder, until: number) => setSnoozes((s) => ({ ...s, [r.id]: until }));
  const message = (r: Reminder) => {
    const plan = ctl.model.plan;
    const all = [
      ...(plan.urgentMessages ?? []),
      ...(plan.actionMessages ?? []),
      ...(plan.fyiMessages ?? []),
      ...(plan.teamsPending ?? []),
      ...(plan.jiraPending ?? []),
    ];
    return all.find((m) => m.id === r.messageId);
  };

  const open_ = (r: Reminder) => {
    setOpen(false);
    if (r.taskId) select(r.taskId);
    else onOpenInbox();
  };

  return (
    <div ref={box} className="relative">
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        aria-expanded={open}
        aria-haspopup="dialog"
        className="relative flex items-center gap-2 rounded-full border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 transition-colors duration-200 hover:bg-slate-50"
      >
        Reminders{" "}
        {list.length > 0 && (
          <span
            className={`min-w-5 rounded-full px-1.5 py-px text-center text-[11px] font-semibold tabular-nums text-white ${list.some((r) => r.kind === "overdue") ? "bg-rose-500" : "bg-[#2F6FE6]"}`}
          >
            {list.length}
          </span>
        )}
      </button>

      <AnimatePresence>
        {open && (
          <motion.div
            role="dialog"
            aria-label="Reminders"
            initial={{ opacity: 0, y: -6 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -6 }}
            transition={{ duration: 0.16 }}
            className="absolute right-0 top-full z-30 mt-2 max-h-[70vh] w-[400px] overflow-y-auto rounded-2xl border border-slate-200 bg-white p-4 shadow-xl"
          >
            <div className="flex items-baseline justify-between">
              <h2 className="text-sm font-semibold">What needs you next</h2>
              {hidden > 0 && (
                <button
                  type="button"
                  onClick={() => setSnoozes({})}
                  className="text-xs text-[#1D4ED8] hover:underline"
                >
                  Show {hidden} snoozed
                </button>
              )}
            </div>
            {list.length === 0 ? (
              <p className="mt-3 rounded-xl bg-slate-50 px-3 py-3 text-sm text-slate-600">
                All clear. Nothing is overdue, due soon or waiting on a reply.
              </p>
            ) : (
              <ul className="mt-3 space-y-2.5">
                {list.map((r) => (
                  <li key={r.id} className="rounded-xl border border-slate-100 p-3">
                    <div className="flex items-center gap-2 text-[11px] font-semibold uppercase tracking-wide text-slate-500">
                      <span className={`size-2 rounded-full ${KIND[r.kind].dot}`} aria-hidden />
                      {KIND[r.kind].label}
                    </div>
                    <p className="mt-1 text-sm font-medium">{r.title}</p>
                    <p className="text-xs text-slate-600">{r.detail}</p>
                    <div className="mt-2 flex flex-wrap items-center gap-1.5">
                      <button
                        type="button"
                        aria-label={`Open: ${r.title}`}
                        onClick={() => open_(r)}
                        className="rounded-lg bg-[#2F6FE6] px-2.5 py-1 text-xs font-semibold text-white hover:bg-[#1D4ED8]"
                      >
                        Open
                      </button>
                      {r.kind === "followup" && (
                        <button
                          type="button"
                          aria-label={`Got a reply: ${r.title}`}
                          onClick={() => {
                            const m = message(r);
                            if (m) ctl.triage(m, "info");
                          }}
                          className="rounded-lg border border-slate-200 px-2.5 py-1 text-xs font-medium hover:bg-slate-50"
                        >
                          Got a reply
                        </button>
                      )}
                      {(r.kind === "overdue" || r.kind === "due" || r.kind === "pending") &&
                        r.taskId && (
                          <button
                            type="button"
                            aria-label={`Done: ${r.title}`}
                            onClick={() => ctl.toggleItem(r.taskId!, true)}
                            className="rounded-lg border border-slate-200 px-2.5 py-1 text-xs font-medium hover:bg-slate-50"
                          >
                            Done
                          </button>
                        )}
                      <button
                        type="button"
                        aria-label={`Snooze 1 hour: ${r.title}`}
                        onClick={() => snooze(r, nowSec + 3600)}
                        className="rounded-lg px-2 py-1 text-xs text-slate-600 hover:bg-slate-100"
                      >
                        1h
                      </button>
                      <button
                        type="button"
                        aria-label={`Snooze until tomorrow: ${r.title}`}
                        onClick={() => snooze(r, untilTomorrowMorning(nowSec))}
                        className="rounded-lg px-2 py-1 text-xs text-slate-600 hover:bg-slate-100"
                      >
                        Tomorrow
                      </button>
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}
