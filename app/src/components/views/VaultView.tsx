import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type FormEvent,
  type ReactNode,
} from "react";
import { motion, useAnimate } from "framer-motion";
import type { VaultApi } from "../../api";
import logoFull from "../../assets/brand/logo-full-768.webp";
import { spring } from "../../lib/motion";
import type { VaultEntry, VaultEntryInput, VaultEntrySummary, VaultStatus } from "../../types";
import Icon from "../ui/Icon";
import { ViewHeader } from "./ViewHeader";

const TOUCH_INTERVAL_MS = 10_000;
const CLIPBOARD_CLEAR_MS = 30_000;
const errText = (e: unknown) => (e instanceof Error ? e.message : String(e));
const isLockedError = (e: unknown) => /vault is locked/i.test(errText(e));

const field =
  "w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm outline-none focus:border-[#4F8CFF] focus:ring-4 focus:ring-[#4F8CFF]/15 dark:border-slate-700 dark:bg-slate-900 dark:focus:ring-indigo-950";
const label = "text-[11px] font-semibold uppercase tracking-wider text-slate-400";
const primaryBtn =
  "rounded-lg bg-[#2F6FE6] px-3.5 py-2 text-sm font-medium text-white shadow-sm hover:bg-[#1D4ED8] disabled:opacity-60";
const ghostBtn =
  "rounded-lg border border-slate-200 px-3 py-1.5 text-xs font-medium hover:bg-slate-50 dark:border-slate-700 dark:hover:bg-slate-800";

/** Copies text and clears the clipboard after 30s if it still holds the secret. */
async function copySecret(text: string) {
  await navigator.clipboard.writeText(text);
  setTimeout(async () => {
    try {
      if ((await navigator.clipboard.readText()) !== text) return;
    } catch {
      /* cannot read: clear anyway */
    }
    await navigator.clipboard.writeText("").catch(() => undefined);
  }, CLIPBOARD_CLEAR_MS);
}

function generatePassword(length = 20): string {
  const chars = "ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789!@#$%^&*-_=+?";
  const out: string[] = [];
  const buf = new Uint32Array(1);
  while (out.length < length) {
    crypto.getRandomValues(buf);
    const v = buf[0]!;
    // Rejection sampling keeps the distribution uniform.
    if (v < Math.floor(0x1_0000_0000 / chars.length) * chars.length)
      out.push(chars[v % chars.length]!);
  }
  return out.join("");
}

// ---- lock screen / setup ------------------------------------------------------

function CredentialsForm({
  title,
  description,
  submitLabel,
  confirm,
  minChars,
  hint,
  onSubmit,
}: {
  title: string;
  description: string;
  submitLabel: string;
  confirm?: boolean;
  minChars?: number;
  hint?: ReactNode;
  onSubmit: (username: string, password: string) => Promise<void>;
}) {
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [again, setAgain] = useState("");
  const [error, setError] = useState<string>();
  const [busy, setBusy] = useState(false);
  const [scope, animate] = useAnimate();

  // A short shake when the credentials are rejected.
  useEffect(() => {
    if (error && scope.current)
      void animate(scope.current, { x: [0, -12, 12, -8, 8, -3, 0] }, { duration: 0.45 });
  }, [error, animate, scope]);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (confirm && password !== again) return setError("Passwords do not match.");
    if (minChars && password.length < minChars)
      return setError(`Use at least ${minChars} characters.`);
    setBusy(true);
    setError(undefined);
    try {
      await onSubmit(username, password);
    } catch (err) {
      setError(errText(err));
    } finally {
      setPassword("");
      setAgain("");
      setBusy(false);
    }
  };

  return (
    <div className="flex flex-1 items-center justify-center bg-gradient-to-b from-slate-50 to-white p-6">
      <motion.div
        ref={scope}
        initial={{ opacity: 0, y: 18, scale: 0.97 }}
        animate={{ opacity: 1, y: 0, scale: 1 }}
        transition={spring}
        className="w-full max-w-sm"
      >
        <form
          onSubmit={submit}
          className="rounded-3xl border border-slate-100 bg-white p-7 shadow-[0_30px_70px_-30px_rgba(16,33,75,0.45)]"
        >
          <motion.img
            src={logoFull}
            alt="Dayfold"
            draggable={false}
            animate={{ y: [0, -5, 0], rotate: [0, -1.5, 1.5, 0] }}
            transition={{ duration: 5, repeat: Infinity, ease: "easeInOut" }}
            className="mx-auto size-16 rounded-2xl shadow-[0_14px_28px_-12px_rgba(16,33,75,0.7)]"
          />
          <h2 className="mt-4 text-center text-lg font-semibold">{title}</h2>
          <p className="mt-1 text-center text-sm text-slate-500 dark:text-slate-400">
            {description}
          </p>

          <div className="mt-6 space-y-3">
            <label className="block">
              <span className={label}>Username</span>
              <input
                autoFocus
                autoComplete="username"
                value={username}
                onChange={(e) => setUsername(e.target.value)}
                className={`${field} mt-1.5`}
                required
              />
            </label>
            <label className="block">
              <span className={label}>Master password</span>
              <input
                type="password"
                autoComplete={confirm ? "new-password" : "current-password"}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                className={`${field} mt-1.5`}
                required
              />
            </label>
            {confirm && (
              <label className="block">
                <span className={label}>Confirm password</span>
                <input
                  type="password"
                  autoComplete="new-password"
                  value={again}
                  onChange={(e) => setAgain(e.target.value)}
                  className={`${field} mt-1.5`}
                  required
                />
              </label>
            )}
          </div>

          {error && (
            <p
              role="alert"
              className="mt-3 rounded-lg bg-rose-50 px-3 py-2 text-xs text-rose-700 dark:bg-rose-950 dark:text-rose-300"
            >
              {error}
            </p>
          )}
          <button disabled={busy} className={`${primaryBtn} mt-5 w-full`}>
            {busy ? "Working…" : submitLabel}
          </button>
          {hint && <div className="mt-4 text-center text-xs text-slate-500">{hint}</div>}
        </form>
      </motion.div>
    </div>
  );
}

