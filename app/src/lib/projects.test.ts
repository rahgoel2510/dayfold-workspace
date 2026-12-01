import { beforeEach, describe, expect, it } from "vitest";
import type { ActionItemDTO } from "../types";
import {
  addProject,
  assign,
  emptyProjects,
  loadProjects,
  MAX_NAME,
  PROJECT_COLORS,
  projectOfTask,
  removeProject,
  saveProjects,
} from "./projects";

const task = (id: string, over: Partial<ActionItemDTO> = {}): ActionItemDTO => ({
  id,
  originType: "thought",
  title: id,
  priority: "medium",
  isCompleted: false,
  ...over,
});

let n = 0;
const make = () => `p${++n}`;
const add = (s: ReturnType<typeof emptyProjects>, name: string, color = "#EF4444") => {
  const r = addProject(s, name, color, make);
  if ("error" in r) throw new Error(r.error);
  return r;
};

beforeEach(() => {
  localStorage.clear();
  n = 0;
});

describe("creating projects", () => {
  it("adds one with a name and colour", () => {
    const { state, project } = add(emptyProjects(), "  Q3   launch ", "#22C55E");
    expect(project).toEqual({ id: "p1", name: "Q3 launch", color: "#22C55E" });
    expect(state.projects).toHaveLength(1);
  });

  it("returns the existing project for the same name in any case", () => {
    const a = add(emptyProjects(), "Budget");
    const b = add(a.state, "budget", "#4F8CFF");
    expect(b.project.id).toBe(a.project.id);
    expect(b.state.projects).toHaveLength(1);
  });

  it("refuses an empty name and falls back to a safe colour", () => {
    expect(addProject(emptyProjects(), "   ", "#EF4444")).toHaveProperty("error");
    expect(add(emptyProjects(), "X", "red; background:url(x)").project.color).toBe(
      PROJECT_COLORS[0].hex,
    );
  });

  it("cuts very long names", () => {
    expect(add(emptyProjects(), "a".repeat(200)).project.name).toHaveLength(MAX_NAME);
  });
});

describe("assigning", () => {
  it("assigns several keys at once and clears them", () => {
    const { state, project } = add(emptyProjects(), "Budget");
    const some = assign(state, ["m1", "t1"], project.id);
    expect(some.assignments).toEqual({ m1: project.id, t1: project.id });
    expect(assign(some, ["m1"], undefined).assignments).toEqual({ t1: project.id });
  });

  it("ignores a project that does not exist", () => {
    expect(assign(emptyProjects(), ["m1"], "ghost").assignments).toEqual({});
  });

  it("a task uses its own project, else the one of its source mail", () => {
    const a = add(emptyProjects(), "Budget");
    const b = add(a.state, "Hiring", "#8B5CF6");
    let s = assign(b.state, ["m1"], a.project.id);
    expect(projectOfTask(s, task("t1", { sourceMessageId: "m1" }))?.name).toBe("Budget");
    s = assign(s, ["t1"], b.project.id);
    expect(projectOfTask(s, task("t1", { sourceMessageId: "m1" }))?.name).toBe("Hiring");
    expect(projectOfTask(s, task("t2"))).toBeUndefined();
  });

  it("deleting a project unassigns everything in it", () => {
    const { state, project } = add(emptyProjects(), "Budget");
    const s = removeProject(assign(state, ["m1", "t1"], project.id), project.id);
    expect(s.projects).toEqual([]);
    expect(s.assignments).toEqual({});
  });
});

describe("saved projects", () => {
  it("round-trip", () => {
    const { state, project } = add(emptyProjects(), "Budget");
    const s = assign(state, ["m1"], project.id);
    saveProjects(s);
    expect(loadProjects()).toEqual(s);
  });

  it("survive corrupt or hostile storage", () => {
    for (const bad of ["{oops", "null", "[]", '"x"', '{"projects":5,"assignments":[]}']) {
      localStorage.setItem("dayfold.projects.v1", bad);
      expect(loadProjects()).toEqual(emptyProjects());
    }
    localStorage.setItem(
      "dayfold.projects.v1",
      JSON.stringify({
        projects: [
          { id: "a", name: "Ok", color: "javascript:1" },
          { id: "a", name: "Duplicate id", color: "#EF4444" },
          { id: 5, name: "Bad id" },
          { id: "b", name: "   " },
        ],
        assignments: { m1: "a", m2: "gone", m3: 7 },
      }),
    );
    const s = loadProjects();
    expect(s.projects).toEqual([{ id: "a", name: "Ok", color: PROJECT_COLORS[0].hex }]);
    expect(s.assignments).toEqual({ m1: "a" });
  });

  it("do not crash when storage is blocked", () => {
    const set = Storage.prototype.setItem;
    Storage.prototype.setItem = () => {
      throw new Error("blocked");
    };
    expect(() => saveProjects(emptyProjects())).not.toThrow();
    Storage.prototype.setItem = set;
  });
});
