import { describe, expect, it } from "vitest";
import type { ActionItemDTO, Priority } from "../types";
import { reorder } from "./order";
import { byPriority } from "./schedule";

const t = (id: string, priority: Priority, sortOrder?: number): ActionItemDTO => ({
  id,
  originType: "thought",
  title: id,
  priority,
  isCompleted: false,
  sortOrder,
});

/** Applies patches and returns ids in display order. */
function apply(list: ActionItemDTO[], patches: ReturnType<typeof reorder>) {
  const byId = new Map(patches.map((p) => [p.id, p.patch]));
  return list
    .map((x) => ({ ...x, ...byId.get(x.id) }))
    .sort(byPriority)
    .map((x) => `${x.id}:${x.priority[0]}`);
}

describe("reorder", () => {
  it("swaps two tasks of the same priority", () => {
    const list = [t("a", "high"), t("b", "high"), t("c", "high")];
    expect(apply(list, reorder(list, "c", "b"))).toEqual(["a:h", "c:h", "b:h"]);
    expect(apply(list, reorder(list, "a", "b"))).toEqual(["b:h", "a:h", "c:h"]);
  });

  it("takes the priority of the task it jumps over", () => {
    const list = [t("h", "high"), t("m1", "medium"), t("m2", "medium")];
    const up = reorder(list, "m1", "h");
    expect(up.find((p) => p.id === "m1")?.patch.priority).toBe("high");
    expect(apply(list, up)).toEqual(["m1:h", "h:h", "m2:m"]);

    const down = reorder(list, "h", "m1");
    expect(apply(list, down)).toEqual(["m1:m", "h:m", "m2:m"]);
  });

  it("respects an existing hand order and only reports changes", () => {
    const list = [t("a", "low", 1), t("b", "low", 2), t("c", "low", 3)];
    const patches = reorder(list, "c", "b");
    expect(patches.map((p) => p.id).sort()).toEqual(["b", "c"]);
    expect(apply(list, patches)).toEqual(["a:l", "c:l", "b:l"]);
  });

  it("ignores unknown ids and no-op moves", () => {
    const list = [t("a", "low"), t("b", "low")];
    expect(reorder(list, "a", "a")).toEqual([]);
    expect(reorder(list, "x", "a")).toEqual([]);
  });
});
