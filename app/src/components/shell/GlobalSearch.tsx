import { motion } from "framer-motion";
import { useEffect, useMemo, useRef, useState } from "react";
import { dueLabel, relativeTime } from "../../lib/plan";
import { backdropVariants, dialogVariants, spring } from "../../lib/motion";
import { highlight, searchAll } from "../../lib/search";
import { STATUS_STYLE, taskStatus } from "../../lib/taskStatus";
import type { ActionItemDTO, MessageDTO } from "../../types";
import Avatar from "../Avatar";
import Icon, { type IconName } from "../ui/Icon";

export interface Command {
  id: string;
  label: string;
  hint?: string;
  icon: IconName;
  run: () => void;
}

type Row =
  | { key: string; section: "Tasks"; task: ActionItemDTO }
  | { key: string; section: "Mail"; message: MessageDTO }
  | { key: string; section: "Actions"; command: Command };

const PRIORITY_DOT = {
  urgent: "bg-rose-500",
  high: "bg-amber-500",
  medium: "bg-[#4F8CFF]",
  low: "bg-slate-400",
};

function Highlighted({ text, query }: { text: string; query: string }) {
  return (
    <>
      {highlight(text, query).map((s, i) =>
        s.match ? (
          <mark key={i} className="rounded bg-[#E9C46A]/40 px-0.5 text-inherit">
            {s.text}
          </mark>
        ) : (
          <span key={i}>{s.text}</span>
        ),
      )}
    </>
  );
}

/**
 * Ctrl+K: one search box for every task (open and done), every synced email and
 * every app action. Vault secrets are deliberately not indexed.
 */
