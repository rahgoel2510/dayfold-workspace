import { AnimatePresence, motion } from "framer-motion";
import { useCallback, useEffect, useMemo, useState } from "react";
import {
  api as defaultApi,
  integrationsApi as defaultIntegrations,
  vaultApi as defaultVault,
  type IntegrationsApi,
  type PlanApi,
  type VaultApi,
} from "../../api";
import { DEFAULT_SETTINGS } from "../../api/integrations";
import type { AppSettings } from "../../types";
import SyncOverlay from "../fx/SyncOverlay";
import McpPanel from "./McpPanel";
import ReminderBell from "./ReminderBell";
import SettingsView from "../views/SettingsView";
import { useNow } from "../../hooks/useNow";
import { usePlan, type PlanController } from "../../hooks/usePlan";
import { pageVariants, spring } from "../../lib/motion";
import { sortMessages } from "../../lib/triage";
import { allMessages, allTasks } from "../../state/planReducer";
import type { MessageDTO } from "../../types";
import { useCelebrate } from "../fx/Celebration";
import { PlannerProvider } from "../planner/PlannerContext";
import TaskDetailPanel from "../planner/TaskDetailPanel";
import Icon from "../ui/Icon";
import InboxView from "../views/InboxView";
import ProjectsView from "../views/ProjectsView";
import ReportsView from "../views/ReportsView";
import TasksView from "../views/TasksView";
import TodayView from "../views/TodayView";
import VaultView from "../views/VaultView";
import WeekView from "../views/WeekView";
import Backdrop from "./Backdrop";
import GlobalSearch, { type Command } from "./GlobalSearch";
import NewTaskDialog from "./NewTaskDialog";
import Sidebar, { ALL_NAV, type View } from "./Sidebar";

const isTyping = (el: EventTarget | null) =>
  el instanceof HTMLElement &&
  (el.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(el.tagName));

const SHORTCUTS = Object.fromEntries(
  ALL_NAV.map((n) => [n.shortcut.toLowerCase(), n.key]),
) as Record<string, View>;

