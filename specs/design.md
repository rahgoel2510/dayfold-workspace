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
|  |                     [ SQLite DB, encrypted text fields ]                |  |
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

## 2. Relational Database Schema (SQLite, column-level encryption)

**Encryption (revised from SQLCipher):** the app uses standard `rusqlite` (bundled SQLite). SQLCipher was dropped because building it on Windows needs Perl, NASM and a vendored OpenSSL build. Instead, free-text columns (`sender_name`, `sender_email`, `subject`, `snippet`, `title`, `notes`) are stored as base64(nonce || AES-256-GCM ciphertext) via `src-tauri/src/crypto.rs`. The 256-bit key is generated on first run and kept in the OS keyring (`keyring_service.rs`). Ids, timestamps, flags, enums and `delta_token` stay in plaintext so indexes and filters work. Trade-off: table structure, row counts and timestamps are visible to anyone who can read the DB file. Encrypted columns cannot be searched in SQL. Whole-file encryption can be added later by enabling BitLocker or similar at the OS level, or by returning to SQLCipher.

Migrations are versioned with `PRAGMA user_version` (see `src-tauri/src/db.rs`).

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

---

## 4. As-built deviations (reconciled 2026-11-28)

The shipped app differs from the sections above. These are the decisions in effect:

- **Layout (supersedes the 3-column board in `06`)**: a Bordio-style planner. Views: Today (waiting list, drag-to-schedule day timeline, urgent rail), Week, Inbox triage, Tasks, Notes, Projects, Reports, Vault, Settings. Ctrl+K palette; shortcuts N/T/W/I/V/L. Urgent Clearance is the right rail on Today; "Action Items on Me" are tasks; "Thoughts" are tasks with `origin_type = 'thought'`. Open decision: keep this, or add the 3-column "Plan" view as an extra view.
- **Ingestion (supersedes Graph delta polling for now)**: Outlook is read from the local classic Outlook desktop app via COM/PowerShell (`src-tauri/src/outlook.rs`, shared script with `app/mcp-servers/outlook-local`). No tokens. Windows only. Teams chats come from the `outlook-local` MCP server through Microsoft Graph (`Chat.Read`, device-code sign-in, refresh token protected by DPAPI). Slack is not implemented. Graph PKCE in Rust and Slack remain Task 2.
- **Triage**: rule-based only (`triage.rs`): categories, urgency from importance/keywords, due-date extraction, automated-sender filter. No LLM yet (Task 3.1), no VIP boost.
- **Schema additions** (migrations 2+): `action_items.scheduled_start`, `duration_minutes`, `is_deleted`, `sort_order` (hand order inside a priority group, migration 3); `messages.category`, `is_read`; `kv`; `vault_meta`, `vault_entries`.
- **Secret vault (not in the original spec)**: Argon2id master key wraps a random AES-256-GCM data key. 60 s auto-lock emits `vault-locked`. Unlock back-off. A throwaway `admin`/`admin` vault exists only in debug builds and only when `DAYFOLD_TEST_VAULT=1` is set (compiled out of release builds). Release builds delete an empty test vault at startup so the user must choose real credentials. Change-credentials flow. Desktop only.
- **Quick add**: `parseQuickAdd` handles `!priority`, `30m`/`1h` estimates and natural-language due dates (`Friday 2pm`, `tomorrow`, `at 5pm`) via `parseWhen` in `app/src/lib/schedule.ts`.
- **Snooze**: Urgent panel offers +1 hour, +3 hours, Tomorrow 9 AM. Custom time is not built.

## 5. Local server (added 2026-11-30)

`app/server` (Fastify) is how the browser build gets at Outlook and Teams without the desktop app, Docker or WSL.

