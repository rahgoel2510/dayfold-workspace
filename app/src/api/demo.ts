import type { PlanApi } from ".";
import { devAvailable, devCall } from "./dev";
import type { ActionItemDTO, PlanStateDTO } from "../types";

function sample(): PlanStateDTO {
  const now = Math.floor(Date.now() / 1000);
  const at = (h: number, m = 0) => {
    const d = new Date();
    d.setHours(h, m, 0, 0);
    return Math.floor(d.getTime() / 1000);
  };
  return {
    urgentMessages: [
      {
        id: "m1",
        sourceApp: "outlook",
        channelOrFolder: "Inbox",
        senderName: "Priya Nair",
        subject: "Contract sign-off needed today",
        snippet: "Please confirm the final terms before 5pm so legal can file.",
        receivedAt: now - 1800,
        urgencyReason: "Deadline today",
        isRead: false,
      },
      {
        id: "m2",
        sourceApp: "teams",
        channelOrFolder: "Platform Chat",
        senderName: "Sam Ortiz",
        snippet: "@you prod deploy is blocked on your approval.",
        receivedAt: now - 600,
        urgencyReason: "Mention + blocking",
        isRead: false,
      },
    ],
    actionItems: [
      {
        id: "a1",
        originType: "extracted",
        title: "Reply to legal with final terms",
        priority: "urgent",
        isCompleted: false,
        sourceMessageId: "m1",
        dueDate: at(17),
        scheduledStart: at(10),
        durationMinutes: 45,
      },
      {
        id: "a2",
        originType: "extracted",
        title: "Approve prod deploy",
        priority: "high",
        isCompleted: false,
        sourceMessageId: "m2",
        durationMinutes: 15,
      },
      {
        id: "a3",
        originType: "extracted",
        title: "Review Q3 budget draft",
        priority: "medium",
        isCompleted: false,
        durationMinutes: 60,
      },
    ],
    thoughts: [
      {
        id: "t1",
        originType: "thought",
        title: "Book team offsite venue",
        priority: "low",
        isCompleted: false,
        scheduledStart: at(14, 30),
        durationMinutes: 30,
      },
    ],
    fyiMessages: [],
  };
}

/**
 * First-run plan.
 * - Served by the local Dayfold server: empty. Your real mail arrives with the first sync,
 *   and demo tasks would otherwise stay mixed into it for good.
 * - Vite dev server: `app/.local/plan.json` (written by `npm run plan:scan`) when present.
 * - Anywhere else (a static copy of the app): sample data, so the app is not blank.
 */
async function loadPlan(): Promise<PlanStateDTO> {
  if (!import.meta.env.DEV && devAvailable()) {
    return { urgentMessages: [], actionItems: [], thoughts: [], fyiMessages: [] };
  }
  if (!import.meta.env.DEV) return sample();
  try {
    const res = await fetch("/local-plan.json", { cache: "no-store" });
    if (res.ok && (res.headers.get("content-type") ?? "").includes("json")) {
      const plan = (await res.json()) as PlanStateDTO;
      if (Array.isArray(plan.urgentMessages) && Array.isArray(plan.actionItems)) return plan;
    }
  } catch {
    /* no local plan available */
  }
  return sample();
}

/** Same prefix the Outlook helper puts on chats it reads from the Teams app. */
const TEAMS_APP_PREFIX = "teams-desktop:";
/** A Jira issue page, such as https://company.atlassian.net/browse/PROJ-12 (also under a context path). */
const JIRA_LINK = /^https:\/\/[^/\s]+(?:\/[^/\s]+)*\/browse\/[A-Z][A-Z0-9_]*-\d+$/;
const TEAMS_LINK = /^https:\/\/teams\.(microsoft\.com|cloud\.microsoft)\//;

/** Only Teams chats and Jira issue pages may be opened from a message. */
export const isOpenableLink = (url: string) => TEAMS_LINK.test(url) || JIRA_LINK.test(url);

/**
 * Applies a fresh scan without losing work: edits to known tasks are kept,
 * cleared mail stays cleared, and a Teams task whose chat no longer waits on
 * you (you replied) is completed automatically.
 */
export function mergeScan(
  prev: PlanStateDTO,
  next: PlanStateDTO,
  cleared: Set<string>,
): PlanStateDTO {
  const prevById = new Map(prev.actionItems.map((t) => [t.id, t]));
  const nextIds = new Set(next.actionItems.map((t) => t.id));
  const actionItems = next.actionItems.map(
    (t) => prevById.get(t.id) ?? { durationMinutes: 30, ...t },
  );
  for (const t of prev.actionItems) {
    if (nextIds.has(t.id)) continue;
    if (t.id.startsWith("task:teams:") && !t.isCompleted)
      actionItems.push({ ...t, isCompleted: true });
    else actionItems.push(t);
  }
  return {
    ...next,
    actionItems,
    thoughts: prev.thoughts,
    urgentMessages: next.urgentMessages.filter((m) => !cleared.has(m.id)),
  };
}