export default function AppShell({
  planApi = defaultApi,
  vault = defaultVault,
  integrations = defaultIntegrations,
}: {
  planApi?: PlanApi;
  vault?: VaultApi | null;
  integrations?: IntegrationsApi;
}) {
  const celebrate = useCelebrate();
  const [settings, setSettings] = useState<AppSettings>(DEFAULT_SETTINGS);
  useEffect(() => {
    integrations
      .getSettings()
      .then(setSettings)
      .catch(() => undefined);
  }, [integrations]);

  const base = usePlan(planApi, {
    syncDays: settings.outlook.syncDays,
    autoSyncMinutes: settings.outlook.autoSyncMinutes,
    onSynced: (plan) => {
      const s = plan.stats;
      if (!s) return;
      const teams =
        s.teams !== undefined
          ? ` · ${s.teams} Teams ${s.teams === 1 ? "reply" : "replies"} waiting`
          : "";
      const jira =
        s.jira !== undefined ? ` · ${s.jira} Jira ${s.jira === 1 ? "issue" : "issues"}` : "";
      celebrate({
        quiet: true,
        message: `Synced ${s.scanned} emails${teams}${jira}. Check Inbox to say which are waiting on you.`,
      });
    },
  });
  const nowSec = useNow();
  const [view, setView] = useState<View>("tasks");
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [search, setSearch] = useState(false);
  const [newTask, setNewTask] = useState(false);
  const { model } = base;

  // Completing a task fires a confetti burst; finishing the last open one fires a big one.
  const ctl = useMemo<PlanController>(
    () => ({
      ...base,
      toggleItem: (id, completed) => {
        base.toggleItem(id, completed);
        if (!completed) return;
        const stillOpen = allTasks(base.model.plan).filter(
          (t) => !t.isCompleted && t.id !== id,
        ).length;
        celebrate(
          stillOpen === 0
            ? { big: true, message: "Everything is done. Enjoy the quiet." }
            : undefined,
        );
      },
    }),
    [base, celebrate],
  );

  const go = useCallback((v: View) => {
    setView(v);
    if (v === "notes") setSelectedId(null);
  }, []);

  const commands = useMemo<Command[]>(
    () => [
      { id: "new", label: "New task", hint: "N", icon: "plus", run: () => setNewTask(true) },
      ...ALL_NAV.map<Command>((n) => ({
        id: n.key,
        label: `Go to ${n.label}`,
        hint: n.shortcut,
        icon: n.icon,
        run: () => go(n.key),
      })),
      {
        id: "sync",
        label: "Sync Outlook and Teams now",
        icon: "refresh" as const,
        run: () => void ctl.sync(),
      },
      {
        id: "settings",
        label: "Open settings",
        hint: ",",
        icon: "settings" as const,
        run: () => go("settings"),
      },
      { id: "mcp", label: "MCP server settings", icon: "plug" as const, run: () => go("settings") },
      ...(vault
        ? [
            {
              id: "lock",
              label: "Lock notes vault",
              hint: "L",
              icon: "lock" as const,
              run: () => void vault.lock(),
            },
          ]
        : []),
    ],
    [ctl, go, vault],
  );

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      // Global search works everywhere, including inside text fields.
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setNewTask(false);
        setSearch((s) => !s);
        return;
      }
      if (e.key === "Escape") {
        setSearch(false);
        setSelectedId(null);
        return;
      }
      if (search || newTask || isTyping(e.target) || e.ctrlKey || e.metaKey || e.altKey) return;
      const k = e.key.toLowerCase();
      if (k === "n") {
        e.preventDefault();
        setNewTask(true);
      } else if (k === "l" && vault) void vault.lock();
      else if (k === ",") go("settings");
      else if (SHORTCUTS[k]) go(SHORTCUTS[k]);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [search, newTask, go, vault]);

  const tasks = allTasks(model.plan);
  const open = tasks.filter((t) => !t.isCompleted);
  const counts: Partial<Record<View, number>> = {
    tasks: open.length,
    inbox: sortMessages(model.plan, ctl.decisions).undecided.length,
  };
  const messages = useMemo(() => allMessages(model.plan), [model.plan]);
  const selectedExists = !!selectedId && tasks.some((t) => t.id === selectedId);

  const openMail = (m: MessageDTO) => {
    const linked = tasks.find((t) => t.sourceMessageId === m.id);
    if (linked) {
      if (view === "notes") setView("tasks");
      setSelectedId(linked.id);
    } else go("inbox");
  };

  const content = () => {
    if (view === "notes") return <VaultView vault={vault} />;
    if (view === "settings")
      return <SettingsView integrations={integrations} settings={settings} onSaved={setSettings} />;
    if (model.status === "loading") return <LoadingState />;
    if (model.status === "error")
      return (
        <div
          role="alert"
          className="m-10 max-w-md rounded-2xl border border-rose-200 bg-white p-6 text-sm"
        >
          <p className="font-medium">Could not load your workspace</p>
          <p className="mt-1 text-slate-500">{model.error}</p>
          <button
            onClick={ctl.reload}
            className="mt-4 rounded-xl border border-slate-200 px-3 py-1.5"
          >
            Retry
          </button>
        </div>
      );
    switch (view) {
      case "mywork":
        return <TodayView />;
      case "inbox":
        return <InboxView />;
      case "projects":
        return <ProjectsView />;
      case "reports":
        return <ReportsView />;
      case "calendar":
        return <WeekView />;
      default:
        return <TasksView />;
    }
  };

  return (
    <PlannerProvider value={{ ctl, nowSec, selectedId, select: setSelectedId }}>
      <Backdrop />
      <div className="flex h-screen overflow-hidden text-slate-900">
        <Sidebar
          view={view}
          onView={go}
          counts={counts}
          syncing={model.syncing}
          canSync={ctl.canSync}
          lastSync={model.plan.stats?.generatedAt}
          nowSec={nowSec}
          onSync={() => void ctl.sync()}
          onSearch={() => setSearch(true)}
          onNewTask={() => setNewTask(true)}
          profileName={settings.profile.displayName}
          onLockVault={vault ? () => void vault.lock() : undefined}
        />

        {/* White content canvas */}
        <motion.main
          initial={{ opacity: 0, y: 16, scale: 0.99 }}
          animate={{ opacity: 1, y: 0, scale: 1, transition: { ...spring, delay: 0.1 } }}
          className="relative m-3 flex min-w-0 flex-1 flex-col overflow-hidden rounded-[28px] bg-white shadow-[0_1px_0_rgba(255,255,255,0.8)_inset,0_30px_60px_-30px_rgba(30,50,100,0.25),0_0_0_1px_rgba(15,23,42,0.04)]"
        >
          <div className="flex shrink-0 items-center justify-end gap-2 border-b border-slate-100 px-6 py-2">
            <ReminderBell onOpenInbox={() => go("inbox")} />
            <McpPanel
              integrations={integrations}
              nowSec={nowSec}
              syncedAt={model.plan.stats?.generatedAt}
              onSettings={setSettings}
              onManage={() => go("settings")}
            />
          </div>
          <AnimatePresence initial={false}>
            {model.notice && (
              <motion.div
                role="status"
                initial={{ height: 0, opacity: 0 }}
                animate={{ height: "auto", opacity: 1 }}
                exit={{ height: 0, opacity: 0 }}
                transition={spring}
                className="overflow-hidden border-b border-amber-100 bg-amber-50 text-sm text-amber-900"
              >
                <div className="flex items-center justify-between px-8 py-2.5">
                  <span className="flex items-center gap-2">
                    <motion.span
                      animate={{ rotate: [0, -12, 12, -6, 0] }}
                      transition={{ duration: 0.6 }}
                      className="inline-flex"
                    >
                      <Icon name="alert" />
                    </motion.span>
                    {model.notice}
                  </span>
                  <button
                    onClick={ctl.dismissNotice}
                    aria-label="Dismiss notice"
                    className="rounded-md px-2 transition duration-200 hover:bg-amber-100"
                  >
                    ×
                  </button>
                </div>
              </motion.div>
            )}
          </AnimatePresence>

          <AnimatePresence mode="wait" initial={false}>
            <motion.div
              key={view === "notes" ? "notes" : `${view}-${model.status}`}
              variants={pageVariants}
              initial="initial"
              animate="enter"
              exit="exit"
              className="flex min-h-0 flex-1 flex-col overflow-hidden"
            >
              {content()}
            </motion.div>
          </AnimatePresence>

          <AnimatePresence>
            {view !== "notes" && view !== "settings" && selectedExists && (
              <TaskDetailPanel key="detail" />
            )}
          </AnimatePresence>

          <SyncOverlay syncing={model.syncing} teams={settings.teams.enabled} />
        </motion.main>
      </div>

      <AnimatePresence>
        {search && (
          <GlobalSearch
            key="search"
            commands={commands}
            tasks={tasks}
            messages={messages}
            nowSec={nowSec}
            onOpenTask={(id) => {
              if (view === "notes") setView("tasks");
              setSelectedId(id);
            }}
            onOpenMail={openMail}
            onOpenSource={(m) => void ctl.openSource(m)}
            onClose={() => setSearch(false)}
          />
        )}
        {newTask && (
          <NewTaskDialog
            key="new-task"
            nowSec={nowSec}
            onClose={() => setNewTask(false)}
            onCreate={(t) => {
              if (view === "notes") setView("tasks");
              setSelectedId(ctl.createTask(t));
              celebrate({ message: "Task added" });
            }}
          />
        )}
      </AnimatePresence>
    </PlannerProvider>
  );
}

/** Skeleton rows with a soft shimmer while the workspace loads. */
function LoadingState() {
  return (
    <div aria-label="Loading your workspace" className="space-y-3 px-10 py-10">
      <div className="h-8 w-48 animate-pulse rounded-xl bg-slate-100" />
      {Array.from({ length: 6 }, (_, i) => (
        <motion.div
          key={i}
          initial={{ opacity: 0, x: -10 }}
          animate={{ opacity: 1, x: 0, transition: { delay: i * 0.06 } }}
          className="h-14 animate-pulse rounded-2xl bg-slate-50"
        />
      ))}
    </div>
  );
}