// ---- change master credentials dialog -----------------------------------------

function ChangeCredentialsDialog({
  vault,
  minChars,
  onDone,
  onClose,
}: {
  vault: VaultApi;
  minChars: number;
  onDone: (s: VaultStatus) => void;
  onClose: () => void;
}) {
  const [f, setF] = useState({ cu: "", cp: "", nu: "", np: "", np2: "" });
  const [error, setError] = useState<string>();
  const [busy, setBusy] = useState(false);
  const set = (k: keyof typeof f) => (e: React.ChangeEvent<HTMLInputElement>) =>
    setF({ ...f, [k]: e.target.value });

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (f.np !== f.np2) return setError("New passwords do not match.");
    if (f.np.length < minChars) return setError(`Use at least ${minChars} characters.`);
    setBusy(true);
    try {
      onDone(await vault.changeCredentials(f.cu, f.cp, f.nu, f.np));
    } catch (err) {
      setError(errText(err));
    } finally {
      setF((x) => ({ ...x, cp: "", np: "", np2: "" }));
      setBusy(false);
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Change master password"
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/40 p-6 backdrop-blur-sm"
    >
      <form
        onSubmit={submit}
        className="w-full max-w-md rounded-2xl border border-slate-200 bg-white p-6 shadow-2xl dark:border-slate-800 dark:bg-slate-900"
      >
        <h2 className="text-base font-semibold">Set your master password</h2>
        <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">
          Your secrets stay as they are. Only the key that unlocks them changes. There is no
          recovery if you forget it.
        </p>
        <div className="mt-5 grid grid-cols-2 gap-3">
          <label className="block">
            <span className={label}>Current username</span>
            <input
              autoFocus
              value={f.cu}
              onChange={set("cu")}
              className={`${field} mt-1.5`}
              required
            />
          </label>
          <label className="block">
            <span className={label}>Current password</span>
            <input
              type="password"
              value={f.cp}
              onChange={set("cp")}
              className={`${field} mt-1.5`}
              required
            />
          </label>
          <label className="col-span-2 block">
            <span className={label}>New username</span>
            <input value={f.nu} onChange={set("nu")} className={`${field} mt-1.5`} required />
          </label>
          <label className="block">
            <span className={label}>New password</span>
            <input
              type="password"
              autoComplete="new-password"
              value={f.np}
              onChange={set("np")}
              className={`${field} mt-1.5`}
              required
            />
          </label>
          <label className="block">
            <span className={label}>Confirm new password</span>
            <input
              type="password"
              autoComplete="new-password"
              value={f.np2}
              onChange={set("np2")}
              className={`${field} mt-1.5`}
              required
            />
          </label>
        </div>
        <p className="mt-2 text-xs text-slate-400">
          At least {minChars} characters. A short sentence works well.
        </p>
        {error && (
          <p
            role="alert"
            className="mt-3 rounded-lg bg-rose-50 px-3 py-2 text-xs text-rose-700 dark:bg-rose-950 dark:text-rose-300"
          >
            {error}
          </p>
        )}
        <div className="mt-5 flex justify-end gap-2">
          <button type="button" onClick={onClose} className={ghostBtn}>
            Cancel
          </button>
          <button disabled={busy} className={primaryBtn}>
            {busy ? "Saving…" : "Save credentials"}
          </button>
        </div>
      </form>
    </div>
  );
}

