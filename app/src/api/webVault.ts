import type { VaultApi } from ".";
import type { VaultEntry, VaultEntryInput, VaultEntrySummary, VaultStatus } from "../types";

/**
 * Browser vault. A random AES-256-GCM data key encrypts every entry; that key is
 * wrapped by a key derived from the master password (PBKDF2-SHA256). Only the
 * wrapped key and ciphertext reach localStorage. The unwrapped key lives in memory
 * and is dropped after AUTO_LOCK_SECONDS of inactivity.
 *
 * Weaker than the desktop Argon2id vault: PBKDF2 is not memory-hard, and anyone with
 * access to this browser profile can attempt offline guesses. Use a long passphrase.
 */
const KEY = "dayfold.vault.v1";
const AUTO_LOCK_SECONDS = 60;
const MIN_PASSWORD_CHARS = 8;
const PBKDF2_ITERATIONS = 600_000;
const FREE_ATTEMPTS = 5;
const MAX_BACKOFF_MS = 300_000;
const MAX_FIELD_CHARS = 20_000;
const COMMON = new Set(["password", "12345678", "123456789", "qwertyui", "admin123", "letmein1"]);

interface Sealed {
  iv: string;
  ct: string;
}
interface Stored {
  username: string;
  salt: string;
  iterations: number;
  wrappedKey: Sealed;
  entries: Record<string, Sealed>;
}

const enc = new TextEncoder();
const dec = new TextDecoder();

function b64(buf: ArrayBuffer | Uint8Array): string {
  const bytes = buf instanceof Uint8Array ? buf : new Uint8Array(buf);
  let s = "";
  for (const b of bytes) s += String.fromCharCode(b);
  return btoa(s);
}
const unb64 = (s: string): Uint8Array<ArrayBuffer> =>
  Uint8Array.from(atob(s), (c) => c.charCodeAt(0));

async function deriveKek(password: string, salt: Uint8Array<ArrayBuffer>, iterations: number) {
  const base = await crypto.subtle.importKey("raw", enc.encode(password), "PBKDF2", false, [
    "deriveKey",
  ]);
  return crypto.subtle.deriveKey(
    { name: "PBKDF2", hash: "SHA-256", salt, iterations },
    base,
    { name: "AES-GCM", length: 256 },
    false,
    ["encrypt", "decrypt"],
  );
}

async function seal(key: CryptoKey, data: Uint8Array<ArrayBuffer>): Promise<Sealed> {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const ct = await crypto.subtle.encrypt({ name: "AES-GCM", iv }, key, data);
  return { iv: b64(iv), ct: b64(ct) };
}

const open = (key: CryptoKey, s: Sealed) =>
  crypto.subtle.decrypt({ name: "AES-GCM", iv: unb64(s.iv) }, key, unb64(s.ct));

function read(): Stored | null {
  try {
    const raw = localStorage.getItem(KEY);
    return raw ? (JSON.parse(raw) as Stored) : null;
  } catch {
    return null;
  }
}
const write = (s: Stored) => localStorage.setItem(KEY, JSON.stringify(s));

function checkCredentials(username: string, password: string) {
  if (username.trim().length < 1 || username.length > 128)
    throw new Error("Username must be 1 to 128 characters.");
  if ([...password].length < MIN_PASSWORD_CHARS)
    throw new Error(`Master password needs at least ${MIN_PASSWORD_CHARS} characters.`);
  if (COMMON.has(password.toLowerCase())) throw new Error("Choose a less common master password.");
}

function checkEntry(e: VaultEntryInput) {
  if (!e.title.trim()) throw new Error("Title is required.");
  for (const [name, v] of Object.entries(e))
    if (typeof v === "string" && v.length > MAX_FIELD_CHARS)
      throw new Error(`${name} is too long.`);
}

