/** Calls the local helper at /__dayfold: the Vite dev server or the local Dayfold server (`npm start`). */
export async function devCall<T>(path: string, body?: unknown): Promise<T> {
  const res = await fetch(`/__dayfold${path}`, {
    method: body === undefined ? "GET" : "POST",
    headers: { "Content-Type": "application/json", "X-Dayfold": "1" },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const data = (await res.json().catch(() => ({}))) as T & { error?: string };
  if (!res.ok) throw new Error(data.error ?? `Request failed (${res.status})`);
  return data;
}

/**
 * True when something on this PC can sync Outlook and Teams for the page: the Vite dev server,
 * or the local Dayfold server, which marks the page it serves with a <meta name="dayfold-local">.
 */
export const devAvailable = () =>
  import.meta.env.DEV ||
  (typeof document !== "undefined" &&
    document.querySelector('meta[name="dayfold-local"]') !== null);
