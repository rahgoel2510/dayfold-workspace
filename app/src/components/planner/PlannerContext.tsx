import { createContext, useContext, useRef, type ReactNode } from "react";
import type { PlanController } from "../../hooks/usePlan";

interface DragState {
  taskId: string | null;
  /** Minutes between the task start and where the pointer grabbed it. */
  grabOffsetMinutes: number;
}

export interface PlannerContextValue {
  ctl: PlanController;
  nowSec: number;
  selectedId: string | null;
  select: (id: string | null) => void;
  drag: React.MutableRefObject<DragState>;
}

const Ctx = createContext<PlannerContextValue | null>(null);

export function PlannerProvider({
  value,
  children,
}: {
  value: Omit<PlannerContextValue, "drag">;
  children: ReactNode;
}) {
  const drag = useRef<DragState>({ taskId: null, grabOffsetMinutes: 0 });
  return <Ctx.Provider value={{ ...value, drag }}>{children}</Ctx.Provider>;
}

export function usePlanner(): PlannerContextValue {
  const v = useContext(Ctx);
  if (!v) throw new Error("usePlanner must be used inside PlannerProvider");
  return v;
}

export const TASK_MIME = "application/x-dayfold-task";
