> **Superseded.** This is the original Kiro bundle copy. The maintained version is in `specs/` (and `.kiro/steering/project.md` for steering). Do not edit here.

# 03 — Design & System Architecture: Dayfold

## 1. High-Level Component Topology

```text
+-------------------------------------------------------------------------------+
|                           DAYFOLD DESKTOP (Tauri v2)                          |
|                                                                               |
|  +-------------------------------------------------------------------------+  |
|  |                       Presentation Layer (React 19)                     |  |
|  |  - UrgentClearanceQueue.tsx                                             |  |
|  |  - ActionItemsList.tsx                                                  |  |
|  |  - QuickThoughtsCapture.tsx                                             |  |
|  |  - PlanLayoutMatrix.tsx                                                 |  |
|  +-------------------------------------------------------------------------+  |
|                                     |                                         |
|                                     | Tauri IPC Invoke / Events               |
|                                     v                                         |
|  +-------------------------------------------------------------------------+  |
|  |                        Core Engine (Rust Runtime)                       |  |
|  |                                                                         |  |
|  |  +---------------------+  +--------------------+  +------------------+  |  |
|  |  |  Sync Coordinator   |  | Extraction Service |  |  Keyring Service |  |  |
|  |  |  (Delta Polling)    |  | (Local / Bedrock)  |  |  (OS Native)     |  |  |
|  |  +---------------------+  +--------------------+  +------------------+  |  |
|  |             |                       |                                   |  |
|  |             +-----------------------+                                   |  |
|  |                                 |                                       |  |
|  |                                 v                                       |  |
|  |                     [ SQLite + SQLCipher DB ]                           |  |
|  +-------------------------------------------------------------------------+  |
+-------------------------------------------------------------------------------+
         |                              |                           |
         v                              v                           v
+------------------+          +-------------------+       +-------------------+
|  Microsoft Graph |          |     Slack API     |       |   Amazon Bedrock  |
| (Outlook & Teams)|          | (Web / RTM / Sock)|       | (Claude 3.5 Extr) |
+------------------+          +-------------------+       +-------------------+
```

---

## 2. Relational Database Schema (SQLite / SQLCipher)

```sql
-- Accounts Table
CREATE TABLE IF NOT EXISTS accounts (
    id TEXT PRIMARY KEY,
    provider TEXT NOT NULL CHECK(provider IN ('microsoft_365', 'slack')),
    email TEXT NOT NULL,
    display_name TEXT,
    delta_token TEXT,
    created_at INTEGER NOT NULL DEFAULT (strftime('%s', 'now'))
);

-- Ingested Messages Table
CREATE TABLE IF NOT EXISTS messages (
    id TEXT PRIMARY KEY,
    account_id TEXT NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
    source_app TEXT NOT NULL CHECK(source_app IN ('outlook', 'teams', 'slack')),
    channel_or_folder TEXT,
    sender_name TEXT NOT NULL,
    sender_email TEXT,
    subject TEXT,
    snippet TEXT NOT NULL,
    received_at INTEGER NOT NULL,
    is_urgent INTEGER NOT NULL DEFAULT 0,
    urgency_reason TEXT,
    is_cleared INTEGER NOT NULL DEFAULT 0,
    snooze_until INTEGER,
    deep_link TEXT,
    created_at INTEGER NOT NULL DEFAULT (strftime('%s', 'now'))
);

CREATE INDEX IF NOT EXISTS idx_messages_urgency ON messages(is_urgent, is_cleared);

-- Action Items Table
CREATE TABLE IF NOT EXISTS action_items (
    id TEXT PRIMARY KEY,
    source_message_id TEXT REFERENCES messages(id) ON DELETE SET NULL,
    origin_type TEXT NOT NULL CHECK(origin_type IN ('extracted', 'thought')),
    title TEXT NOT NULL,
    notes TEXT,
    due_date INTEGER,
    priority TEXT NOT NULL DEFAULT 'medium' CHECK(priority IN ('urgent', 'high', 'medium', 'low')),
    is_completed INTEGER NOT NULL DEFAULT 0,
    completed_at INTEGER,
    created_at INTEGER NOT NULL DEFAULT (strftime('%s', 'now'))
);

CREATE INDEX IF NOT EXISTS idx_action_items_status ON action_items(is_completed, due_date);
```

---

## 3. Tauri IPC Command Interface

| Rust IPC Command | Arguments | Return Type | Description |
| :--- | :--- | :--- | :--- |
| `get_plan_state` | None | `PlanStateDTO` | Retrieves all active urgent messages, action items, and thoughts. |
| `clear_message` | `message_id: String` | `Result<(), String>` | Marks message as cleared locally and triggers provider read flag. |
| `defer_message` | `message_id: String, until: u64` | `Result<(), String>` | Snoozes urgent message until UNIX timestamp. |
| `create_action_item` | `payload: CreateActionItemDTO`| `ActionItemDTO` | Creates task from thought or manual entry. |
| `toggle_action_item` | `id: String, completed: bool` | `ActionItemDTO` | Checks / unchecks an action item. |
| `start_oauth_flow` | `provider: String` | `AuthResultDTO` | Spawns local HTTP server & opens default browser for OAuth PKCE. |
