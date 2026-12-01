import { useCallback, useEffect, useMemo, useReducer, useRef, useState } from "react";
import { isDesktop, type PlanApi } from "../api";
import {
  addProject,
  assign,
  loadProjects,
  removeProject,
  saveProjects,
  type ProjectState,
} from "../lib/projects";
import { DEFAULT_DURATION } from "../lib/schedule";
import {
  applyDecisions,
  loadDecisions,
  makesTask,
  saveDecisions,
  type Decision,
  type Decisions,
} from "../lib/triage";
import { allTasks, initialModel, planReducer } from "../state/planReducer";
import type {
  ActionItemDTO,
  CreateActionItemDTO,
  MessageDTO,
  PlanStateDTO,
  Priority,
} from "../types";

const DEFER_SECONDS = 3600;
const APP_NAME: Partial<Record<string, string>> = {
  teams: "Teams",
  jira: "Jira",
  outlook: "Outlook",
};
const errText = (e: unknown) => (e instanceof Error ? e.message : String(e));

export type TaskPatch = Partial<
  Pick<
    ActionItemDTO,
    "title" | "notes" | "dueDate" | "priority" | "scheduledStart" | "durationMinutes" | "sortOrder"
  >
>;

/**
 * Plan state with optimistic updates: the UI changes first, the backend call
 * follows, and a failure rolls the change back and surfaces a notice.
 */
export interface SyncOptions {
  syncDays?: number;
  /** 0 turns automatic sync off. Manual sync always works. */
  autoSyncMinutes?: number;
  onSynced?: (plan: PlanStateDTO) => void;
}