export default function GlobalSearch({
  commands,
  tasks,
  messages,
  nowSec,
  onOpenTask,
  onOpenMail,
  onOpenSource,
  onClose,
}: {
  commands: Command[];
  tasks: ActionItemDTO[];
  messages: MessageDTO[];
  nowSec: number;
  onOpenTask: (id: string) => void;
  onOpenMail: (m: MessageDTO) => void;
  /** Opens the email in Outlook or the chat in Teams. */
  onOpenSource?: (m: MessageDTO) => void;
  onClose: () => void;
}) {
  const [q, setQ] = useState("");
  const [index, setIndex] = useState(0);
  const listRef = useRef<HTMLDivElement>(null);

  const rows = useMemo<Row[]>(() => {
    const hits = searchAll(q, tasks, messages, nowSec);
    const needle = q.trim().toLowerCase();
    const cmds = commands
      .filter((c) => !needle || c.label.toLowerCase().includes(needle))
      .slice(0, needle ? 4 : 6);
    return [
      ...hits.tasks.map<Row>((h) => ({ key: `t-${h.task.id}`, section: "Tasks", task: h.task })),
      ...hits.mail.map<Row>((h) => ({
        key: `m-${h.message.id}`,
        section: "Mail",
        message: h.message,
      })),
      ...cmds.map<Row>((c) => ({ key: `c-${c.id}`, section: "Actions", command: c })),
    ];
  }, [q, tasks, messages, commands, nowSec]);

  useEffect(() => setIndex(0), [q]);
  useEffect(() => {
    listRef.current?.querySelector(`[data-i="${index}"]`)?.scrollIntoView?.({ block: "nearest" });
  }, [index]);

  const run = (row?: Row) => {
    if (!row) return;
    onClose();
    if (row.section === "Tasks") onOpenTask(row.task.id);
    else if (row.section === "Mail") onOpenMail(row.message);
    else row.command.run();
  };

  const taskCount = rows.filter((r) => r.section === "Tasks").length;

  return (
    <motion.div
      role="dialog"
      aria-modal="true"
      aria-label="Global search"
      variants={backdropVariants}
      initial="hidden"
      animate="show"
      exit="exit"
      className="fixed inset-0 z-50 flex items-start justify-center bg-[#10214B]/25 pt-[12vh] backdrop-blur-[3px]"
      onMouseDown={(e) => e.target === e.currentTarget && onClose()}
    >
      <motion.div
        variants={dialogVariants}
        className="w-full max-w-2xl overflow-hidden rounded-3xl border border-white/70 bg-white/95 shadow-[0_40px_90px_-30px_rgba(16,33,75,0.55)] backdrop-blur-xl"
      >
        <label className="flex items-center gap-3 border-b border-slate-100 px-5">
          <motion.span
            animate={{ rotate: q ? 90 : 0, scale: q ? 1.1 : 1 }}
            transition={spring}
            className="inline-flex text-[#1D4ED8]"
          >
            <Icon name="search" className="size-5" />
          </motion.span>
          <input
            autoFocus
            value={q}
            onChange={(e) => setQ(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "ArrowDown") {
                e.preventDefault();
                setIndex((i) => Math.min(i + 1, rows.length - 1));
              } else if (e.key === "ArrowUp") {
                e.preventDefault();
                setIndex((i) => Math.max(i - 1, 0));
              } else if (e.key === "Enter") {
                e.preventDefault();
                const row = rows[index];
                if (e.shiftKey && row?.section === "Mail" && onOpenSource) {
                  onClose();
                  onOpenSource(row.message);
                } else run(row);
              } else if (e.key === "Escape") {
                onClose();
              }
            }}
            placeholder="Search tasks, mail and actions…"
            aria-label="Search"
            className="h-14 w-full bg-transparent text-[15px] outline-none placeholder:text-slate-400"
          />
          <kbd className="rounded-md border border-slate-200 px-1.5 py-0.5 text-[10px] text-slate-400">
            Esc
          </kbd>
        </label>

        <div
          ref={listRef}
          role="listbox"
          aria-label="Results"
          className="max-h-[56vh] overflow-y-auto overflow-x-hidden p-2"
        >
          {rows.length === 0 && (
            <motion.div
              initial={{ opacity: 0, y: 6 }}
              animate={{ opacity: 1, y: 0 }}
              className="px-4 py-12 text-center"
            >
              <motion.div
                animate={{ y: [0, -6, 0] }}
                transition={{ duration: 2.4, repeat: Infinity, ease: "easeInOut" }}
                className="inline-block text-slate-300"
              >
                <Icon name="search" className="size-8" />
              </motion.div>
              <p className="mt-3 text-sm font-medium text-slate-700">Nothing matches “{q}”</p>
              <p className="mt-1 text-xs text-slate-500">
                Search checks task titles, notes, priority, status and email senders.
              </p>
            </motion.div>
          )}

          {rows.map((row, i) => {
            const first = i === 0 || rows[i - 1]!.section !== row.section;
            const active = i === index;
            return (
              <div key={row.key}>
                {first && (
                  <p className="px-3 pb-1 pt-3 text-[11px] font-semibold uppercase tracking-[0.08em] text-slate-400">
                    {row.section === "Tasks" && !q.trim() ? "Needs attention" : row.section}
                    {row.section === "Tasks" && q.trim() && (
                      <span className="ml-1.5 normal-case tracking-normal text-slate-300">
                        {taskCount}
                      </span>
                    )}
                  </p>
                )}
                <motion.button
                  data-i={i}
                  role="option"
                  aria-selected={active}
                  initial={{ opacity: 0, x: -6 }}
                  animate={{
                    opacity: 1,
                    x: 0,
                    transition: { ...spring, delay: Math.min(i * 0.02, 0.2) },
                  }}
                  onMouseEnter={() => setIndex(i)}
                  onClick={() => run(row)}
                  className="relative flex w-full items-center gap-3 rounded-2xl px-3 py-2.5 text-left"
                >
                  {active && (
                    <motion.span
                      layoutId="search-active"
                      transition={spring}
                      className="absolute inset-0 rounded-2xl bg-[#4F8CFF]/10 ring-1 ring-[#4F8CFF]/20"
                    />
                  )}
                  {row.section === "Tasks" && (
                    <>
                      <span
                        className={`relative size-2 shrink-0 rounded-full ${PRIORITY_DOT[row.task.priority]}`}
                      />
                      <span className="relative min-w-0 flex-1">
                        <span
                          className={`block truncate text-sm font-medium ${row.task.isCompleted ? "text-slate-400 line-through" : "text-slate-800"}`}
                        >
                          <Highlighted text={row.task.title} query={q} />
                        </span>
                        {row.task.notes && q.trim() && (
                          <span className="block truncate text-xs text-slate-400">
                            <Highlighted text={row.task.notes} query={q} />
                          </span>
                        )}
                      </span>
                      {row.task.dueDate !== undefined && !row.task.isCompleted && (
                        <span className="relative text-xs text-slate-400">
                          {dueLabel(row.task.dueDate, nowSec)}
                        </span>
                      )}
                      <span
                        className={`relative rounded-full px-2 py-0.5 text-[11px] font-medium ${STATUS_STYLE[taskStatus(row.task, nowSec)].chip}`}
                      >
                        {STATUS_STYLE[taskStatus(row.task, nowSec)].label}
                      </span>
                    </>
                  )}
                  {row.section === "Mail" && (
                    <>
                      <span className="relative">
                        <Avatar name={row.message.senderName} />
                      </span>
                      <span className="relative min-w-0 flex-1">
                        <span className="block truncate text-sm font-medium text-slate-800">
                          <Highlighted text={row.message.subject ?? "(no subject)"} query={q} />
                        </span>
                        <span className="block truncate text-xs text-slate-500">
                          <Highlighted text={row.message.senderName} query={q} />
                        </span>
                      </span>
                      <span className="relative text-xs text-slate-400">
                        {relativeTime(row.message.receivedAt, nowSec)}
                      </span>
                    </>
                  )}
                  {row.section === "Actions" && (
                    <>
                      <span className="relative flex size-7 items-center justify-center rounded-lg bg-slate-100 text-slate-500">
                        <Icon name={row.command.icon} className="size-4" />
                      </span>
                      <span className="relative flex-1 text-sm text-slate-700">
                        {row.command.label}
                      </span>
                      {row.command.hint && (
                        <kbd className="relative rounded-md border border-slate-200 px-1.5 text-[10px] text-slate-400">
                          {row.command.hint}
                        </kbd>
                      )}
                    </>
                  )}
                  {active && (
                    <motion.span
                      initial={{ opacity: 0, x: -4 }}
                      animate={{ opacity: 1, x: 0 }}
                      className="relative text-[#1D4ED8]"
                    >
                      <Icon name="arrowUpRight" className="size-4" />
                    </motion.span>
                  )}
                </motion.button>
              </div>
            );
          })}
        </div>

        <footer className="flex items-center gap-4 border-t border-slate-100 bg-slate-50/70 px-5 py-2.5 text-[11px] text-slate-400">
          <span>
            <kbd className="font-sans">↑↓</kbd> navigate
          </span>
          <span>
            <kbd className="font-sans">Enter</kbd> open
          </span>
          <span>
            <kbd className="font-sans">Shift+Enter</kbd> open in Outlook / Teams
          </span>
          <span className="ml-auto">
            Searches {tasks.length} tasks and {messages.length} emails
          </span>
        </footer>
      </motion.div>
    </motion.div>
  );
}
