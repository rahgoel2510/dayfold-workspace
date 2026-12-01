import type { OutlookBackend } from "./backend.js";
import { BackendUnavailableError } from "./backend.js";
import { WindowsOutlookBackend } from "./windows.js";

export function createBackend(platform: NodeJS.Platform = process.platform): OutlookBackend {
  if (platform === "win32") return new WindowsOutlookBackend();
  const unavailable = () =>
    Promise.reject(
      new BackendUnavailableError(
        `Local Outlook access is implemented for Windows (classic Outlook) only; platform "${platform}" is not supported yet.`,
      ),
    );
  return {
    listUnread: unavailable,
    listRecent: unavailable,
    search: unavailable,
    getEmail: unavailable,
    markRead: unavailable,
    openItem: unavailable,
  };
}