export function createWebVaultApi(): VaultApi {
  let dataKey: CryptoKey | null = null;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let failures = 0;
  let lockedUntil = 0;
  const listeners = new Set<() => void>();

  const lockNow = (notify: boolean) => {
    const was = dataKey !== null;
    dataKey = null;
    clearTimeout(timer);
    if (was && notify) listeners.forEach((cb) => cb());
  };
  const touch = () => {
    if (!dataKey) return;
    clearTimeout(timer);
    timer = setTimeout(() => lockNow(true), AUTO_LOCK_SECONDS * 1000);
  };

  const status = (): VaultStatus => ({
    initialized: read() !== null,
    unlocked: dataKey !== null,
    usingTestCredentials: false,
    autoLockSeconds: AUTO_LOCK_SECONDS,
    minPasswordChars: MIN_PASSWORD_CHARS,
  });

  /** Unwraps the data key, with a growing delay after repeated failures. */
  async function unwrap(stored: Stored, username: string, password: string) {
    const wait = lockedUntil - Date.now();
    if (wait > 0) throw new Error(`Too many attempts. Try again in ${Math.ceil(wait / 1000)}s.`);
    try {
      if (username !== stored.username) throw new Error("bad user");
      const kek = await deriveKek(password, unb64(stored.salt), stored.iterations);
      const raw = await open(kek, stored.wrappedKey);
      failures = 0;
      return crypto.subtle.importKey("raw", raw, "AES-GCM", false, ["encrypt", "decrypt"]);
    } catch {
      failures += 1;
      if (failures >= FREE_ATTEMPTS)
        lockedUntil = Date.now() + Math.min(MAX_BACKOFF_MS, 1000 * 2 ** (failures - FREE_ATTEMPTS));
      throw new Error("Wrong username or password.");
    }
  }

  async function wrap(username: string, password: string, rawKey: Uint8Array<ArrayBuffer>) {
    const salt = crypto.getRandomValues(new Uint8Array(16));
    const kek = await deriveKek(password, salt, PBKDF2_ITERATIONS);
    return {
      username,
      salt: b64(salt),
      iterations: PBKDF2_ITERATIONS,
      wrappedKey: await seal(kek, rawKey),
    };
  }

  const requireKey = () => {
    if (!dataKey) throw new Error("The vault is locked.");
    touch();
    return dataKey;
  };

  const decryptEntry = async (key: CryptoKey, s: Sealed) =>
    JSON.parse(dec.decode(await open(key, s))) as VaultEntry;

  return {
    status: async () => status(),
    setup: async (username, password) => {
      if (read()) throw new Error("The vault is already set up.");
      checkCredentials(username, password);
      const raw = crypto.getRandomValues(new Uint8Array(32));
      write({ ...(await wrap(username, password, raw)), entries: {} });
      dataKey = await crypto.subtle.importKey("raw", raw, "AES-GCM", false, ["encrypt", "decrypt"]);
      touch();
      return status();
    },
    unlock: async (username, password) => {
      const stored = read();
      if (!stored) throw new Error("The vault is not set up.");
      dataKey = await unwrap(stored, username, password);
      touch();
      return status();
    },
    lock: async () => lockNow(true),
    touch: async () => touch(),
    changeCredentials: async (currentUsername, currentPassword, newUsername, newPassword) => {
      const stored = read();
      if (!stored) throw new Error("The vault is not set up.");
      checkCredentials(newUsername, newPassword);
      // Re-derive to prove the current credentials, then re-wrap the same data key.
      const kek = await deriveKek(currentPassword, unb64(stored.salt), stored.iterations);
      let raw: ArrayBuffer;
      try {
        if (currentUsername !== stored.username) throw new Error("bad user");
        raw = await open(kek, stored.wrappedKey);
      } catch {
        throw new Error("Wrong username or password.");
      }
      write({ ...stored, ...(await wrap(newUsername, newPassword, new Uint8Array(raw))) });
      touch();
      return status();
    },
    list: async () => {
      const key = requireKey();
      const stored = read();
      const out: VaultEntrySummary[] = [];
      for (const s of Object.values(stored?.entries ?? {})) {
        const e = await decryptEntry(key, s);
        out.push({
          id: e.id,
          title: e.title,
          username: e.username,
          url: e.url,
          hasNotes: e.notes.length > 0,
          updatedAt: e.updatedAt,
        });
      }
      return out.sort((a, b) => a.title.localeCompare(b.title));
    },
    get: async (id) => {
      const key = requireKey();
      const s = read()?.entries[id];
      if (!s) throw new Error("Entry not found.");
      return decryptEntry(key, s);
    },
    save: async (input) => {
      const key = requireKey();
      checkEntry(input);
      const stored = read();
      if (!stored) throw new Error("The vault is not set up.");
      if (input.id && !stored.entries[input.id]) throw new Error("Entry not found.");
      const entry: VaultEntry = {
        ...input,
        id: input.id ?? crypto.randomUUID(),
        updatedAt: Math.floor(Date.now() / 1000),
      };
      stored.entries[entry.id] = await seal(key, enc.encode(JSON.stringify(entry)));
      write(stored);
      return entry;
    },
    remove: async (id) => {
      requireKey();
      const stored = read();
      if (!stored) return;
      delete stored.entries[id];
      write(stored);
    },
    onLocked: (cb) => {
      listeners.add(cb);
      return () => void listeners.delete(cb);
    },
  };
}