// ---- entry detail / editor ----------------------------------------------------

const blank: VaultEntryInput = { title: "", username: "", password: "", url: "", notes: "" };

function EntryEditor({
  initial,
  onSave,
  onCancel,
}: {
  initial: VaultEntryInput;
  onSave: (e: VaultEntryInput) => Promise<void>;
  onCancel: () => void;
}) {
  const [e, setE] = useState(initial);
  const [show, setShow] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();
  const set =
    (k: keyof VaultEntryInput) => (ev: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) =>
      setE({ ...e, [k]: ev.target.value });

  return (
    <form
      onSubmit={async (ev) => {
        ev.preventDefault();
        setBusy(true);
        try {
          await onSave(e);
        } catch (err) {
          setError(errText(err));
          setBusy(false);
        }
      }}
      className="space-y-4"
    >
      <label className="block">
        <span className={label}>Title</span>
        <input
          autoFocus
          value={e.title}
          onChange={set("title")}
          placeholder="e.g. Company VPN"
          className={`${field} mt-1.5`}
          required
          maxLength={200}
        />
      </label>
      <div className="grid grid-cols-2 gap-3">
        <label className="block">
          <span className={label}>Username</span>
          <input
            value={e.username}
            onChange={set("username")}
            autoComplete="off"
            className={`${field} mt-1.5`}
          />
        </label>
        <label className="block">
          <span className={label}>URL</span>
          <input
            value={e.url}
            onChange={set("url")}
            placeholder="https://"
            className={`${field} mt-1.5`}
          />
        </label>
      </div>
      <label className="block">
        <span className={label}>Password</span>
        <div className="mt-1.5 flex gap-2">
          <input
            type={show ? "text" : "password"}
            value={e.password}
            onChange={set("password")}
            autoComplete="new-password"
            className={`${field} font-mono`}
          />
          <button
            type="button"
            onClick={() => setShow((s) => !s)}
            aria-label={show ? "Hide password" : "Show password"}
            className={ghostBtn}
          >
            <Icon name={show ? "eyeOff" : "eye"} />
          </button>
          <button
            type="button"
            onClick={() => {
              setE({ ...e, password: generatePassword() });
              setShow(true);
            }}
            className={`${ghostBtn} whitespace-nowrap`}
          >
            Generate
          </button>
        </div>
      </label>
      <label className="block">
        <span className={label}>Secret notes</span>
        <textarea
          value={e.notes}
          onChange={set("notes")}
          rows={6}
          placeholder="Recovery codes, PINs, security answers…"
          className={`${field} mt-1.5 resize-y font-mono text-[13px]`}
        />
      </label>
      {error && (
        <p role="alert" className="text-xs text-rose-600">
          {error}
        </p>
      )}
      <div className="flex justify-end gap-2">
        <button type="button" onClick={onCancel} className={ghostBtn}>
          Cancel
        </button>
        <button disabled={busy} className={primaryBtn}>
          {busy ? "Saving…" : "Save secret"}
        </button>
      </div>
    </form>
  );
}

function SecretField({
  label: l,
  value,
  mono,
  secret,
  onCopy,
}: {
  label: string;
  value: string;
  mono?: boolean;
  secret?: boolean;
  onCopy: (v: string, what: string) => void;
}) {
  const [show, setShow] = useState(false);
  if (!value) return null;
  return (
    <div>
      <p className={label}>{l}</p>
      <div className="mt-1.5 flex items-center gap-2 rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 dark:border-slate-700 dark:bg-slate-800/50">
        <span className={`min-w-0 flex-1 truncate text-sm ${mono ? "font-mono" : ""}`}>
          {secret && !show ? "••••••••••••" : value}
        </span>
        {secret && (
          <button
            onClick={() => setShow((s) => !s)}
            aria-label={show ? `Hide ${l}` : `Show ${l}`}
            className="text-slate-400 hover:text-slate-700 dark:hover:text-slate-200"
          >
            <Icon name={show ? "eyeOff" : "eye"} />
          </button>
        )}
        <button
          onClick={() => onCopy(value, l)}
          aria-label={`Copy ${l}`}
          className="text-slate-400 hover:text-slate-700 dark:hover:text-slate-200"
        >
          <Icon name="copy" />
        </button>
      </div>
    </div>
  );
}

