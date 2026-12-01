import { useEffect, useRef, useState } from "react";
import { MAX_NAME, PROJECT_COLORS, type Project } from "../../lib/projects";

export function ProjectDot({ color, className = "" }: { color: string; className?: string }) {
  return (
    <span
      aria-hidden
      className={`inline-block size-2.5 shrink-0 rounded-full ${className}`}
      style={{ backgroundColor: color }}
    />
  );
}

export function ProjectChip({ project }: { project: Project }) {
  return (
    <span
      className="inline-flex items-center gap-1 rounded px-1.5 py-px text-[11px] font-medium"
      style={{ backgroundColor: `${project.color}22`, color: "#1E293B" }}
    >
      <ProjectDot color={project.color} className="size-2" />
      {project.name}
    </span>
  );
}

/**
 * Picks a project, or makes a new one with a colour without leaving the page.
 * `onPick(undefined)` means "no project".
 */
export default function ProjectPicker({
  projects,
  value,
  onPick,
  onCreate,
  label = "Project",
  openUp = false,
}: {
  projects: Project[];
  value?: string;
  onPick: (projectId?: string, project?: Project) => void;
  onCreate: (name: string, color: string) => Project | { error: string };
  label?: string;
  openUp?: boolean;
}) {
  const [open, setOpen] = useState(false);
  const [creating, setCreating] = useState(false);
  const [name, setName] = useState("");
  const [color, setColor] = useState<string>(PROJECT_COLORS[0].hex);
  const [error, setError] = useState<string>();
  const box = useRef<HTMLDivElement>(null);
  const current = projects.find((p) => p.id === value);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    const onDown = (e: MouseEvent) => {
      if (box.current && !box.current.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener("keydown", onKey);
    document.addEventListener("mousedown", onDown);
    return () => {
      document.removeEventListener("keydown", onKey);
      document.removeEventListener("mousedown", onDown);
    };
  }, [open]);

  const close = () => {
    setOpen(false);
    setCreating(false);
    setName("");
    setError(undefined);
  };

  const create = () => {
    const r = onCreate(name, color);
    if ("error" in r) return setError(r.error);
    onPick(r.id, r);
    close();
  };

  return (
    <div ref={box} className="relative inline-block">
      <button
        type="button"
        aria-haspopup="menu"
        aria-expanded={open}
        aria-label={current ? `${label}: ${current.name}` : label}
        onClick={() => setOpen((o) => !o)}
        className="flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
      >
        {current ? <ProjectDot color={current.color} /> : null}
        {current ? current.name : label}
        <span aria-hidden className="text-slate-400">
          ▾
        </span>
      </button>
      {open && (
        <div
          role="menu"
          aria-label={`${label} choices`}
          className={`absolute left-0 z-40 w-60 rounded-xl border border-slate-200 bg-white p-1.5 shadow-xl ${openUp ? "bottom-full mb-1.5" : "top-full mt-1.5"}`}
        >
          <button
            type="button"
            role="menuitem"
            onClick={() => {
              onPick(undefined);
              close();
            }}
            className="flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-left text-xs text-slate-600 hover:bg-slate-50"
          >
            No project
          </button>
          {projects.map((p) => (
            <button
              key={p.id}
              type="button"
              role="menuitem"
              onClick={() => {
                onPick(p.id, p);
                close();
              }}
              className={`flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-left text-xs hover:bg-slate-50 ${p.id === value ? "font-semibold" : ""}`}
            >
              <ProjectDot color={p.color} />
              <span className="truncate">{p.name}</span>
            </button>
          ))}
          <div className="mt-1 border-t border-slate-100 pt-1.5">
            {!creating ? (
              <button
                type="button"
                role="menuitem"
                onClick={() => setCreating(true)}
                className="w-full rounded-lg px-2.5 py-1.5 text-left text-xs font-medium text-[#1D4ED8] hover:bg-[#4F8CFF]/10"
              >
                + New project
              </button>
            ) : (
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  create();
                }}
                className="space-y-2 px-1.5 pb-1"
              >
                <input
                  autoFocus
                  value={name}
                  maxLength={MAX_NAME}
                  onChange={(e) => {
                    setName(e.target.value);
                    setError(undefined);
                  }}
                  placeholder="Project name"
                  aria-label="New project name"
                  className="w-full rounded-lg border border-slate-200 px-2 py-1.5 text-xs outline-none focus:border-[#4F8CFF]"
                />
                <div
                  role="radiogroup"
                  aria-label="Project colour"
                  className="flex flex-wrap gap-1.5"
                >
                  {PROJECT_COLORS.map((c) => (
                    <button
                      key={c.hex}
                      type="button"
                      role="radio"
                      aria-checked={color === c.hex}
                      aria-label={c.name}
                      title={c.name}
                      onClick={() => setColor(c.hex)}
                      className={`size-5 rounded-full ring-offset-1 ${color === c.hex ? "ring-2 ring-slate-700" : ""}`}
                      style={{ backgroundColor: c.hex }}
                    />
                  ))}
                </div>
                {error && (
                  <p role="alert" className="text-[11px] text-rose-600">
                    {error}
                  </p>
                )}
                <div className="flex justify-end gap-1.5">
                  <button
                    type="button"
                    onClick={() => setCreating(false)}
                    className="rounded-lg px-2 py-1 text-xs text-slate-600 hover:bg-slate-100"
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    className="rounded-lg bg-[#2F6FE6] px-2.5 py-1 text-xs font-semibold text-white hover:bg-[#1D4ED8]"
                  >
                    Create
                  </button>
                </div>
              </form>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
