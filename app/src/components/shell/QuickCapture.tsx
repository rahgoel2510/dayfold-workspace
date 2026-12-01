import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import { useEffect, useRef, useState, type FormEvent } from "react";
import { api, isDesktop } from "../../api";
import { parseQuickAdd } from "../../lib/schedule";

const finish = (saved: boolean) =>
  isDesktop() ? invoke("finish_capture", { saved }) : Promise.resolve();

const dueLabel = (ts: number) =>
  new Date(ts * 1000).toLocaleString([], {
    weekday: "short",
    hour: "numeric",
    minute: "2-digit",
  });

/**
 * Floating capture box shown by Ctrl/Cmd+Shift+Space. Enter saves the text as a
 * thought (dates like "Friday 2pm" become the due date); Esc or clicking away closes it.
 */
export default function QuickCapture() {
  const [text, setText] = useState("");
  const [error, setError] = useState("");
  const input = useRef<HTMLInputElement>(null);
  const saving = useRef(false);

  // The window is reused: clear and refocus every time the hotkey opens it.
  useEffect(() => {
    input.current?.focus();
    if (!isDesktop()) return;
    const un = listen("capture-open", () => {
      setText("");
      setError("");
      input.current?.focus();
    });
    return () => void un.then((f) => f());
  }, []);

  const parsed = parseQuickAdd(text, new Date());

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (!parsed.title || saving.current) return;
    saving.current = true;
    try {
      await api.createActionItem({
        title: parsed.title,
        originType: "thought",
        priority: parsed.priority,
        durationMinutes: parsed.durationMinutes,
        dueDate: parsed.dueDate,
      });
      setText("");
      setError("");
      await finish(true);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      saving.current = false;
    }
  };

  return (
    <form
      onSubmit={submit}
      onKeyDown={(e) => e.key === "Escape" && void finish(false)}
      className="flex h-screen flex-col justify-center gap-1.5 bg-white px-5 dark:bg-slate-900"
    >
      <input
        ref={input}
        autoFocus
        value={text}
        onChange={(e) => setText(e.target.value)}
        aria-label="Quick thought"
        placeholder="Capture a thought… (Friday 2pm, !high, 30m)"
        className="w-full bg-transparent text-lg outline-none placeholder:text-slate-400"
      />
      <p className="h-4 truncate text-xs text-slate-500" role={error ? "alert" : undefined}>
        {error ||
          (parsed.dueDate
            ? `Due ${dueLabel(parsed.dueDate)} · Enter to save`
            : "Enter to save · Esc to cancel")}
      </p>
    </form>
  );
}
