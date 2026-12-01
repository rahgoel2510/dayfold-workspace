import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import type { PlanApi, VaultApi } from ".";
import type {
  ActionItemDTO,
  PlanStateDTO,
  VaultEntry,
  VaultEntrySummary,
  VaultStatus,
} from "../types";

export function createTauriApi(): PlanApi {
  return {
    canSync: navigator.userAgent.includes("Windows"),
    getPlanState: () => invoke<PlanStateDTO>("get_plan_state"),
    syncOutlook: (days) => invoke<PlanStateDTO>("sync_outlook", { days }),
    openInOutlook: (entryId) => invoke("open_in_outlook", { entryId }),
    openLink: (url) => invoke("open_external", { url }),
    clearMessage: (messageId) => invoke("clear_message", { messageId }),
    deferMessage: (messageId, until) => invoke("defer_message", { messageId, until }),
    createActionItem: (payload) => invoke<ActionItemDTO>("create_action_item", { payload }),
    updateActionItem: (id, payload) => invoke<ActionItemDTO>("update_action_item", { id, payload }),
    deleteActionItem: (id) => invoke("delete_action_item", { id }),
    toggleActionItem: (id, completed) =>
      invoke<ActionItemDTO>("toggle_action_item", { id, completed }),
  };
}

export function createTauriVaultApi(): VaultApi {
  return {
    status: () => invoke<VaultStatus>("vault_status"),
    setup: (username, password) => invoke<VaultStatus>("vault_setup", { username, password }),
    unlock: (username, password) => invoke<VaultStatus>("vault_unlock", { username, password }),
    lock: () => invoke("vault_lock"),
    touch: () => invoke("vault_touch"),
    changeCredentials: (currentUsername, currentPassword, newUsername, newPassword) =>
      invoke<VaultStatus>("vault_change_credentials", {
        currentUsername,
        currentPassword,
        newUsername,
        newPassword,
      }),
    list: () => invoke<VaultEntrySummary[]>("vault_list"),
    get: (id) => invoke<VaultEntry>("vault_get", { id }),
    save: (entry) => invoke<VaultEntry>("vault_save", { entry }),
    remove: (id) => invoke("vault_delete", { id }),
    onLocked: (cb) => {
      const unlisten = listen("vault-locked", () => cb());
      return () => void unlisten.then((f) => f());
    },
  };
}
