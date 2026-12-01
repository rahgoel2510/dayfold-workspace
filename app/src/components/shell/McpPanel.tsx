import { AnimatePresence, motion } from "framer-motion";
import { useCallback, useEffect, useRef, useState } from "react";
import type { IntegrationsApi } from "../../api";
import { relativeTime } from "../../lib/plan";
import type { AppSettings, McpConnection, McpStatus } from "../../types";
import Icon from "../ui/Icon";

const STATE: Record<McpConnection["state"], { label: string; dot: string; text: string }> = {
  connected: { label: "Connected", dot: "bg-emerald-500", text: "text-emerald-700" },
  error: { label: "Problem", dot: "bg-rose-500", text: "text-rose-700" },
  disconnected: { label: "Disconnected", dot: "bg-slate-300", text: "text-slate-600" },
  unknown: { label: "Waiting for first sync", dot: "bg-amber-400", text: "text-amber-700" },
};

/**
 * "Powered by MCP": the systems Dayfold reads from, how healthy each connection is, when it last
 * synced and what it can do. Connect or disconnect a system here; details live in Settings.
 */
export default function McpPanel({
  integrations,
  nowSec,
  syncedAt,
  onSettings,
  onManage,
}: {
  integrations: IntegrationsApi;
  nowSec: number;
  /** Changes after every sync so the panel refreshes its health. */
  syncedAt?: number;
  onSettings: (s: AppSettings) => void;
  onManage: () => void;
}) {
  const [open, setOpen] = useState(false);
  const [status, setStatus] = useState<McpStatus>();
  const [busy, setBusy] = useState<string>();
  const [check, setCheck] = useState<string>();
  const box = useRef<HTMLDivElement>(null);

  const refresh = useCallback(
    () =>
      integrations
        .mcpStatus()
        .then(setStatus)
        .catch(() => setStatus({ supported: false, connections: [] })),
    [integrations],
  );

  useEffect(() => {
    void refresh();
  }, [refresh, syncedAt]);

  useEffect(() => {
    if (!open) return;
    void refresh();
    const timer = setInterval(() => void refresh(), 30_000);
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    const onDown = (e: MouseEvent) => {
      if (box.current && !box.current.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener("keydown", onKey);
    document.addEventListener("mousedown", onDown);
    return () => {
      clearInterval(timer);
      document.removeEventListener("keydown", onKey);
      document.removeEventListener("mousedown", onDown);
    };
  }, [open, refresh]);

  const conns = status?.connections ?? [];
  const live = conns.filter((c) => c.state === "connected").length;
  const problems = conns.filter((c) => c.state === "error").length;

  const toggle = async (c: McpConnection) => {
    setBusy(c.id);
    try {
      const next = await integrations.saveSettings({ mcp: { [c.id]: !c.enabled } });
      onSettings(next);
      await refresh();
    } finally {
      setBusy(undefined);
    }
  };

  const test = async () => {
    setBusy("test");
    setCheck(undefined);
    try {
      const r = await integrations.mcpTest();
      setCheck(
        r.ok ? `Working: ${r.tools.length} tools answered.` : (r.error ?? "The check failed."),
      );
    } catch (e) {
      setCheck(e instanceof Error ? e.message : "The check failed.");
    } finally {
      setBusy(undefined);
    }
  };

  const summary = !status
    ? "Checking connections"
    : !status.supported
      ? "Needs the local server"
      : problems
        ? `${problems} with a problem`
        : `${live} of ${conns.length} connected`;

  return (
    <div ref={box} className="relative">
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        aria-expanded={open}
        aria-haspopup="dialog"
        aria-label={`Powered by MCP: ${summary}`}
        className="flex items-center gap-2 rounded-full border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 transition-colors duration-200 hover:bg-slate-50"
      >
        <Icon name="plug" className="size-3.5 text-slate-500" />
        <span>Powered by MCP</span>
        <span className="flex items-center gap-1" aria-hidden>
          {conns.map((c) => (
            <span key={c.id} className={`size-2 rounded-full ${STATE[c.state].dot}`} />
          ))}
        </span>
      </button>

      <AnimatePresence>
        {open && (
          <motion.div
            role="dialog"
            aria-label="Powered by MCP connections"
            initial={{ opacity: 0, y: -6 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -6 }}
            transition={{ duration: 0.16 }}
            className="absolute right-0 top-full z-30 mt-2 w-[380px] rounded-2xl border border-slate-200 bg-white p-4 shadow-xl"
          >
            <div className="flex items-baseline justify-between">
              <h2 className="text-sm font-semibold">Connected systems</h2>
              <span className="text-xs text-slate-500">{summary}</span>
            </div>

            {status && !status.supported ? (
              <p className="mt-3 rounded-xl bg-slate-50 px-3 py-2.5 text-sm text-slate-600">
                Connections run through the local Dayfold server on this PC. Start it with{" "}
                <code className="rounded bg-slate-200 px-1">dayfold up</code> or{" "}
                <code className="rounded bg-slate-200 px-1">npm start</code>.
              </p>
            ) : (
              <ul className="mt-3 space-y-3">
                {conns.map((c) => {
                  const st = STATE[c.state];
                  return (
                    <li key={c.id} className="rounded-xl border border-slate-100 p-3">
                      <div className="flex items-center gap-2">
                        <span className={`size-2.5 rounded-full ${st.dot}`} aria-hidden />
                        <p className="flex-1 text-sm font-medium">{c.name}</p>
                        <span className={`text-xs font-semibold ${st.text}`}>{st.label}</span>
                      </div>
                      <p className="mt-1 text-xs text-slate-600">{c.detail}</p>
                      <p className="mt-0.5 text-xs text-slate-500">
                        {c.lastSyncAt
                          ? `Last sync ${relativeTime(c.lastSyncAt, nowSec)}`
                          : "No sync yet"}
                      </p>
                      <div className="mt-2 flex flex-wrap gap-1.5">
                        {c.capabilities.map((cap) => (
                          <span
                            key={cap}
                            className="rounded-md bg-[#4F8CFF]/10 px-2 py-0.5 text-[11px] text-[#1D4ED8]"
                          >
                            {cap}
                          </span>
                        ))}
                      </div>
                      <div className="mt-2.5 flex justify-end">
                        <button
                          type="button"
                          disabled={busy === c.id}
                          onClick={() => void toggle(c)}
                          aria-label={`${c.enabled ? "Disconnect" : "Connect"} ${c.name}`}
                          className={
                            c.enabled
                              ? "rounded-lg border border-slate-200 px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-50"
                              : "rounded-lg bg-[#2F6FE6] px-2.5 py-1 text-xs font-semibold text-white hover:bg-[#1D4ED8]"
                          }
                        >
                          {c.enabled ? "Disconnect" : "Connect"}
                        </button>
                      </div>
                    </li>
                  );
                })}
              </ul>
            )}

            <div className="mt-3 flex items-center justify-between border-t border-slate-100 pt-3">
              <button
                type="button"
                disabled={busy === "test" || !status?.supported}
                onClick={() => void test()}
                className="rounded-lg px-2 py-1 text-xs font-medium text-[#1D4ED8] hover:bg-[#4F8CFF]/10 disabled:opacity-50"
              >
                {busy === "test" ? "Checking…" : "Run a live check"}
              </button>
              <button
                type="button"
                onClick={() => {
                  setOpen(false);
                  onManage();
                }}
                className="rounded-lg px-2 py-1 text-xs font-medium text-slate-600 hover:bg-slate-100"
              >
                Manage in Settings
              </button>
            </div>
            {check && (
              <p role="status" className="mt-2 text-xs text-slate-600">
                {check}
              </p>
            )}
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}
