import { motion } from "framer-motion";
import { useRef, useState, type FormEvent } from "react";
import {
  backdropVariants,
  bouncy,
  dialogVariants,
  fadeUp,
  spring,
  stagger,
} from "../../lib/motion";
import { DURATIONS, formatDuration, parseQuickAdd } from "../../lib/schedule";
import { nextSlot } from "../../lib/taskStatus";
import type { Priority } from "../../types";
import { PRIORITIES, PRIORITY_STYLE } from "../planner/taskStyle";
import Icon from "../ui/Icon";

type When = "none" | "next" | "tomorrow";

export interface NewTaskInput {
  title: string;
  priority: Priority;
  durationMinutes: number;
  scheduledStart?: number;
  dueDate?: number;
  notes?: string;
}

const WHEN: [When, string][] = [
  ["none", "Later"],
  ["next", "Next slot"],
  ["tomorrow", "Tomorrow"],
];

const label = "text-[11px] font-semibold uppercase tracking-[0.08em] text-slate-400";

export default function NewTaskDialog({
  nowSec,
  onCreate,
  onClose,
}: {
  nowSec: number;
  onCreate: (t: NewTaskInput) => void;
  onClose: () => void;
}) {
  const [title, setTitle] = useState("");
  const [priority, setPriority] = useState<Priority>("medium");
  const [duration, setDuration] = useState(30);
  const [when, setWhen] = useState<When>("none");
  const [notes, setNotes] = useState("");

  // The dialog animates out, so a second Enter can arrive after a successful save.
  const submitted = useRef(false);

  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (submitted.current) return;
    const parsed = parseQuickAdd(title, new Date(nowSec * 1000));
    if (!parsed.title) return;
    const tomorrow9 = new Date(nowSec * 1000);
    tomorrow9.setDate(tomorrow9.getDate() + 1);
    tomorrow9.setHours(9, 0, 0, 0);
    submitted.current = true;
    onCreate({
      title: parsed.title,
      priority: parsed.priority ?? priority,
      durationMinutes: parsed.durationMinutes ?? duration,
      scheduledStart:
        when === "next"
          ? nextSlot(nowSec)
          : when === "tomorrow"
            ? Math.floor(tomorrow9.getTime() / 1000)
            : undefined,
      dueDate: parsed.dueDate,
      notes: notes.trim() || undefined,
    });
    onClose();
  };

  const seg = (active: boolean) =>
    `relative rounded-xl border px-3 py-2 text-[13px] font-medium transition-colors duration-200 ${
      active
        ? "border-[#4F8CFF]/40 text-[#1D4ED8]"
        : "border-slate-200 text-slate-600 hover:border-slate-300"
    }`;

  return (
    <motion.div
      role="dialog"
      aria-modal="true"
      aria-label="New task"
      variants={backdropVariants}
      initial="hidden"
      animate="show"
      exit="exit"
      onMouseDown={(e) => e.target === e.currentTarget && onClose()}
      onKeyDown={(e) => e.key === "Escape" && onClose()}
      className="fixed inset-0 z-50 flex items-start justify-center bg-[#10214B]/20 pt-[12vh] backdrop-blur-[3px]"
    >
      <motion.form
        onSubmit={submit}
        variants={dialogVariants}
        className="w-full max-w-lg rounded-3xl border border-white/70 bg-white/95 p-6 shadow-[0_40px_80px_-30px_rgba(16,33,75,0.5)] backdrop-blur-xl"
      >
        <motion.div variants={stagger(0.05, 0.05)} initial="hidden" animate="show">
          <motion.div variants={fadeUp} className="flex items-center justify-between">
            <h2 className="flex items-center gap-2 text-lg font-semibold tracking-tight">
              <motion.span
                initial={{ rotate: -90, scale: 0 }}
                animate={{ rotate: 0, scale: 1, transition: bouncy }}
                className="flex size-7 items-center justify-center rounded-lg bg-[#4F8CFF]/10 text-[#1D4ED8]"
              >
                <Icon name="plus" className="size-4" strokeWidth={2.4} />
              </motion.span>
              New task
            </h2>
            <motion.button
              type="button"
              onClick={onClose}
              aria-label="Close"
              whileHover={{ rotate: 90 }}
              transition={spring}
              className="rounded-lg p-1 text-slate-400 transition-colors duration-200 hover:bg-slate-100 hover:text-slate-700"
            >
              <Icon name="x" />
            </motion.button>
          </motion.div>

          <motion.div variants={fadeUp}>
            <input
              autoFocus
              aria-label="Task title"
              value={title}
              maxLength={500}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="What needs doing?"
              className="mt-4 w-full rounded-2xl border border-slate-200 px-4 py-3 text-[15px] outline-none transition duration-200 placeholder:text-slate-400 focus:border-[#4F8CFF] focus:ring-4 focus:ring-[#4F8CFF]/15"
            />
            <p className="mt-1.5 px-1 text-xs text-slate-400">
              Tip: type “!high” or “45m” in the title.
            </p>
          </motion.div>

          <motion.div variants={fadeUp}>
            <p className={`mt-5 ${label}`}>Priority</p>
            <div className="mt-2 grid grid-cols-4 gap-2">
              {PRIORITIES.map((p) => (
                <motion.button
                  type="button"
                  key={p}
                  aria-pressed={priority === p}
                  onClick={() => setPriority(p)}
                  whileTap={{ scale: 0.92 }}
                  className={`${seg(priority === p)} flex items-center justify-center gap-1.5`}
                >
                  {priority === p && (
                    <motion.span
                      layoutId="new-priority"
                      transition={bouncy}
                      className="absolute inset-0 rounded-xl bg-[#4F8CFF]/10"
                    />
                  )}
                  <span className={`relative size-2 rounded-full ${PRIORITY_STYLE[p].dot}`} />
                  <span className="relative">{PRIORITY_STYLE[p].label}</span>
                </motion.button>
              ))}
            </div>
          </motion.div>

          <motion.div variants={fadeUp} className="mt-5 grid grid-cols-2 gap-4">
            <label className="block">
              <span className={label}>Estimate</span>
              <select
                value={duration}
                onChange={(e) => setDuration(Number(e.target.value))}
                className="mt-2 w-full rounded-xl border border-slate-200 px-3 py-2 text-sm outline-none focus:border-[#4F8CFF]"
              >
                {DURATIONS.map((d) => (
                  <option key={d} value={d}>
                    {formatDuration(d)}
                  </option>
                ))}
              </select>
            </label>
            <div>
              <span className={label}>Schedule</span>
              <div className="mt-2 flex gap-1.5">
                {WHEN.map(([k, l]) => (
                  <motion.button
                    type="button"
                    key={k}
                    aria-pressed={when === k}
                    onClick={() => setWhen(k)}
                    whileTap={{ scale: 0.92 }}
                    className={`${seg(when === k)} flex-1 px-2`}
                  >
                    {when === k && (
                      <motion.span
                        layoutId="new-when"
                        transition={bouncy}
                        className="absolute inset-0 rounded-xl bg-[#4F8CFF]/10"
                      />
                    )}
                    <span className="relative">{l}</span>
                  </motion.button>
                ))}
              </div>
            </div>
          </motion.div>

          <motion.textarea
            variants={fadeUp}
            aria-label="Notes"
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
            rows={3}
            placeholder="Notes (optional)"
            className="mt-5 w-full resize-none rounded-2xl border border-slate-200 px-4 py-3 text-sm outline-none transition duration-200 focus:border-[#4F8CFF] focus:ring-4 focus:ring-[#4F8CFF]/15"
          />

          <motion.div variants={fadeUp} className="mt-5 flex justify-end gap-2">
            <button
              type="button"
              onClick={onClose}
              className="rounded-xl px-4 py-2 text-sm font-medium text-slate-600 transition duration-200 hover:bg-slate-100"
            >
              Cancel
            </button>
            <motion.button
              whileHover={{ y: -1, scale: 1.02 }}
              whileTap={{ scale: 0.95 }}
              transition={bouncy}
              disabled={!title.trim()}
              className="shimmer relative overflow-hidden rounded-xl bg-[#2F6FE6] px-5 py-2 text-sm font-semibold text-white shadow-[0_10px_24px_-10px_rgba(79,140,255,0.9)] transition-colors duration-200 hover:bg-[#1D4ED8] disabled:opacity-50"
            >
              Create task
            </motion.button>
          </motion.div>
        </motion.div>
      </motion.form>
    </motion.div>
  );
}