- **What it is:** one Node process on this PC. `npm start` builds everything and serves the web app plus the helper API from `http://localhost:3210` (`DAYFOLD_PORT` changes the port). The API is the former Vite dev-only helper at `/__dayfold/*`: sync, open in Outlook, settings, Teams sign-in, MCP info and test.
- **Data sources:** Outlook through the local classic Outlook app (COM, Windows only) and Teams through Microsoft Graph with device-code sign-in; the refresh token is protected with Windows DPAPI. Both reuse `app/mcp-servers/outlook-local`. No new cloud service is involved.
- **Where data lives:** tasks, edits and snoozes stay in the browser (localStorage), as before. The server keeps only settings and the encrypted Teams token under `app/.local`. A page served by the server starts empty instead of with demo data.
- **How the page knows:** the server adds `<meta name="dayfold-local">` to index.html. Without it (a static copy of the app) Sync is off.
- **Guards, all tested:** listens on 127.0.0.1 only; Host must be `localhost`, `127.0.0.1` or `[::1]` on its own port (blocks DNS rebinding); API calls need the `X-Dayfold` header and any Origin must be the server's own; JSON bodies only, 64 KB maximum; one scan at a time; strict CSP identical to `nginx.conf`.
- **One fixed port:** always 3210, so the address and the browser's saved data never change. If the port is taken, a leftover Dayfold server is found (it answers `/healthz` with `X-Dayfold-Server: 1`) and stopped, then the new one starts. Any other program is left running and named in the error unless you pass `--force`, so a database or another app is never killed by surprise. Covered by tests with real child processes and checked live.
- **Not in scope yet:** Slack, Bedrock extraction, multi-user. These would need a different design (OAuth redirect URLs, secret storage); see section 4 of the requirements status.
- **Limit:** any program already running as you on this PC can call the API, the same as it could read Outlook directly.

## 6. User-driven triage (added 2026-11-30)

The scan classifies mail with keyword rules, but those rules no longer decide anything.

- **Queue:** every message (urgent, action, informational, Teams chat) appears once in Inbox under "Needs your call".
- **Answers:** "Waiting on me" shows the task the scan made for that message, or makes one; "Informational" files the message and keeps its task hidden. "Ask me again" removes the answer. Clearing a card on the urgent rail counts as "informational".
- **Hidden until asked:** tasks whose id starts with `task:` and that point at a message (the ones the scan creates) are filtered out of every task list, the timeline, reports and search until the mail is marked "waiting on me". Tasks you create yourself are never hidden.
- **One exception:** mail whose reason is "Automated or bulk mail" (newsletters, no-reply senders) is filed as informational without asking, labelled "Filed automatically as bulk mail", and can be overruled with one click.
- **Storage:** the answers are kept in the browser (`dayfold.triage.v1` in localStorage), so the same logic serves the browser, local-server and desktop builds. Sync does not touch them; a message keeps its answer on later syncs.
- **Headers:** counts are plain ("39 tasks"). The old total of default 30-minute estimates was removed because it only multiplied a made-up number.

## 7. Running it day to day, without Docker or WSL (added 2026-11-30)

`scripts/dayfold.mjs` (also `Dayfold.cmd` and `npm run app -- <command>`) manages the local server as a normal background program for the current user:

- **start** builds on first use, starts the server with no console window (output goes to `app/.local/server.log`), waits until it answers, and opens it in an Edge app window (or the default browser). Starting twice is harmless.
- **stop** ends the server, but only if the program on the port really is Dayfold.
- **autostart on/off** adds or removes one shortcut in the user's Startup folder (no admin, no registry, no service). It starts the server minimised at sign-in without opening a window.
- **shortcut** adds a desktop icon.
- Everything runs as the signed-in user, which Outlook automation needs. A Windows service would not work for that, and would need admin rights anyway.

### 7.1 Container-style bundle (added 2026-11-30)

`npm run container` (`scripts/container.mjs`) builds `container/`, a replica of a Docker container that needs no Docker, WSL or admin rights:

| Docker idea | Here |
|---|---|
| Image | `runtime/node.exe` plus `app/` (built web app, server, Outlook helper) and production `node_modules`. Replaced on every rebuild. |
| Volume | `data/` (mail cache, settings, Teams sign-in), set through `DAYFOLD_DATA_DIR`. Kept across rebuilds. |
| Env file | `dayfold.env`: port, restart policy, memory limit, health interval. Kept across rebuilds. |
| Entrypoint, restart policy | `supervisor.mjs`: restarts on crash with backoff (1s to 30s), `unless-stopped`, `on-failure` or `no`. |
| Healthcheck | Polls `/healthz` for the Dayfold header every 15s; three failures restart the server. |
| Resource limit | Restarts the server above `DAYFOLD_MEMORY_LIMIT_MB` (default 512) and caps the Node heap. |
| Clean environment | The server gets only an allow-list of variables (the user profile Outlook needs) plus the env file. |
| `docker` CLI | `dayfold up / down / restart / ps / logs [-f] [-n N] / enable / disable`. |
| `docker logs` | `logs/dayfold.log`, timestamped, rotated at 2 MB (3 files kept). |

Not isolated like a real container: it shares the PC's processes, network and files, and runs as the signed-in user, which Outlook COM requires. Verified: up, ps, crash then automatic restart, real Outlook sync with data written to the volume, down.

### 7.2 Four triage categories (added 2026-12-01)

Every email and Teams chat is filed by the user into one of four categories (`Decision` in `app/src/lib/triage.ts`):

| Category | Meaning | Makes a task |
|---|---|---|
| Need my action | I must do something now or soon | yes ("Reply to: ...") |
| My commitment | Work I own and have promised or am progressing | yes ("Deliver: ...") |
| Waiting / follow up | I have acted and am waiting, or must check back | no |
| For awareness | No action; keep for information | no |

Unfiled mail waits under "Needs your call". Bulk mail is pre-filed as For awareness. Answers saved by earlier versions as "mine" load as Need my action. Not built yet: follow-up reminders for Waiting items, "Completed today", Teams @mentions and sent-mail promises as commitments, and learning from corrections.

### 7.3 "Powered by MCP" header panel (added 2026-12-01)

A pill in the top bar of every view (`components/shell/McpPanel.tsx`) shows one coloured dot per connected system and opens a panel with, for each system: status (Connected, Problem, Disconnected, Waiting for first sync), a plain-language detail, the last sync time, its capabilities and a Connect / Disconnect button. It also has "Run a live check" (starts the MCP server and lists its tools) and "Manage in Settings".

- Health comes from `GET /__dayfold/mcp/status`. The helper remembers the outcome of the last sync for Outlook and Teams, so the status reflects what really happened, not just a setting. It refreshes after every sync and every 30 seconds while the panel is open.
- Connect / Disconnect switches the `mcp.outlook` / `mcp.teams` setting, which is whether that system's tools are offered to AI assistants. Teams sign-in itself stays in Settings.
- Without the local server (desktop or plain browser build) the panel says so and disables the live check.
- Not built: Jira and other systems (each would be one more connection entry), per-system sync, and health that survives a server restart.

### 7.4 Bulk triage and projects (added 2026-12-01)

- **Bulk triage:** every Inbox row has a checkbox, and "Select all" picks the whole list. A toolbar then files all selected items as Need my action, My commitment, Waiting / follow up or For awareness, or adds them to a project. Each bulk action shows "Filed N as ..." with **Undo**, which restores the earlier answers, removes the tasks the action made and clears the project.
- **Projects** (`lib/projects.ts`): the user's own groups with a name and one of eight colours. They can be created anywhere a project is chosen ("+ New project" in the Inbox toolbar and the task details) or on the Projects page. Mail and tasks are assigned by id. A task follows its source mail's project unless it has its own. Duplicate names (any case) return the existing project; deleting a project keeps its tasks. Stored in this browser (`dayfold.projects.v1`) and checked on load.
- The Projects page shows one card per project (colour, open and done counts, progress, time left, first five open tasks) plus "No project".