export function usePlan(api: PlanApi, options: SyncOptions = {}) {
  const [model, dispatch] = useReducer(planReducer, initialModel);
  const [decisions, setDecisions] = useState<Decisions>(loadDecisions);
  const [projectState, setProjectState] = useState<ProjectState>(loadProjects);
  const projectsRef = useRef(projectState);
  projectsRef.current = projectState;
  const decisionsRef = useRef(decisions);
  decisionsRef.current = decisions;
  const planRef = useRef<PlanStateDTO>(model.plan);
  planRef.current = model.plan;
  const opts = useRef(options);
  opts.current = options;
  const inFlight = useRef(false);
  const autoMinutes = options.autoSyncMinutes ?? 15;

  const notify = useCallback((text: string) => dispatch({ type: "notice", text }), []);

  const sync = useCallback(
    async (days?: number) => {
      if (!api.canSync || inFlight.current) return;
      inFlight.current = true;
      dispatch({ type: "syncing", value: true });
      try {
        const plan = await api.syncOutlook(days ?? opts.current.syncDays ?? 7);
        dispatch({ type: "loaded", plan });
        const skipped = [
          plan.stats?.teamsError && `Teams skipped: ${plan.stats.teamsError}`,
          plan.stats?.jiraError && `Jira skipped: ${plan.stats.jiraError}`,
        ].filter(Boolean);
        if (skipped.length) notify(skipped.join(" "));
        opts.current.onSynced?.(plan);
      } catch (e) {
        notify(`Outlook sync failed: ${errText(e)}`);
      } finally {
        inFlight.current = false;
        dispatch({ type: "syncing", value: false });
      }
    },
    [api, notify],
  );

  const load = useCallback(() => {
    api
      .getPlanState()
      .then((plan) => {
        dispatch({ type: "loaded", plan });
        const age = Date.now() / 1000 - (plan.stats?.generatedAt ?? 0);
        const auto = opts.current.autoSyncMinutes ?? 15;
        if (api.canSync && auto > 0 && age > Math.max(auto, 5) * 60) void sync();
      })
      .catch((e) => dispatch({ type: "load_failed", error: errText(e) }));
  }, [api, sync]);

  useEffect(load, [load]);

  // The quick-capture window (desktop) saves in another webview and pings this one.
  useEffect(() => {
    if (!isDesktop()) return;
    let unlisten: (() => void) | undefined;
    let stopped = false;
    void import("@tauri-apps/api/event").then(({ listen }) =>
      listen("plan-changed", load).then((f) => (stopped ? f() : (unlisten = f))),
    );
    return () => {
      stopped = true;
      unlisten?.();
    };
  }, [load]);

  /** Opens an Outlook email or a Teams chat in its own app. */
  const openSource = useCallback(
    async (m: Pick<MessageDTO, "id" | "sourceApp" | "deepLink">) => {
      try {
        if (m.sourceApp === "teams" || m.sourceApp === "jira") {
          if (!m.deepLink) throw new Error("This item has no link.");
          await api.openLink(m.deepLink);
        } else {
          await api.openInOutlook(m.id);
        }
        return true;
      } catch (e) {
        notify(`Could not open in ${APP_NAME[m.sourceApp] ?? "Outlook"}: ${errText(e)}`);
        return false;
      }
    },
    [api, notify],
  );

  // Background refresh while the app is open.
  useEffect(() => {
    if (!api.canSync || autoMinutes <= 0) return;
    const id = setInterval(() => void sync(), autoMinutes * 60 * 1000);
    return () => clearInterval(id);
  }, [api, sync, autoMinutes]);

  const removeMessage = useCallback(
    (message: MessageDTO, call: () => Promise<void>, failure: string) => {
      dispatch({ type: "message_removed", id: message.id });
      call().catch((e) => {
        dispatch({ type: "message_restored", message });
        notify(`${failure}: ${errText(e)}`);
      });
    },
    [notify],
  );

  /** Clear means "informational": the message leaves the rail but stays listed, and can be undone. */
  const clearMessage = useCallback((message: MessageDTO) => {
    setDecisions((d) => ({ ...d, [message.id]: "info" }));
  }, []);

  const deferMessage = useCallback(
    (message: MessageDTO, until = Math.floor(Date.now() / 1000) + DEFER_SECONDS) => {
      removeMessage(message, () => api.deferMessage(message.id, until), "Could not defer message");
    },
    [api, removeMessage],
  );

  const findTask = useCallback(
    (id: string) => allTasks(planRef.current).find((t) => t.id === id),
    [],
  );

  const toggleItem = useCallback(
    (id: string, completed: boolean) => {
      const before = findTask(id);
      if (!before) return;
      dispatch({ type: "item_patched", id, patch: { isCompleted: completed } });
      api.toggleActionItem(id, completed).catch((e) => {
        dispatch({ type: "item_patched", id, patch: { isCompleted: before.isCompleted } });
        notify(`Could not update task: ${errText(e)}`);
      });
    },
    [api, notify, findTask],
  );

  const updateItem = useCallback(
    (id: string, patch: TaskPatch) => {
      const before = findTask(id);
      if (!before) return;
      const next = { ...before, ...patch };
      const undo = Object.fromEntries(
        Object.keys(patch).map((k) => [k, before[k as keyof TaskPatch]]),
      ) as TaskPatch;
      dispatch({ type: "item_patched", id, patch });
      api
        .updateActionItem(id, {
          title: next.title,
          notes: next.notes,
          dueDate: next.dueDate,
          priority: next.priority,
          scheduledStart: next.scheduledStart,
          durationMinutes: next.durationMinutes ?? DEFAULT_DURATION,
          sortOrder: next.sortOrder,
        })
        .catch((e) => {
          dispatch({ type: "item_patched", id, patch: undo });
          notify(`Could not save task: ${errText(e)}`);
        });
    },
    [api, notify, findTask],
  );

  const deleteItem = useCallback(
    (id: string) => {
      const before = findTask(id);
      if (!before) return;
      dispatch({ type: "item_removed", id });
      api.deleteActionItem(id).catch((e) => {
        dispatch({ type: "item_put", item: before });
        notify(`Could not delete task: ${errText(e)}`);
      });
    },
    [api, notify, findTask],
  );

  const createTask = useCallback(
    (
      input: Omit<CreateActionItemDTO, "id" | "originType"> & {
        originType?: CreateActionItemDTO["originType"];
      },
    ) => {
      const id = crypto.randomUUID();
      const item: ActionItemDTO = {
        id,
        originType: input.originType ?? "thought",
        title: input.title,
        notes: input.notes,
        dueDate: input.dueDate,
        priority: input.priority ?? "medium",
        isCompleted: false,
        sourceMessageId: input.sourceMessageId,
        scheduledStart: input.scheduledStart,
        durationMinutes: input.durationMinutes ?? DEFAULT_DURATION,
      };
      dispatch({ type: "item_put", item });
      api.createActionItem({ ...input, id, originType: item.originType }).catch((e) => {
        dispatch({ type: "item_removed", id });
        notify(`Could not save task: ${errText(e)}`);
      });
      return id;
    },
    [api, notify],
  );

  const dismissNotice = useCallback(() => dispatch({ type: "notice_dismissed" }), []);

  useEffect(() => saveDecisions(decisions), [decisions]);
  useEffect(() => saveProjects(projectState), [projectState]);

  /** Creates a project (or returns the one with that name). Returns an error text on bad input. */
  const createProject = useCallback((name: string, color: string) => {
    const r = addProject(projectsRef.current, name, color);
    if ("error" in r) return r;
    projectsRef.current = r.state;
    setProjectState(r.state);
    return r.project;
  }, []);

  const deleteProject = useCallback((id: string) => {
    projectsRef.current = removeProject(projectsRef.current, id);
    setProjectState(projectsRef.current);
  }, []);

  /** Puts mail or tasks (by id) in a project, or takes them out when projectId is undefined. */
  const assignProject = useCallback((keys: string[], projectId?: string) => {
    projectsRef.current = assign(projectsRef.current, keys, projectId);
    setProjectState(projectsRef.current);
  }, []);

  /**
   * The user's answer for one message. "action" and "commitment" show the task the scan made for
   * it, or make one, and return its id.
   */
  const triage = useCallback(
    (message: MessageDTO, decision: Decision, opts: { priority?: Priority } = {}) => {
      setDecisions((d) => ({ ...d, [message.id]: decision }));
      if (!makesTask(decision)) return undefined;
      const existing = allTasks(planRef.current).find((t) => t.sourceMessageId === message.id);
      if (existing) return existing.id;
      return createTask({
        title:
          message.sourceApp === "jira"
            ? (message.subject ?? message.senderName)
            : `${decision === "commitment" ? "Deliver" : message.sourceApp === "teams" ? "Reply in Teams" : "Reply to"}: ${message.subject ?? message.senderName}`,
        sourceMessageId: message.id,
        originType: "extracted",
        priority: opts.priority,
      });
    },
    [createTask],
  );

  /**
   * Files many messages at once, optionally into a project. Returns an undo that restores the
   * earlier answers, removes the tasks this made and takes the messages out of the project.
   */
  const bulkTriage = useCallback(
    (messages: MessageDTO[], decision: Decision, projectId?: string) => {
      const before = new Map(messages.map((m) => [m.id, decisionsRef.current[m.id]]));
      const beforeProject = new Map(
        messages.map((m) => [m.id, projectsRef.current.assignments[m.id]]),
      );
      const created: string[] = [];
      for (const m of messages) {
        const had = allTasks(planRef.current).some((t) => t.sourceMessageId === m.id);
        const id = triage(m, decision);
        if (id && !had) created.push(id);
      }
      if (projectId)
        assignProject(
          messages.map((m) => m.id),
          projectId,
        );
      return () => {
        setDecisions((d) => {
          const next = { ...d };
          for (const [id, v] of before) {
            if (v === undefined) delete next[id];
            else next[id] = v;
          }
          return next;
        });
        created.forEach(deleteItem);
        for (const [id, p] of beforeProject) assignProject([id], p);
      };
    },
    [triage, assignProject, deleteItem],
  );

  /** Puts a message back in the "needs your call" queue. */
  const untriage = useCallback((message: MessageDTO) => {
    setDecisions((d) => Object.fromEntries(Object.entries(d).filter(([id]) => id !== message.id)));
  }, []);

  // Every view reads this plan: tasks the scan made from mail are hidden until you say that
  // mail is waiting on you. The unfiltered plan stays in planRef for the logic above.
  const visibleModel = useMemo(
    () => ({ ...model, plan: applyDecisions(model.plan, decisions) }),
    [model, decisions],
  );

  return {
    model: visibleModel,
    decisions,
    projects: projectState,
    createProject,
    deleteProject,
    assignProject,
    bulkTriage,
    triage,
    untriage,
    canSync: api.canSync,
    openSource,
    reload: load,
    sync,
    clearMessage,
    deferMessage,
    toggleItem,
    updateItem,
    deleteItem,
    createTask,
    notify,
    dismissNotice,
  };
}

export type PlanController = ReturnType<typeof usePlan>;
