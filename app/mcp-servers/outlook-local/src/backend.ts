export interface EmailSummary {
  entryId: string;
  subject: string;
  senderName: string;
  senderEmail: string;
  /** ISO 8601, UTC */
  receivedAt: string;
  unread: boolean;
  /** Outlook importance: 0 low, 1 normal, 2 high */
  importance: number;
  hasAttachments: boolean;
  /** Flagged for follow-up in Outlook. */
  flagged: boolean;
  /** Start of the body, whitespace collapsed, truncated to the requested length. */
  preview: string;
}

export interface OutlookBackend {
  listUnread(limit: number, previewChars: number): Promise<EmailSummary[]>;
  listRecent(days: number, limit: number, previewChars: number): Promise<EmailSummary[]>;
  search(query: string, limit: number, previewChars: number): Promise<EmailSummary[]>;
  getEmail(entryId: string, maxChars: number): Promise<EmailSummary>;
  markRead(entryId: string): Promise<void>;
  openItem(entryId: string): Promise<void>;
}

/** Outlook EntryIDs are hex strings. Anything else is rejected before reaching COM. */
export const isEntryId = (id: string) => /^[0-9A-Fa-f]{16,1024}$/.test(id);

export class BackendUnavailableError extends Error {}
