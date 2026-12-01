import type {
  ActionItemDTO,
  AppSettings,
  CreateActionItemDTO,
  JiraStatus,
  McpInfo,
  McpStatus,
  PlanStateDTO,
  TeamsStatus,
  UpdateActionItemDTO,
  VaultEntry,
  VaultEntryInput,
  VaultEntrySummary,
  VaultStatus,
} from "../types";
import { createDemoApi } from "./demo";
import { createDevIntegrations, createDesktopIntegrations } from "./integrations";
import { createTauriApi, createTauriVaultApi } from "./tauri";
import { createWebVaultApi } from "./webVault";

/** The only surface the UI uses to reach its data: the Rust core on desktop, browser storage (plus the local dev helper for Outlook) in a browser. */
export interface PlanApi {
  /** True when a manual or automatic Outlook sync can run. */
  readonly canSync: boolean;
  getPlanState(): Promise<PlanStateDTO>;
  syncOutlook(days?: number): Promise<PlanStateDTO>;
  /** Opens the real item in the Outlook desktop app. */
  openInOutlook(entryId: string): Promise<void>;
  /** Opens a Teams link in Teams (or the browser). */
  openLink(url: string): Promise<void>;
  clearMessage(messageId: string): Promise<void>;
  deferMessage(messageId: string, until: number): Promise<void>;
  createActionItem(payload: CreateActionItemDTO): Promise<ActionItemDTO>;
  updateActionItem(id: string, payload: UpdateActionItemDTO): Promise<ActionItemDTO>;
  deleteActionItem(id: string): Promise<void>;
  toggleActionItem(id: string, completed: boolean): Promise<ActionItemDTO>;
}

/** Settings, Teams sign-in and MCP server management. */
export interface IntegrationsApi {
  getSettings(): Promise<AppSettings>;
  saveSettings(patch: DeepPartial<AppSettings>): Promise<AppSettings>;
  teamsStatus(): Promise<TeamsStatus>;
  mcpInfo(): Promise<McpInfo>;
  mcpTest(): Promise<{ ok: boolean; tools: string[]; error?: string }>;
  mcpStatus(): Promise<McpStatus>;
  jiraStatus(): Promise<JiraStatus>;
  /** Asks Jira to confirm the saved address and token. */
  jiraTest(): Promise<JiraStatus>;
  /** Saves the API token (encrypted on this PC). It is never read back. */
  jiraSaveToken(token: string): Promise<void>;
  jiraClearToken(): Promise<void>;
}

export type DeepPartial<T> = { [K in keyof T]?: T[K] extends object ? DeepPartial<T[K]> : T[K] };

/** Argon2id in the Rust core on desktop; WebCrypto in the browser (see webVault.ts). */
export interface VaultApi {
  status(): Promise<VaultStatus>;
  setup(username: string, password: string): Promise<VaultStatus>;
  unlock(username: string, password: string): Promise<VaultStatus>;
  lock(): Promise<void>;
  touch(): Promise<void>;
  changeCredentials(
    currentUsername: string,
    currentPassword: string,
    newUsername: string,
    newPassword: string,
  ): Promise<VaultStatus>;
  list(): Promise<VaultEntrySummary[]>;
  get(id: string): Promise<VaultEntry>;
  save(entry: VaultEntryInput): Promise<VaultEntry>;
  remove(id: string): Promise<void>;
  /** Subscribes to backend auto-lock. Returns an unsubscribe function. */
  onLocked(cb: () => void): () => void;
}

export const isDesktop = (): boolean =>
  typeof window !== "undefined" && "__TAURI_INTERNALS__" in window;

export const api: PlanApi = isDesktop() ? createTauriApi() : createDemoApi();
export const vaultApi: VaultApi | null = isDesktop()
  ? createTauriVaultApi()
  : typeof crypto !== "undefined" && crypto.subtle
    ? createWebVaultApi()
    : null;
export const integrationsApi: IntegrationsApi = isDesktop()
  ? createDesktopIntegrations()
  : createDevIntegrations();
