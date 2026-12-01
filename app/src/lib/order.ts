import type { ActionItemDTO, Priority } from "../types";

export interface OrderPatch {
  id: string;
  patch: { priority?: Priority; sortOrder: number };
}

/**
 * Moves `id` to the slot of `neighborId` in `list` (tasks already in display order:
 * priority, then hand order). Passing the item above moves it up one; the item below,
 * down one. Jumping over a task of another priority gives the moved task that priority,
 * since the list is grouped by priority and the move would otherwise do nothing.
 * Every task of the destination priority group is renumbered 1..n, so the result is
 * stable even when some tasks had no hand order yet. Returns only the changed tasks.
 */
export function reorder(list: ActionItemDTO[], id: string, neighborId: string): OrderPatch[] {
  const from = list.findIndex((t) => t.id === id);
  const to = list.findIndex((t) => t.id === neighborId);
  if (from < 0 || to < 0 || from === to) return [];

  const moved = list[from]!;
  const neighbor = list[to]!;
  const next = list.filter((t) => t.id !== id);
  next.splice(to, 0, { ...moved, priority: neighbor.priority });

  const patches: OrderPatch[] = [];
  next
    .filter((t) => t.priority === neighbor.priority)
    .forEach((t, i) => {
      const sortOrder = i + 1;
      const priorityChanged = t.id === id && moved.priority !== neighbor.priority;
      if (t.sortOrder !== sortOrder || priorityChanged) {
        patches.push({
          id: t.id,
          patch: priorityChanged ? { priority: neighbor.priority, sortOrder } : { sortOrder },
        });
      }
    });
  return patches;
}