const STORE_KEY = "dayfold.plan.v1";

interface Stored {
  plan: PlanStateDTO;
  cleared: string[];
  /** message id -> unix seconds it comes back */
  snoozed: Record<string, number>;
}

function readStored(): Stored | null {
  try {
    const raw = localStorage.getItem(STORE_KEY);
    if (!raw) return null;
    const v = JSON.parse(raw) as Stored;
    return Array.isArray(v.plan?.actionItems) && Array.isArray(v.plan?.urgentMessages) ? v : null;
  } catch {
    return null;
  }
}

/**
 * Backend for the browser app. The plan, cleared mail and snoozes persist in
 * localStorage; Outlook sync works only through the dev server helper.
 */
export function createDemoApi(): PlanApi {
  const stored = readStored();
  let loading: Promise<PlanStateDTO> | undefined = stored
    ? Promise.resolve(stored.plan)
    : undefined;
  const cleared = new Set<string>(stored?.cleared ?? []);
  const snoozed: Record<string, number> = { ...stored?.snoozed };
  const state = () => (loading ??= loadPlan());
  const save = async () => {
    try {
      const body: Stored = { plan: await state(), cleared: [...cleared], snoozed };
      localStorage.setItem(STORE_KEY, JSON.stringify(body));
    } catch {
      /* storage full or unavailable: keep working in memory */
    }
  };
  const all = (s: PlanStateDTO) => [...s.actionItems, ...s.thoughts];
  const find = (s: PlanStateDTO, id: string) => {
    const item = all(s).find((i) => i.id === id);
    if (!item) throw new Error("Task not found");
    return item;
  };

  return {
    canSync: devAvailable(),
    getPlanState: async () => {
      const s = structuredClone(await state());
      const now = Math.floor(Date.now() / 1000);
      s.urgentMessages = s.urgentMessages.filter((m) => (snoozed[m.id] ?? 0) <= now);
      return s;
    },
    syncOutlook: async (days) => {
      const fresh = await devCall<PlanStateDTO>("/sync", { days });
      const merged = mergeScan(await state(), fresh, cleared);
      loading = Promise.resolve(merged);
      await save();
      return structuredClone(merged);
    },
    openInOutlook: async (entryId) => {
      await devCall("/open-email", { entryId });
    },
    openLink: async (url) => {
      // Chats read from the Teams desktop app open through that app, by the chat's title.
      if (url.startsWith(TEAMS_APP_PREFIX)) {
        await devCall("/teams/open", { title: url.slice(TEAMS_APP_PREFIX.length) });
        return;
      }
      if (!isOpenableLink(url))
        throw new Error("Only Microsoft Teams and Jira links can be opened.");
      window.open(url, "_blank", "noopener,noreferrer");
    },
    clearMessage: async (id) => {
      const s = await state();
      cleared.add(id);
      s.urgentMessages = s.urgentMessages.filter((m) => m.id !== id);
      await save();
    },
    deferMessage: async (id, until) => {
      await state();
      snoozed[id] = until;
      await save();
    },
    createActionItem: async (p) => {
      const s = await state();
      const item: ActionItemDTO = {
        id: p.id ?? crypto.randomUUID(),
        originType: p.originType,
        title: p.title,
        notes: p.notes,
        dueDate: p.dueDate,
        priority: p.priority ?? "medium",
        isCompleted: false,
        sourceMessageId: p.sourceMessageId,
        scheduledStart: p.scheduledStart,
        durationMinutes: p.durationMinutes ?? 30,
      };
      (p.originType === "thought" ? s.thoughts : s.actionItems).unshift(item);
      await save();
      return structuredClone(item);
    },
    updateActionItem: async (id, p) => {
      const item = find(await state(), id);
      Object.assign(item, p);
      await save();
      return structuredClone(item);
    },
    deleteActionItem: async (id) => {
      const s = await state();
      s.actionItems = s.actionItems.filter((i) => i.id !== id);
      s.thoughts = s.thoughts.filter((i) => i.id !== id);
      await save();
    },
    toggleActionItem: async (id, completed) => {
      const item = find(await state(), id);
      item.isCompleted = completed;
      await save();
      return structuredClone(item);
    },
  };
}
