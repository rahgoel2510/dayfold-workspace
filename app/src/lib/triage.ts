import { allMessages } from "../state/planReducer";
import type { ActionItemDTO, MessageDTO, PlanStateDTO } from "../types";

/**
 * Triage is the user's call, not the app's. Every email and Teams chat is shown once and the
 * user files it as one of four things. The keyword rules only offer a hint; they never decide.
 *
 *   action      I have to do something now or soon (becomes a task)
 *   commitment  work I own and have promised or am progressing (becomes a task)
 *   waiting     I already acted and am waiting on someone, or must check back
 *   info        for awareness only
 */
export type Decision = "action" | "commitment" | "waiting" | "info";
export const DECISIONS: readonly Decision[] = ["action", "commitment", "waiting", "info"];
/** Decisions that put a task on the user's list. */
export const makesTask = (d: Decision | undefined) => d === "action" || d === "commitment";
export type Decisions = Record<string, Decision>;

const KEY = "dayfold.triage.v1";
const MAX_DECISIONS = 20_000;

/** The one case filed without asking: automated or bulk mail (newsletters, no-reply senders). */
export const BULK_REASON = "Automated or bulk mail";
export const isBulk = (m: Pick<MessageDTO, "urgencyReason">) => m.urgencyReason === BULK_REASON;

export function loadDecisions(): Decisions {
  try {
    const raw = JSON.parse(localStorage.getItem(KEY) ?? "{}") as unknown;
    if (!raw || typeof raw !== "object" || Array.isArray(raw)) return {};
    const out: Decisions = {};
    for (const [id, v] of Object.entries(raw)) {
      // "mine" is what earlier versions saved for "waiting on me".
      if (v === "mine") out[id] = "action";
      else if ((DECISIONS as readonly unknown[]).includes(v)) out[id] = v as Decision;
    }
    return out;
  } catch {
    return {};
  }
}

export function saveDecisions(d: Decisions): void {
  try {
    const entries = Object.entries(d);
    // Keep the newest decisions if the list ever grows this large.
    const kept = entries.length > MAX_DECISIONS ? entries.slice(-MAX_DECISIONS) : entries;
    localStorage.setItem(KEY, JSON.stringify(Object.fromEntries(kept)));
  } catch {
    /* storage unavailable: decisions last for this session only */
  }
}

/** What the user decided, or, for bulk mail only, "info" until they say otherwise. */
export const decisionOf = (m: MessageDTO, d: Decisions): Decision | undefined =>
  d[m.id] ?? (isBulk(m) ? "info" : undefined);

/** A task the scan made on its own (its id starts with "task:" and it points at a message). */
export const isAutoTask = (t: ActionItemDTO) =>
  t.id.startsWith("task:") && t.sourceMessageId !== undefined;

/**
 * Tasks the scan created from mail stay out of every task list until the user says that mail
 * is waiting on them. Tasks the user made themselves are always shown.
 */
export function applyDecisions(plan: PlanStateDTO, d: Decisions): PlanStateDTO {
  const shown = (t: ActionItemDTO) => !isAutoTask(t) || makesTask(d[t.sourceMessageId!]);
  return {
    ...plan,
    actionItems: plan.actionItems.filter(shown),
    thoughts: plan.thoughts.filter(shown),
  };
}

const newest = (a: MessageDTO, b: MessageDTO) => b.receivedAt - a.receivedAt;

/** Messages by what the user decided about them, newest first. `undecided` is the queue to ask about. */
export function sortMessages(plan: PlanStateDTO, d: Decisions) {
  const out: Record<Decision | "undecided", MessageDTO[]> = {
    undecided: [],
    action: [],
    commitment: [],
    waiting: [],
    info: [],
  };
  for (const m of allMessages(plan)) out[decisionOf(m, d) ?? "undecided"].push(m);
  for (const list of Object.values(out)) list.sort(newest);
  return out;
}
