import type { ActionItemDTO, MessageDTO, PlanStateDTO } from "../types";

export interface PlanModel {
  status: "loading" | "ready" | "error";
  plan: PlanStateDTO;
  syncing: boolean;
  /** Fatal load error. */
  error?: string;
  /** Non-fatal message shown in a dismissible banner (e.g. a rolled-back update). */
  notice?: string;
}

export type PlanAction =
  | { type: "loaded"; plan: PlanStateDTO }
  | { type: "load_failed"; error: string }
  | { type: "syncing"; value: boolean }
  | { type: "message_removed"; id: string }
  | { type: "message_restored"; message: MessageDTO }
  | { type: "item_put"; item: ActionItemDTO }
  /** Merges fields into the current item, so back-to-back edits do not clobber each other. */
  | { type: "item_patched"; id: string; patch: Partial<ActionItemDTO> }
  | { type: "item_removed"; id: string }
  | { type: "notice"; text: string }
  | { type: "notice_dismissed" };

export const emptyPlan: PlanStateDTO = { urgentMessages: [], actionItems: [], thoughts: [] };
export const initialModel: PlanModel = { status: "loading", plan: emptyPlan, syncing: false };

const newestFirst = (a: MessageDTO, b: MessageDTO) => b.receivedAt - a.receivedAt;

/** Inserts or replaces the item in the list that matches its origin. */
function put(plan: PlanStateDTO, item: ActionItemDTO): PlanStateDTO {
  const key = item.originType === "thought" ? "thoughts" : "actionItems";
  const list = plan[key];
  const exists = list.some((i) => i.id === item.id);
  return {
    ...plan,
    [key]: exists ? list.map((i) => (i.id === item.id ? item : i)) : [item, ...list],
  };
}

export function planReducer(model: PlanModel, action: PlanAction): PlanModel {
  const { plan } = model;
  switch (action.type) {
    case "loaded":
      return { ...model, status: "ready", plan: action.plan, error: undefined };
    case "load_failed":
      return { ...model, status: "error", error: action.error };
    case "syncing":
      return { ...model, syncing: action.value };
    case "message_removed":
      return {
        ...model,
        plan: { ...plan, urgentMessages: plan.urgentMessages.filter((m) => m.id !== action.id) },
      };
    case "message_restored": {
      if (plan.urgentMessages.some((m) => m.id === action.message.id)) return model;
      const urgentMessages = [...plan.urgentMessages, action.message].sort(newestFirst);
      return { ...model, plan: { ...plan, urgentMessages } };
    }
    case "item_put":
      return { ...model, plan: put(plan, action.item) };
    case "item_patched": {
      const current = [...plan.actionItems, ...plan.thoughts].find((i) => i.id === action.id);
      return current ? { ...model, plan: put(plan, { ...current, ...action.patch }) } : model;
    }
    case "item_removed":
      return {
        ...model,
        plan: {
          ...plan,
          actionItems: plan.actionItems.filter((i) => i.id !== action.id),
          thoughts: plan.thoughts.filter((i) => i.id !== action.id),
        },
      };
    case "notice":
      return { ...model, notice: action.text };
    case "notice_dismissed":
      return { ...model, notice: undefined };
  }
}

export const allTasks = (plan: PlanStateDTO): ActionItemDTO[] => [
  ...plan.actionItems,
  ...plan.thoughts,
];

/** Every synced message (Outlook, Teams and Jira), de-duplicated by id. */
export function allMessages(plan: PlanStateDTO): MessageDTO[] {
  const seen = new Map<string, MessageDTO>();
  for (const m of [
    ...plan.urgentMessages,
    ...(plan.actionMessages ?? []),
    ...(plan.fyiMessages ?? []),
    ...(plan.teamsPending ?? []),
    ...(plan.jiraPending ?? []),
  ]) {
    if (!seen.has(m.id)) seen.set(m.id, m);
  }
  return [...seen.values()];
}
