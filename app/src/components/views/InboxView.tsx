import { AnimatePresence, motion } from "framer-motion";
import { useMemo, useState } from "react";
import { spring } from "../../lib/motion";
import { relativeTime } from "../../lib/plan";
import { decisionOf, isBulk, makesTask, sortMessages, type Decision } from "../../lib/triage";
import { allTasks } from "../../state/planReducer";
import type { MessageDTO } from "../../types";
import Avatar from "../Avatar";
import SourceLink from "../SourceLink";
import { usePlanner } from "../planner/PlannerContext";
import Icon from "../ui/Icon";
import ProjectPicker, { ProjectChip } from "../ui/ProjectPicker";
import { projectOfKey, type Project } from "../../lib/projects";
import { SyncNowButton } from "./SettingsView";
import { ViewHeader } from "./ViewHeader";

type Tab = "undecided" | Decision;

/** The four answers, in the order work moves: do it, own it, wait on it, or just know about it. */
const CHOICES: { key: Decision; label: string; tab: string; empty: string }[] = [
  {
    key: "action",
    label: "Need my action",
    tab: "Need my action",
    empty: "Nothing needs your action yet.",
  },
  {
    key: "commitment",
    label: "My commitment",
    tab: "My commitments",
    empty: "No open commitments yet.",
  },
  {
    key: "waiting",
    label: "Waiting / follow up",
    tab: "Waiting / follow up",
    empty: "You are not waiting on anyone yet.",
  },
  {
    key: "info",
    label: "For awareness",
    tab: "For awareness",
    empty: "Nothing is filed for awareness yet.",
  },
];
const EMPTY_UNDECIDED = "All caught up. Nothing is waiting for your call.";

/**
 * Inbox triage. Mail and Teams chats are not sorted for you: each one waits here until you say
 * whether it is waiting on you (it becomes a task) or is just informational (it is filed away).
 */
