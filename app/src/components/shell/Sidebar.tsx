import { AnimatePresence, motion } from "framer-motion";
import { useEffect, useRef, useState } from "react";
import logoMark from "../../assets/brand/logo-mark-128.webp";
import { relativeTime } from "../../lib/plan";
import { bouncy, fadeUp, spring, stagger } from "../../lib/motion";
import CountUp from "../fx/CountUp";
import Icon, { type IconName } from "../ui/Icon";

export type View =
  "mywork" | "inbox" | "projects" | "reports" | "tasks" | "calendar" | "notes" | "settings";

interface NavItem {
  key: View;
  label: string;
  icon: IconName;
  shortcut: string;
}

export const NAV_GROUPS: { title: string; items: NavItem[] }[] = [
  {
    title: "Workspace",
    items: [
      { key: "mywork", label: "My Work", icon: "sun", shortcut: "M" },
      { key: "inbox", label: "Inbox", icon: "inbox", shortcut: "I" },
      { key: "projects", label: "Projects", icon: "list", shortcut: "P" },
      { key: "reports", label: "Reports", icon: "bolt", shortcut: "R" },
    ],
  },
  {
    title: "Tools",
    items: [
      { key: "tasks", label: "Tasks", icon: "check", shortcut: "T" },
      { key: "calendar", label: "Calendar", icon: "calendar", shortcut: "C" },
      { key: "notes", label: "Notes", icon: "lock", shortcut: "V" },
    ],
  },
];

export const ALL_NAV = NAV_GROUPS.flatMap((g) => g.items);

interface Props {
  view: View;
  onView: (v: View) => void;
  counts: Partial<Record<View, number>>;
  syncing: boolean;
  canSync: boolean;
  lastSync?: number;
  nowSec: number;
  onSync: () => void;
  onSearch: () => void;
  onNewTask: () => void;
  profileName: string;
  profileEmail?: string;
  onLockVault?: () => void;
}

const initialsOf = (name: string) =>
  name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((w) => w[0]!.toUpperCase())
    .join("") || "Me";