// ---- main view ------------------------------------------------------------------

export default function VaultView({ vault }: { vault: VaultApi | null }) {
  const [status, setStatus] = useState<VaultStatus>();
  const [entries, setEntries] = useState<VaultEntrySummary[]>([]);
  const [selected, setSelected] = useState<VaultEntry | null>(null);
  const [mode, setMode] = useState<"view" | "new" | "edit">("view");
  const [q, setQ] = useState("");
  const [toast, setToast] = useState<string>();
  const [changing, setChanging] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [error, setError] = useState<string>();
  const [lastActive, setLastActive] = useState(() => Date.now());
  const [clock, setClock] = useState(() => Date.now());
  const lastTouch = useRef(0);

  /** Drops every decrypted value from memory when the vault locks. */
  const wipe = useCallback(() => {
    setEntries([]);
    setSelected(null);
    setMode("view");
    setChanging(false);
  }, []);

  const refreshStatus = useCallback(async () => {
    if (!vault) return;
    try {
      setStatus(await vault.status());
    } catch (e) {
      setError(errText(e));
    }
  }, [vault]);

  const onLocked = useCallback(() => {
    wipe();
    void refreshStatus();
  }, [wipe, refreshStatus]);

  const guard = useCallback(
    async <T,>(fn: () => Promise<T>): Promise<T | undefined> => {
      try {
        return await fn();
      } catch (e) {
        if (isLockedError(e)) onLocked();
        else setError(errText(e));
        return undefined;
      }
    },
    [onLocked],
  );

  const loadEntries = useCallback(async () => {
    const list = await guard(() => vault!.list());
    if (list) setEntries(list);
  }, [guard, vault]);

  useEffect(() => {
    void refreshStatus();
  }, [refreshStatus]);

  useEffect(() => (vault ? vault.onLocked(onLocked) : undefined), [vault, onLocked]);

  useEffect(() => {
    if (status?.unlocked) void loadEntries();
  }, [status?.unlocked, loadEntries]);

  // Inactivity countdown display; the backend enforces the real lock.
  useEffect(() => {
    if (!status?.unlocked) return;
    const id = setInterval(() => setClock(Date.now()), 1000);
    return () => clearInterval(id);
  }, [status?.unlocked]);

  useEffect(() => {
    if (!toast) return;
    const id = setTimeout(() => setToast(undefined), 2500);
    return () => clearTimeout(id);
  }, [toast]);

  const activity = () => {
    const now = Date.now();
    setLastActive(now);
    if (status?.unlocked && vault && now - lastTouch.current > TOUCH_INTERVAL_MS) {
      lastTouch.current = now;
      void guard(() => vault.touch());
    }
  };

  const filtered = useMemo(
    () =>
      entries.filter((e) =>
        [e.title, e.username, e.url].some((s) => s.toLowerCase().includes(q.toLowerCase())),
      ),
    [entries, q],
  );

  if (!vault) {
    return (
      <div className="flex flex-1 items-center justify-center bg-slate-50 p-6 dark:bg-slate-950">
        <div className="max-w-sm text-center">
          <Icon name="shield" className="mx-auto size-10 text-slate-400" />
          <h2 className="mt-3 text-lg font-semibold">The vault is not available here</h2>
          <p className="mt-1 text-sm text-slate-500">
            The browser vault needs a secure context (HTTPS or localhost) with WebCrypto. Open
            Dayfold from a secure address, or use the desktop app, whose native core encrypts
            secrets with Argon2id.
          </p>
        </div>
      </div>
    );
  }

  if (!status)
    return <div className="flex-1 p-6 text-sm text-slate-500">{error ?? "Opening vault…"}</div>;

  if (!status.initialized) {
    return (
      <CredentialsForm
        title="Create your vault"
        description="Choose a username and master password. They cannot be recovered, so store them somewhere safe."
        submitLabel="Create vault"
        confirm
        minChars={status.minPasswordChars}
        onSubmit={async (u, p) => setStatus(await vault.setup(u, p))}
      />
    );
  }

  if (!status.unlocked) {
    return (
      <CredentialsForm
        title="Vault is locked"
        description={`Sign in to see your secrets. It locks again after ${status.autoLockSeconds}s of inactivity.`}
        submitLabel="Unlock"
        hint={
          status.usingTestCredentials ? (
            <span>
              Test credentials are active: <b>admin</b> / <b>admin</b>. Set your own after
              unlocking.
            </span>
          ) : undefined
        }
        onSubmit={async (u, p) => {
          setStatus(await vault.unlock(u, p));
          setLastActive(Date.now());
          lastTouch.current = Date.now();
        }}
      />
    );
  }

  const remaining = Math.max(0, status.autoLockSeconds - Math.floor((clock - lastActive) / 1000));

  const open = async (id: string) => {
    setConfirmDelete(false);
    const e = await guard(() => vault.get(id));
    if (e) {
      setSelected(e);
      setMode("view");
    }
  };

  const save = async (input: VaultEntryInput) => {
    const saved = await vault.save(input).catch((e) => {
      if (isLockedError(e)) onLocked();
      throw e;
    });
    setSelected(saved);
    setMode("view");
    await loadEntries();
    setToast("Saved");
  };

  const copy = (value: string, what: string) =>
    void copySecret(value)
      .then(() => setToast(`${what} copied. Clipboard clears in 30s.`))
      .catch(() => setError("Could not access the clipboard."));

  return (
    <div
      className="flex min-h-0 flex-1 flex-col"
      onPointerDown={activity}
      onKeyDown={activity}
      onPointerMove={activity}
      onWheel={activity}
    >
      <ViewHeader
        title="Secret vault"
        subtitle={`${entries.length} secrets · AES-256 encrypted · Argon2id master key`}
      >
        <span
          className={`rounded-full px-2.5 py-1 text-xs font-medium tabular-nums ${remaining <= 15 ? "bg-rose-100 text-rose-700 dark:bg-rose-950 dark:text-rose-300" : "bg-emerald-100 text-emerald-700 dark:bg-emerald-950 dark:text-emerald-300"}`}
        >
          <Icon name="unlock" className="mr-1 inline size-3.5" />
          Locks in {remaining}s
        </span>
        <button onClick={() => setChanging(true)} className={ghostBtn}>
          <Icon name="key" className="mr-1 inline size-3.5" />
          Master password
        </button>
        <button
          onClick={async () => {
            await vault.lock();
            onLocked();
          }}
          className="flex items-center gap-1.5 rounded-lg bg-slate-900 px-3 py-1.5 text-xs font-medium text-white hover:bg-slate-700 dark:bg-slate-100 dark:text-slate-900"
        >
          <Icon name="lock" className="size-3.5" /> Lock now
        </button>
      </ViewHeader>

      {status.usingTestCredentials && (
        <div className="flex items-center justify-between bg-amber-100 px-6 py-2 text-sm text-amber-900 dark:bg-amber-950 dark:text-amber-200">
          <span className="flex items-center gap-2">
            <Icon name="alert" /> You are using the test credentials (admin / admin). Anyone with
            this PC could open the vault.
          </span>
          <button
            onClick={() => setChanging(true)}
            className="rounded-md bg-amber-900 px-2.5 py-1 text-xs font-medium text-white dark:bg-amber-200 dark:text-amber-950"
          >
            Set master password
          </button>
        </div>
      )}
      {error && (
        <div
          role="alert"
          className="flex items-center justify-between bg-rose-100 px-6 py-2 text-sm text-rose-800 dark:bg-rose-950 dark:text-rose-200"
        >
          {error}
          <button onClick={() => setError(undefined)} aria-label="Dismiss">
            ×
          </button>
        </div>
      )}

      <div className="grid min-h-0 flex-1 grid-cols-[340px_minmax(0,1fr)] bg-white dark:bg-slate-900">
        <section
          aria-label="Secrets"
          className="flex min-h-0 flex-col border-r border-slate-200 dark:border-slate-800"
        >
          <div className="flex gap-2 p-4">
            <label className="flex flex-1 items-center gap-2 rounded-lg border border-slate-200 px-2.5 py-1.5 dark:border-slate-700">
              <Icon name="search" className="size-3.5 text-slate-400" />
              <input
                value={q}
                onChange={(e) => setQ(e.target.value)}
                placeholder="Search secrets"
                aria-label="Search secrets"
                className="w-full bg-transparent text-sm outline-none"
              />
            </label>
            <button
              onClick={() => {
                setSelected(null);
                setMode("new");
              }}
              aria-label="New secret"
              className="rounded-lg bg-[#2F6FE6] px-2.5 text-white hover:bg-[#1D4ED8]"
            >
              <Icon name="plus" />
            </button>
          </div>
          <ul className="min-h-0 flex-1 overflow-y-auto overflow-x-hidden px-2 pb-3">
            {filtered.map((e) => (
              <li key={e.id}>
                <button
                  onClick={() => void open(e.id)}
                  className={`flex w-full items-center gap-3 rounded-lg px-3 py-2.5 text-left transition ${selected?.id === e.id ? "bg-[#4F8CFF]/10 dark:bg-indigo-950/50" : "hover:bg-slate-50 dark:hover:bg-slate-800/50"}`}
                >
                  <span className="flex size-9 shrink-0 items-center justify-center rounded-lg bg-slate-900 text-sm font-semibold text-white dark:bg-slate-700">
                    {e.title.charAt(0).toUpperCase()}
                  </span>
                  <span className="min-w-0">
                    <span className="block truncate text-sm font-medium">{e.title}</span>
                    <span className="block truncate text-xs text-slate-500">
                      {e.username || e.url || (e.hasNotes ? "Secret note" : "—")}
                    </span>
                  </span>
                </button>
              </li>
            ))}
            {entries.length === 0 && (
              <li className="px-3 py-10 text-center text-sm text-slate-500">
                No secrets yet. Add your first one.
              </li>
            )}
          </ul>
        </section>

        <section
          aria-label="Secret details"
          className="min-h-0 overflow-y-auto overflow-x-hidden p-8"
        >
          <div className="mx-auto max-w-xl">
            {mode === "new" && (
              <EntryEditor initial={blank} onSave={save} onCancel={() => setMode("view")} />
            )}
            {mode === "edit" && selected && (
              <EntryEditor
                initial={{
                  id: selected.id,
                  title: selected.title,
                  username: selected.username,
                  password: selected.password,
                  url: selected.url,
                  notes: selected.notes,
                }}
                onSave={save}
                onCancel={() => setMode("view")}
              />
            )}
            {mode === "view" && selected && (
              <div className="space-y-5">
                <div className="flex items-start justify-between">
                  <div>
                    <h2 className="text-xl font-semibold">{selected.title}</h2>
                    <p className="text-xs text-slate-500">
                      Updated {new Date(selected.updatedAt * 1000).toLocaleString()}
                    </p>
                  </div>
                  <div className="flex gap-2">
                    <button onClick={() => setMode("edit")} className={ghostBtn}>
                      Edit
                    </button>
                    {confirmDelete ? (
                      <button
                        onClick={async () => {
                          await guard(() => vault.remove(selected.id));
                          setSelected(null);
                          setConfirmDelete(false);
                          await loadEntries();
                        }}
                        className="rounded-lg bg-rose-600 px-3 py-1.5 text-xs font-medium text-white"
                      >
                        Confirm delete
                      </button>
                    ) : (
                      <button
                        onClick={() => setConfirmDelete(true)}
                        className={`${ghostBtn} text-rose-600`}
                      >
                        Delete
                      </button>
                    )}
                  </div>
                </div>
                <SecretField label="Username" value={selected.username} onCopy={copy} />
                <SecretField label="Password" value={selected.password} mono secret onCopy={copy} />
                <SecretField label="URL" value={selected.url} onCopy={copy} />
                {selected.notes && (
                  <div>
                    <p className={label}>Secret notes</p>
                    <pre className="mt-1.5 whitespace-pre-wrap rounded-lg border border-slate-200 bg-slate-50 p-3 font-mono text-[13px] dark:border-slate-700 dark:bg-slate-800/50">
                      {selected.notes}
                    </pre>
                  </div>
                )}
              </div>
            )}
            {mode === "view" && !selected && (
              <div className="pt-20 text-center text-slate-500">
                <Icon name="key" className="mx-auto size-8 text-slate-300" />
                <p className="mt-3 text-sm">Select a secret, or add a new one with +.</p>
              </div>
            )}
          </div>
        </section>
      </div>

      {changing && (
        <ChangeCredentialsDialog
          vault={vault}
          minChars={status.minPasswordChars}
          onClose={() => setChanging(false)}
          onDone={(s) => {
            setStatus(s);
            setChanging(false);
            setToast("Master credentials updated");
          }}
        />
      )}
      {toast && (
        <div
          role="status"
          className="fixed bottom-6 left-1/2 z-50 -translate-x-1/2 rounded-lg bg-slate-900 px-4 py-2 text-sm text-white shadow-lg dark:bg-slate-100 dark:text-slate-900"
        >
          {toast}
        </div>
      )}
    </div>
  );
}