### 7.5 Smart reminders (added 2026-12-01)

`lib/reminders.ts` works out reminders from what is on screen, and a **Reminders** button in the top bar shows them with a count:

| Kind | When |
|---|---|
| Overdue | A task is past its due date |
| Due soon | A task is due within 24 hours |
| Follow up | Mail filed as Waiting / follow up has had no answer for 2 days |
| Still pending | Mail filed as Need my action or My commitment, with no due date or plan, is 2 days old |

Each reminder has Open, Done (tasks) or Got a reply (follow-ups, which files the mail as For awareness), and Snooze for 1 hour or until 8:00 tomorrow. Snoozes are kept across reloads. Limits: follow-ups count from when the mail arrived, not from when it was filed, and nothing checks the mailbox for a reply, so "Got a reply" is the user's call.

### 7.6 Teams through the Teams desktop app, with no sign-in (changed 2026-12-01)

Microsoft 365 / Graph sign-in is gone (device code, client id, tenant, DPAPI token). `teamsDesktop.ts` reads the chat list of the Teams app on this PC with Windows UI Automation, driven by `scripts/teams-ui.ps1`. Values go in through environment variables, never into the script.

- A chat is "waiting on you" when its entry reads **Unread**, is not muted and is not a meeting chat. Titles, unread state and times come from the entry's accessible name (for example `Unread Chat Lee, Sam (IN) Away 1:03 PM`). Presence words are stripped.
- Limits: it sees who has unread messages and when, **not** what they say. The Teams window must be open on the Chat tab, not minimised to the tray. New Teams only; it needs no admin rights or tenant consent.
- "Open in Teams" selects the chat in the Teams window (`POST /__dayfold/teams/open`).
- The MCP tools `teams_status` and `teams_pending_replies` use the same reader. In the "Powered by MCP" panel, Teams reads "Disconnected" with the reason (not running, window closed, wrong tab) until it can be read.
- Checked on a real Teams window: all 38 chat entries parsed; none unread at the time.

### 7.7 Jira (added 2026-12-01)

Open Jira issues assigned to the user arrive in the Inbox like mail and Teams chats: each waits to be filed (Need my action, My commitment, Waiting / follow up, For awareness), can be bulk-filed, put in a project, and reminded about. Read-only: Dayfold never changes anything in Jira.

- **Connection** (`jira.ts`): Jira Cloud uses the address, the user's email and an API token (Basic auth, REST v3 `search/jql`). Jira Server / Data Center uses the address and a personal access token with the email left empty (Bearer, REST v2 `search`). The query is fixed: `assignee = currentUser() AND statusCategory != Done ORDER BY updated DESC`, at most 50 issues.
- **The token** is typed into Settings > Jira, sent to the local server, and stored encrypted with Windows DPAPI for the current user (`jira-token.bin` in the data folder). It is never in `settings.json`, never returned to the page, never logged, and never in an error message. It is only sent to the saved address.
- **The address** must be https, with no user name, password, query or fragment (`jiraUrl.ts`). Redirects are refused, so the token cannot be forwarded elsewhere. Requests time out after 20 seconds, and replies over 4 MB are refused.
- **Mapping:** the issue key and summary become the item and task title (for example `ACME-1: Fix login`). Jira priority maps to Dayfold priority (Highest and Blocker: urgent; High and Critical: high; Low and Minor: low). The due date becomes the task due date, due at the end of that day. Urgent issues also appear on the urgent rail. Only keys that look like `ABC-123` are accepted, because the key becomes part of the link. "Open in Jira" opens `<address>/browse/<key>`; the page only opens Teams chats and Jira issue links.
- **Health:** the "Powered by MCP" panel lists Jira as a third connection with the last sync result. MCP tools `jira_status` and `jira_my_issues` are offered when Jira is connected.
- **Not built:** Jira projects or boards as Dayfold projects, a custom JQL filter, comments, and transitions. Mentions and watched issues are not read.