/** Frosted-glass navigation rail. */
export default function Sidebar(p: Props) {
  const [menu, setMenu] = useState(false);
  const menuRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!menu) return;
    const close = (e: MouseEvent) => {
      if (!menuRef.current?.contains(e.target as Node)) setMenu(false);
    };
    window.addEventListener("mousedown", close);
    return () => window.removeEventListener("mousedown", close);
  }, [menu]);

  return (
    <motion.nav
      aria-label="Main"
      initial={{ opacity: 0, x: -24 }}
      animate={{ opacity: 1, x: 0, transition: { ...spring, delay: 0.05 } }}
      className="glass relative m-3 mr-0 flex w-[280px] shrink-0 flex-col rounded-[28px] text-slate-700"
    >
      {/* Workspace switcher */}
      <div ref={menuRef} className="relative px-4 pt-4">
        <motion.button
          onClick={() => setMenu((m) => !m)}
          aria-haspopup="menu"
          aria-expanded={menu}
          whileHover="hover"
          whileTap={{ scale: 0.98 }}
          className="flex w-full items-center gap-3 rounded-2xl px-2.5 py-2 text-left transition-colors duration-200 hover:bg-white/40"
        >
          <motion.span
            variants={{ hover: { rotate: -6, scale: 1.06 } }}
            transition={bouncy}
            className="relative block size-11 shrink-0"
          >
            <img
              src={logoMark}
              alt=""
              className="size-11 rounded-[14px] shadow-[0_10px_22px_-10px_rgba(18,38,75,0.85)]"
              draggable={false}
            />
            <motion.span
              aria-hidden="true"
              variants={{ hover: { opacity: 1, scale: 1, rotate: 90 } }}
              initial={{ opacity: 0, scale: 0.3, rotate: 0 }}
              transition={bouncy}
              className="absolute -right-1 -top-1 text-[11px] text-[#E9C46A]"
            >
              ✦
            </motion.span>
          </motion.span>
          <span className="min-w-0 flex-1">
            <span className="block truncate text-[15px] font-semibold tracking-tight text-slate-900">
              Dayfold
            </span>
            <span className="block truncate text-xs text-slate-600">Personal workspace</span>
          </span>
          <motion.span animate={{ rotate: menu ? 90 : 0 }} transition={spring}>
            <Icon name="chevronRight" className="size-4 text-slate-400" />
          </motion.span>
        </motion.button>

        <AnimatePresence>
          {menu && (
            <motion.div
              role="menu"
              initial={{ opacity: 0, y: -6, scale: 0.97 }}
              animate={{ opacity: 1, y: 0, scale: 1, transition: spring }}
              exit={{ opacity: 0, y: -4, scale: 0.98, transition: { duration: 0.12 } }}
              style={{ transformOrigin: "top" }}
              className="absolute inset-x-4 top-full z-40 mt-2 rounded-2xl border border-white/60 bg-white/90 p-2 shadow-xl backdrop-blur-xl"
            >
              <p className="px-2.5 pb-1 pt-1.5 text-[11px] font-semibold uppercase tracking-wider text-slate-600">
                Workspaces
              </p>
              <button
                role="menuitemradio"
                aria-checked="true"
                className="flex w-full items-center gap-2.5 rounded-xl px-2.5 py-2 text-sm hover:bg-slate-100"
              >
                <img src={logoMark} alt="" className="size-6 rounded-lg" />
                <span className="flex-1 text-left">Personal workspace</span>
                <Icon name="check" className="size-4 text-[#1D4ED8]" />
              </button>
              <div className="my-1.5 border-t border-slate-100" />
              <button
                role="menuitem"
                disabled={!p.canSync || p.syncing}
                onClick={() => {
                  setMenu(false);
                  p.onSync();
                }}
                className="flex w-full items-center gap-2.5 rounded-xl px-2.5 py-2 text-sm hover:bg-slate-100 disabled:opacity-50"
              >
                <Icon name="refresh" className="size-4 text-slate-500" />
                Sync Outlook now
              </button>
            </motion.div>
          )}
        </AnimatePresence>
      </div>

      {/* Search */}
      <div className="px-4 pt-3">
        <motion.button
          onClick={p.onSearch}
          whileHover={{ y: -1 }}
          whileTap={{ scale: 0.98 }}
          className="group flex w-full items-center gap-2.5 rounded-xl border border-white/50 bg-white/45 px-3 py-2.5 text-left text-sm text-slate-600 shadow-[0_1px_2px_rgba(15,23,42,0.04)] transition-colors duration-200 hover:bg-white/70"
        >
          <motion.span className="inline-flex" whileHover={{ rotate: 12 }}>
            <Icon
              name="search"
              className="size-4 transition-colors duration-200 group-hover:text-[#1D4ED8]"
            />
          </motion.span>
          <span className="flex-1">Search everything</span>
          <kbd className="rounded-md bg-white/80 px-1.5 py-0.5 text-[10px] font-medium text-slate-600">
            Ctrl K
          </kbd>
        </motion.button>
      </div>

      {/* Navigation */}
      <motion.div
        variants={stagger(0.04, 0.15)}
        initial="hidden"
        animate="show"
        className="mt-4 flex-1 space-y-5 overflow-y-auto overflow-x-hidden px-4 pb-56"
      >
        {NAV_GROUPS.map((g) => (
          <div key={g.title}>
            <motion.p
              variants={fadeUp}
              className="px-3 pb-1.5 text-[11px] font-semibold uppercase tracking-[0.08em] text-slate-600"
            >
              {g.title}
            </motion.p>
            <ul className="space-y-1">
              {g.items.map((n) => {
                const active = p.view === n.key;
                const count = p.counts[n.key];
                return (
                  <motion.li key={n.key} variants={fadeUp}>
                    <motion.button
                      onClick={() => p.onView(n.key)}
                      aria-current={active ? "page" : undefined}
                      whileHover="hover"
                      whileTap={{ scale: 0.97 }}
                      className={`group relative flex w-full items-center gap-3 rounded-xl px-3 py-2.5 text-[14px] transition-colors duration-200 ${
                        active
                          ? "font-semibold text-[#1D4ED8]"
                          : "text-slate-600 hover:bg-white/45 hover:text-slate-900"
                      }`}
                    >
                      {active && (
                        <motion.span
                          layoutId="nav-pill"
                          transition={spring}
                          className="glass-pill absolute inset-0 rounded-xl"
                        />
                      )}
                      <motion.span
                        className="relative inline-flex"
                        variants={{
                          hover: { rotate: [0, -14, 10, -4, 0], transition: { duration: 0.5 } },
                        }}
                      >
                        <Icon
                          name={n.icon}
                          className={`size-[18px] transition-colors duration-200 ${active ? "text-[#1D4ED8]" : "text-slate-400 group-hover:text-slate-600"}`}
                        />
                      </motion.span>
                      <span className="relative flex-1 text-left">{n.label}</span>
                      {count ? (
                        <motion.span
                          key={count}
                          initial={{ scale: 0.6 }}
                          animate={{ scale: 1, transition: bouncy }}
                          className={`relative min-w-6 rounded-full px-1.5 py-px text-center text-[11px] font-semibold tabular-nums ${
                            active ? "bg-[#2F6FE6] text-white" : "bg-white/70 text-slate-600"
                          }`}
                        >
                          <CountUp value={count} />
                        </motion.span>
                      ) : (
                        <kbd className="relative hidden text-[10px] text-slate-400 group-hover:block">
                          {n.shortcut}
                        </kbd>
                      )}
                    </motion.button>
                  </motion.li>
                );
              })}
            </ul>
          </div>
        ))}
      </motion.div>

      {/* Floating New Task + sync status */}
      <motion.div
        initial={{ opacity: 0, y: 20 }}
        animate={{ opacity: 1, y: 0, transition: { ...bouncy, delay: 0.45 } }}
        className="absolute inset-x-4 bottom-4 space-y-2.5"
      >
        <motion.button
          onClick={p.onNewTask}
          whileHover={{ y: -2, scale: 1.015 }}
          whileTap={{ scale: 0.96 }}
          transition={bouncy}
          className="shimmer relative flex w-full items-center justify-center gap-2 overflow-hidden rounded-2xl bg-[#2F6FE6] px-4 py-3 text-sm font-semibold text-white shadow-[0_14px_30px_-12px_rgba(79,140,255,0.9)] transition-colors duration-200 hover:bg-[#1D4ED8]"
        >
          <motion.span className="inline-flex" whileHover={{ rotate: 90 }} transition={bouncy}>
            <Icon name="plus" className="size-4" strokeWidth={2.4} />
          </motion.span>
          New Task
          <kbd className="ml-1 rounded-md bg-white/20 px-1.5 text-[10px] font-medium">N</kbd>
        </motion.button>
        {/* Manual sync: always clickable, it only waits while a sync is running. */}
        <motion.button
          onClick={p.onSync}
          disabled={p.syncing}
          whileHover="hover"
          whileTap={{ scale: 0.97 }}
          title="Sync Outlook and Teams now"
          className="flex w-full items-center justify-center gap-1.5 rounded-xl py-1.5 text-[11px] text-slate-600 transition-colors duration-200 hover:bg-white/45 hover:text-slate-800 disabled:cursor-wait"
        >
          <motion.span
            variants={{ hover: { rotate: 180 } }}
            animate={p.syncing ? { rotate: 360 } : { rotate: 0 }}
            transition={p.syncing ? { repeat: Infinity, duration: 1, ease: "linear" } : spring}
            className={`inline-flex ${p.syncing ? "text-[#1D4ED8]" : p.lastSync ? "text-emerald-500" : "text-slate-400"}`}
          >
            <Icon name="refresh" className="size-3.5" />
          </motion.span>
          {p.syncing
            ? "Syncing…"
            : p.lastSync
              ? `Synced ${relativeTime(p.lastSync, p.nowSec)} · Sync now`
              : "Sync now"}
        </motion.button>

        <ProfileCard {...p} />
      </motion.div>
    </motion.nav>
  );
}

