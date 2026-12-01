// DTOs mirror the Rust IPC types in src-tauri/src/models.rs and vault.rs.
export type SourceApp = "outlook" | "teams" | "jira" | "slack";
export type Priority = "urgent" | "high" | "medium" | "low";
export type OriginType = "extracted" | "thought";

export interface MessageDTO {
  id: string;
  sourceApp: SourceApp;
  channelOrFolder?: string;
  senderName: string;
  subject?: string;
  snippet: string;
  /** Unix seconds */
  receivedAt: number;
  urgencyReason?: string;
  deepLink?: string;
  /** Read state in the source app, when known. */
  isRead?: boolean;
}

export interface ActionItemDTO {
  id: string;
  sourceMessageId?: string;
  originType: OriginType;
  title: string;
  notes?: string;
  /** Unix seconds */
  dueDate?: number;
  priority: Priority;
  isCompleted: boolean;
  /** Unix seconds. Unset means the task is on the waiting list. */
  scheduledStart?: number;
  durationMinutes?: number;
  /** Manual position inside the priority group (lower first). */
  sortOrder?: number;
}

export interface CreateActionItemDTO {
  /** Client-generated id so optimistic UI rows keep a stable identity. */
  id?: string;
  title: string;
  notes?: string;
  dueDate?: number;
  priority?: Priority;
  originType: OriginType;
  sourceMessageId?: string;
  scheduledStart?: number;
  durationMinutes?: number;
}

/** Full replacement of a task's editable fields. */
export interface UpdateActionItemDTO {
  title: string;
  notes?: string;
  dueDate?: number;
  priority: Priority;
  scheduledStart?: number;
  durationMinutes: number;
  sortOrder?: number;
}

export interface ScanStatsDTO {
  scanned: number;
  unread: number;
  read: number;
  urgent: number;
  action: number;
  fyi: number;
  days: number;
  /** Unix seconds */
  since: number;
  generatedAt: number;
  /** Teams chats waiting for your reply. */
  teams?: number;
  /** Why Teams was skipped, when it was enabled but could not be read. */
  teamsError?: string;
  /** Open Jira issues assigned to you. */
  jira?: number;
  /** Why Jira was skipped, when it was enabled but could not be read. */
  jiraError?: string;
}

// ---- settings & integrations ----

export interface AppSettings {
  profile: { displayName: string };
  outlook: { syncDays: number; autoSyncMinutes: number };
  teams: { enabled: boolean };
  /** The API token is kept apart, encrypted on this PC, and is never sent back to the page. */
  jira: { enabled: boolean; baseUrl: string; email: string };
  mcp: { outlook: boolean; teams: boolean; jira: boolean };
}

/** Whether the Teams desktop app is open and its chat list readable ("signedIn" means "ready"). */
export interface TeamsStatus {
  supported: boolean;
  configured: boolean;
  enabled: boolean;
  signedIn: boolean;
  lastError?: string;
}

/** Whether Jira is set up. `ready` means an address and a token are saved (and, after a check, that they work). */
export interface JiraStatus {
  supported: boolean;
  enabled: boolean;
  configured: boolean;
  hasToken: boolean;
  ready: boolean;
  reason?: string;
  user?: string;
}

export interface McpServerInfo {
  id: "outlook" | "teams" | "jira";
  name: string;
  description: string;
  enabled: boolean;
  tools: string[];
}

export interface McpInfo {
  supported: boolean;
  built: boolean;
  entry: string;
  servers: McpServerInfo[];
  config: unknown;
}

export interface McpConnection {
  id: "outlook" | "teams" | "jira";
  name: string;
  enabled: boolean;
  state: "connected" | "error" | "disconnected" | "unknown";
  detail: string;
  /** Unix seconds of the last sync that touched this system. */
  lastSyncAt?: number;
  lastError?: string;
  capabilities: string[];
  tools: string[];
}

export interface McpStatus {
  supported: boolean;
  connections: McpConnection[];
}

export interface PlanStateDTO {
  urgentMessages: MessageDTO[];
  actionItems: ActionItemDTO[];
  thoughts: ActionItemDTO[];
  /** Mail that was reviewed and needs no action. */
  fyiMessages?: MessageDTO[];
  /** Mail the rules think asks something of you; the app asks you to confirm. */
  actionMessages?: MessageDTO[];
  /** Teams chats whose latest message is from someone else. */
  teamsPending?: MessageDTO[];
  /** Open Jira issues assigned to you. */
  jiraPending?: MessageDTO[];
  /** Present once a mailbox scan has run. */
  stats?: ScanStatsDTO;
}

// ---- vault ----

export interface VaultStatus {
  initialized: boolean;
  unlocked: boolean;
  usingTestCredentials: boolean;
  autoLockSeconds: number;
  minPasswordChars: number;
}

export interface VaultEntrySummary {
  id: string;
  title: string;
  username: string;
  url: string;
  hasNotes: boolean;
  updatedAt: number;
}

export interface VaultEntry {
  id: string;
  title: string;
  username: string;
  password: string;
  url: string;
  notes: string;
  updatedAt: number;
}

export interface VaultEntryInput {
  id?: string;
  title: string;
  username: string;
  password: string;
  url: string;
  notes: string;
}
