import type { ActionItemDTO } from "../types";

/** Projects are the user's own colour-coded groups for mail and tasks. They live in this browser. */
export interface Project {
  id: string;
  name: string;
  /** One of PROJECT_COLORS (hex). */
  color: string;
}

/** Maps a task id or a message id to a project id. A task also follows its source mail. */
export type Assignments = Record<string, string>;

export interface ProjectState {
  projects: Project[];
  assignments: Assignments;
}

export const PROJECT_COLORS = [
  { name: "Blue", hex: "#4F8CFF" },
  { name: "Teal", hex: "#14B8A6" },
  { name: "Green", hex: "#22C55E" },
  { name: "Amber", hex: "#F59E0B" },
  { name: "Orange", hex: "#F97316" },
  { name: "Red", hex: "#EF4444" },
  { name: "Pink", hex: "#EC4899" },
  { name: "Purple", hex: "#8B5CF6" },
] as const;

const KEY = "dayfold.projects.v1";
export const MAX_PROJECTS = 100;
export const MAX_NAME = 40;
const HEX = /^#[0-9A-Fa-f]{6}$/;

export const emptyProjects = (): ProjectState => ({ projects: [], assignments: {} });

export function loadProjects(): ProjectState {
  try {
    const raw = JSON.parse(localStorage.getItem(KEY) ?? "null") as Partial<ProjectState> | null;
    if (!raw || typeof raw !== "object") return emptyProjects();
    const seen = new Set<string>();
    const projects: Project[] = [];
    for (const p of Array.isArray(raw.projects) ? raw.projects : []) {
      if (!p || typeof p.id !== "string" || typeof p.name !== "string" || seen.has(p.id)) continue;
      const name = p.name.trim().slice(0, MAX_NAME);
      if (!name) continue;
      seen.add(p.id);
      projects.push({ id: p.id, name, color: HEX.test(p.color) ? p.color : PROJECT_COLORS[0].hex });
    }
    const assignments: Assignments = {};
    const a = raw.assignments;
    if (a && typeof a === "object" && !Array.isArray(a))
      for (const [key, id] of Object.entries(a))
        if (typeof id === "string" && seen.has(id)) assignments[key] = id;
    return { projects: projects.slice(0, MAX_PROJECTS), assignments };
  } catch {
    return emptyProjects();
  }
}

export function saveProjects(s: ProjectState): void {
  try {
    localStorage.setItem(KEY, JSON.stringify(s));
  } catch {
    /* storage unavailable: projects last for this session only */
  }
}

/** Adds a project, or returns the existing one with the same name (ignoring case). */
export function addProject(
  s: ProjectState,
  name: string,
  color: string,
  makeId: () => string = () => crypto.randomUUID(),
): { state: ProjectState; project: Project } | { error: string } {
  const clean = name.trim().replace(/\s+/g, " ").slice(0, MAX_NAME);
  if (!clean) return { error: "Give the project a name." };
  const existing = s.projects.find((p) => p.name.toLowerCase() === clean.toLowerCase());
  if (existing) return { state: s, project: existing };
  if (s.projects.length >= MAX_PROJECTS)
    return { error: `You can have up to ${MAX_PROJECTS} projects.` };
  const project: Project = {
    id: makeId(),
    name: clean,
    color: HEX.test(color) ? color : PROJECT_COLORS[0].hex,
  };
  return { state: { ...s, projects: [...s.projects, project] }, project };
}

export function removeProject(s: ProjectState, id: string): ProjectState {
  return {
    projects: s.projects.filter((p) => p.id !== id),
    assignments: Object.fromEntries(Object.entries(s.assignments).filter(([, p]) => p !== id)),
  };
}

/** Sets or clears (projectId undefined) the project of several tasks or messages at once. */
export function assign(s: ProjectState, keys: string[], projectId?: string): ProjectState {
  if (projectId !== undefined && !s.projects.some((p) => p.id === projectId)) return s;
  const assignments = { ...s.assignments };
  for (const k of keys) {
    if (projectId === undefined) delete assignments[k];
    else assignments[k] = projectId;
  }
  return { ...s, assignments };
}

export function projectById(s: ProjectState, id?: string): Project | undefined {
  return id === undefined ? undefined : s.projects.find((p) => p.id === id);
}

/** A task's own project wins; otherwise it follows the mail it came from. */
export function projectOfTask(s: ProjectState, t: ActionItemDTO): Project | undefined {
  return projectById(
    s,
    s.assignments[t.id] ?? (t.sourceMessageId ? s.assignments[t.sourceMessageId] : undefined),
  );
}

export const projectOfKey = (s: ProjectState, key: string) => projectById(s, s.assignments[key]);