/** User profile with a menu that opens upward: Settings, Sync now, Lock vault. */
function ProfileCard(p: Props) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const close = (e: MouseEvent) => {
      if (!ref.current?.contains(e.target as Node)) setOpen(false);
    };
    window.addEventListener("mousedown", close);
    return () => window.removeEventListener("mousedown", close);
  }, [open]);

  const item = (icon: IconName, text: string, run: () => void, hint?: string) => (
    <motion.button
      role="menuitem"
      whileHover={{ x: 3 }}
      onClick={() => {
        setOpen(false);
        run();
      }}
      className="flex w-full items-center gap-2.5 rounded-xl px-2.5 py-2 text-sm text-slate-700 hover:bg-slate-100"
    >
      <Icon name={icon} className="size-4 text-slate-500" />
      <span className="flex-1 text-left">{text}</span>
      {hint && <kbd className="text-[10px] text-slate-400">{hint}</kbd>}
    </motion.button>
  );

  const name = p.profileName || "You";
  const active = p.view === "settings";

  return (
    <div ref={ref} className="relative">
      <AnimatePresence>
        {open && (
          <motion.div
            role="menu"
            initial={{ opacity: 0, y: 8, scale: 0.97 }}
            animate={{ opacity: 1, y: 0, scale: 1, transition: spring }}
            exit={{ opacity: 0, y: 6, scale: 0.98, transition: { duration: 0.12 } }}
            style={{ transformOrigin: "bottom" }}
            className="absolute inset-x-0 bottom-full z-40 mb-2 rounded-2xl border border-white/60 bg-white/95 p-2 shadow-xl backdrop-blur-xl"
          >
            {item("settings", "Settings", () => p.onView("settings"), ",")}
            {item("refresh", "Sync now", p.onSync)}
            {p.onLockVault && item("lock", "Lock notes vault", p.onLockVault, "L")}
          </motion.div>
        )}
      </AnimatePresence>
      <motion.button
        onClick={() => setOpen((o) => !o)}
        aria-haspopup="menu"
        aria-expanded={open}
        title="Profile and settings"
        whileHover="hover"
        whileTap={{ scale: 0.98 }}
        className={`relative flex w-full items-center gap-3 rounded-2xl border px-2.5 py-2 text-left transition-colors duration-200 ${
          active
            ? "border-[#4F8CFF]/30 bg-[#4F8CFF]/10"
            : "border-white/50 bg-white/40 hover:bg-white/65"
        }`}
      >
        <span className="relative">
          <span
            aria-hidden="true"
            className="flex size-9 items-center justify-center rounded-full bg-gradient-to-br from-[#10214B] to-[#4A8F9A] text-xs font-semibold text-white ring-2 ring-white"
          >
            {initialsOf(p.profileName)}
          </span>
          <span className="absolute -bottom-0.5 -right-0.5 size-3 rounded-full bg-emerald-500 ring-2 ring-white" />
        </span>
        <span className="min-w-0 flex-1">
          <span className="block truncate text-sm font-semibold text-slate-900">{name}</span>
          <span className="block truncate text-[11px] text-slate-600">
            {p.profileEmail ?? "Settings & integrations"}
          </span>
        </span>
        <motion.span
          variants={{ hover: { rotate: 60 } }}
          transition={spring}
          className="inline-flex text-slate-400"
        >
          <Icon name="settings" className="size-4" />
        </motion.span>
      </motion.button>
    </div>
  );
}