export default function InboxView() {
  const { ctl, nowSec, select } = usePlanner();
  const { plan } = ctl.model;
  const [tab, setTab] = useState<Tab>("undecided");
  const [q, setQ] = useState("");
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [undo, setUndo] = useState<{ text: string; run: () => void }>();

  const sorted = useMemo(() => sortMessages(plan, ctl.decisions), [plan, ctl.decisions]);
  const tasks = allTasks(plan);
  const stats = plan.stats;

  const tabs: { key: Tab; label: string }[] = [
    { key: "undecided", label: "Needs your call" },
    ...CHOICES.map((c) => ({ key: c.key, label: c.tab })),
  ];

  const match = (s?: string) => !q || (s ?? "").toLowerCase().includes(q.toLowerCase());
  const messages = sorted[tab].filter(
    (m) => match(m.subject) || match(m.senderName) || match(m.snippet),
  );

  // Selection never outlives the list it was made in.
  const chosen = messages.filter((m) => selected.has(m.id));
  const toggle = (id: string) =>
    setSelected((s) => {
      const n = new Set(s);
      if (n.has(id)) n.delete(id);
      else n.add(id);
      return n;
    });
  const allChosen = messages.length > 0 && chosen.length === messages.length;
  const bulk = (decision: Decision, label: string) => {
    const run = ctl.bulkTriage(chosen, decision);
    setUndo({ text: `Filed ${chosen.length} as ${label}.`, run });
    setSelected(new Set());
  };
  const bulkProject = (projectId?: string, picked?: Project) => {
    const before = chosen.map((m) => [m.id, ctl.projects.assignments[m.id]] as const);
    ctl.assignProject(
      chosen.map((m) => m.id),
      projectId,
    );
    const name = picked?.name;
    setUndo({
      text: name
        ? `Added ${chosen.length} to ${name}.`
        : `Removed ${chosen.length} from their projects.`,
      run: () => before.forEach(([id, p]) => ctl.assignProject([id], p)),
    });
  };

  const row = (m: MessageDTO, i: number) => {
    const project = projectOfKey(ctl.projects, m.id);
    const linked = tasks.find((t) => t.sourceMessageId === m.id);
    const filedAsBulk = tab === "info" && !ctl.decisions[m.id] && isBulk(m);
    const name = m.subject ?? "(no subject)";
    return (
      <motion.li
        key={m.id}
        layout="position"
        initial={{ opacity: 0, y: 8 }}
        animate={{ opacity: 1, y: 0, transition: { ...spring, delay: Math.min(i * 0.02, 0.25) } }}
        exit={{ opacity: 0, x: 40, transition: { duration: 0.18 } }}
        className="group flex items-start gap-3 px-6 py-3 transition-colors duration-200 hover:bg-[#F5F8FF]"
      >
        <input
          type="checkbox"
          aria-label={`Select: ${name}`}
          checked={selected.has(m.id)}
          onChange={() => toggle(m.id)}
          className="mt-2.5 size-4 shrink-0 cursor-pointer rounded accent-[#4F8CFF]"
        />
        <Avatar name={m.senderName} />
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-2 text-xs">
            {m.isRead === false && (
              <span className="size-1.5 rounded-full bg-[#4F8CFF]" title="Unread" />
            )}
            <span
              className={`truncate ${m.isRead === false ? "font-semibold" : "font-medium"} text-slate-700`}
            >
              {m.senderName}
            </span>
            {m.sourceApp === "jira" && (
              <span className="rounded bg-sky-100 px-1.5 py-px text-[10px] font-semibold uppercase tracking-wide text-sky-700">
                Jira
              </span>
            )}
            {m.sourceApp === "teams" && (
              <span className="rounded bg-violet-100 px-1.5 py-px text-[10px] font-semibold uppercase tracking-wide text-violet-700">
                Teams
              </span>
            )}
            <span className="ml-auto shrink-0 text-slate-500">
              {relativeTime(m.receivedAt, nowSec)}
            </span>
          </div>
          <p className="truncate text-sm font-medium">{name}</p>
          <p className="truncate text-xs text-slate-500">{m.snippet}</p>
          {project && (
            <div className="mt-1">
              <ProjectChip project={project} />
            </div>
          )}
          {filedAsBulk ? (
            <p className="mt-1 text-[11px] font-medium text-slate-500">
              Filed automatically as bulk mail
            </p>
          ) : (
            tab === "undecided" &&
            m.urgencyReason && (
              <p className="mt-1 text-[11px] font-medium text-slate-500">Hint: {m.urgencyReason}</p>
            )
          )}
        </div>
        <div className="flex shrink-0 items-center gap-1.5 self-center">
          <SourceLink message={m} />
          {CHOICES.filter((c) => c.key !== tab).map((c, i) => (
            <button
              key={c.key}
              type="button"
              aria-label={`${c.label}: ${name}`}
              onClick={() => ctl.triage(m, c.key)}
              className={
                tab === "undecided" && i === 0
                  ? "rounded-lg bg-[#2F6FE6] px-2.5 py-1.5 text-xs font-semibold text-white hover:bg-[#1D4ED8]"
                  : "rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-white"
              }
            >
              {c.label}
            </button>
          ))}
          {makesTask(tab === "undecided" ? undefined : tab) && linked && (
            <button
              type="button"
              aria-label={`Open task: ${name}`}
              onClick={() => select(linked.id)}
              className="rounded-lg px-2 py-1 text-xs font-medium text-[#1D4ED8] hover:bg-[#4F8CFF]/10"
            >
              Open task
            </button>
          )}
          {tab !== "undecided" && decisionOf(m, ctl.decisions) && (
            <button
              type="button"
              aria-label={`Ask me again: ${name}`}
              onClick={() => ctl.untriage(m)}
              className="rounded-lg px-2 py-1 text-xs font-medium text-slate-600 hover:bg-slate-100"
            >
              Ask me again
            </button>
          )}
        </div>
      </motion.li>
    );
  };

  const waiting = sorted.undecided.length;
  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <ViewHeader
        title="Inbox triage"
        subtitle={
          waiting > 0
            ? `${waiting} ${waiting === 1 ? "message needs" : "messages need"} your call. File each one: need my action, my commitment, waiting / follow up, or for awareness.`
            : "Everything has your answer. New mail will show up here after the next sync."
        }
      >
        {stats && (
          <span className="text-xs text-slate-500">
            Synced {relativeTime(stats.generatedAt, nowSec)}
          </span>
        )}
        <SyncNowButton compact />
      </ViewHeader>

      <div className="flex items-center justify-between border-b border-slate-200 bg-white px-6">
        <div role="tablist" className="flex gap-5">
          {tabs.map((t) => (
            <button
              key={t.key}
              role="tab"
              aria-selected={tab === t.key}
              onClick={() => {
                setTab(t.key);
                setSelected(new Set());
              }}
              className={`relative py-3 text-sm font-medium transition-colors duration-200 ${tab === t.key ? "text-slate-900" : "text-slate-600 hover:text-slate-900"}`}
            >
              {t.label}
              <span className="ml-1.5 rounded-full bg-slate-100 px-1.5 py-px text-[11px] tabular-nums text-slate-600">
                {sorted[t.key].length}
              </span>
              {tab === t.key && (
                <motion.span
                  layoutId="inbox-tab"
                  transition={spring}
                  className="absolute inset-x-0 -bottom-px h-0.5 rounded-full bg-[#4F8CFF]"
                />
              )}
            </button>
          ))}
        </div>
        <label className="mr-3 flex items-center gap-2 text-xs text-slate-600">
          <input
            type="checkbox"
            aria-label="Select all in this list"
            checked={allChosen}
            disabled={messages.length === 0}
            onChange={() => setSelected(allChosen ? new Set() : new Set(messages.map((m) => m.id)))}
            className="size-4 cursor-pointer rounded accent-[#4F8CFF]"
          />
          Select all
        </label>
        <label className="flex items-center gap-2 rounded-lg border border-slate-200 px-2.5 py-1.5">
          <Icon name="search" className="size-3.5 text-slate-400" />
          <input
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder="Filter…"
            aria-label="Filter messages"
            className="w-48 bg-transparent text-sm outline-none"
          />
        </label>
      </div>

      {chosen.length > 0 && (
        <div
          role="toolbar"
          aria-label="Bulk actions"
          className="flex flex-wrap items-center gap-2 border-b border-[#4F8CFF]/30 bg-[#F5F8FF] px-6 py-2.5"
        >
          <span className="text-sm font-semibold text-slate-800">{chosen.length} selected</span>
          {CHOICES.map((c) => (
            <button
              key={c.key}
              type="button"
              aria-label={`${c.label} (selected)`}
              onClick={() => bulk(c.key, c.label)}
              className="rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
            >
              {c.label}
            </button>
          ))}
          <ProjectPicker
            projects={ctl.projects.projects}
            onPick={bulkProject}
            onCreate={ctl.createProject}
            label="Add to project"
          />
          <button
            type="button"
            onClick={() => setSelected(new Set())}
            className="ml-auto rounded-lg px-2 py-1 text-xs font-medium text-slate-600 hover:bg-white"
          >
            Clear selection
          </button>
        </div>
      )}
      {undo && (
        <div
          role="status"
          className="flex items-center justify-between border-b border-emerald-100 bg-emerald-50 px-6 py-2 text-sm text-emerald-900"
        >
          <span>{undo.text}</span>
          <span className="flex gap-1">
            <button
              type="button"
              onClick={() => {
                undo.run();
                setUndo(undefined);
              }}
              className="rounded-lg px-2 py-1 text-xs font-semibold hover:bg-emerald-100"
            >
              Undo
            </button>
            <button
              type="button"
              aria-label="Dismiss"
              onClick={() => setUndo(undefined)}
              className="rounded-lg px-2 py-1 text-xs hover:bg-emerald-100"
            >
              ×
            </button>
          </span>
        </div>
      )}

      <div className="min-h-0 flex-1 overflow-y-auto overflow-x-hidden bg-white">
        <ul className="divide-y divide-slate-100">
          <AnimatePresence initial={true}>{messages.map(row)}</AnimatePresence>
          {messages.length === 0 && (
            <li className="px-6 py-12 text-center text-sm text-slate-500">
              {q
                ? "No messages match that filter."
                : tab === "undecided"
                  ? EMPTY_UNDECIDED
                  : CHOICES.find((c) => c.key === tab)?.empty}
            </li>
          )}
        </ul>
      </div>
    </div>
  );
}
