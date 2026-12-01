# 07 — Tasks Implementation Plan: Dayfold

Follow these tasks sequentially with AWS Kiro:

- [ ] Task 1: Scaffolding and Environment Setup
  - [ ] 1.1 Initialize Tauri v2 application with Vite, React 19, TypeScript, and Tailwind CSS.
    - Done and verified: Vite + React 19 + TS + Tailwind v4 frontend (`npm run build` passes), plan layout components.
    - Written, not compiled: `src-tauri/` (Cargo.toml, tauri.conf.json, capabilities, lib.rs). Still needs Rust, `npx tauri icon <png>` to generate icons, and `npm run tauri dev`.
  - [ ] 1.2 Integrate embedded SQLite database in Rust runtime with schema migrations (column-level AES-256-GCM instead of SQLCipher; see design.md section 2).
    - Written, not compiled: `db.rs`, `crypto.rs` with unit tests. Verify with `cargo test` in `src-tauri/`.
  - [ ] 1.3 Setup OS native keyring integration using the `keyring` crate for OAuth credentials.
    - Written, not compiled: `keyring_service.rs` and IPC commands `store_secret`, `has_secret`, `delete_secret`.

- [ ] Task 1b: Custom M365 MCP server (added; not in the original plan)
  - [x] `app/mcp-servers/outlook-local/`: reads the local classic Outlook desktop app via COM (no Graph, no tokens). Tools `list_unread_emails`, `search_emails`, `get_email`, `mark_email_read`. Build and 3 unit tests pass. Verified against the real local Outlook on Windows (stdio, `list_unread_emails`).
  - [ ] macOS (Outlook AppleScript/JXA) backend. Linux has no local Outlook client. Teams chats are not reachable through local Outlook.
  - Note: the earlier Graph-based `m365` server was removed in favour of the local one. Graph access returns in Task 2.2.

- [ ] Task 1c: Project structure and tooling (added)
  - [x] All app code moved to `app/`; npm workspaces at the root; `npm run dev`, `npm run desktop`, `npm run check`, `npm run build`, `npm run build:desktop`.
  - [x] ESLint, Prettier, TypeScript strict mode, Vitest (9 frontend tests passing), error boundary, theme toggle, optimistic updates with rollback.
  - [x] CI workflow for Linux, Windows and macOS (`.github/workflows/ci.yml`). Not yet run on GitHub.
  - [ ] Verify Rust: `cargo fmt --check`, `cargo clippy --all-targets -- -D warnings`, `cargo test` in `app/src-tauri` (written: repo layer with 6 tests, crypto 2, db 2, keyring key validation 2; none compiled yet).

- [ ] Task 1d: Planner UX revamp and secret vault (added)
  - [x] Bordio-style desktop layout: sidebar, Today (waiting list, drag-to-schedule timeline with move/resize, urgent rail), Week board, Inbox triage, task detail drawer, Ctrl+K command palette, keyboard shortcuts (N/T/W/I/V/L). 23 frontend tests pass.
  - [x] Rust: Outlook sync into the encrypted DB (shared PowerShell script, triage ported to Rust), task scheduling fields, soft delete, migration 2.
  - [x] Rust vault: Argon2id master key wrapping a random AES-256-GCM data key, 60s auto-lock with `vault-locked` event, unlock back-off, debug-only `admin`/`admin` seed with a warning banner, change-credentials flow. Desktop only.
  - [x] Rust verified 2026-11-28 with a portable, no-admin MSVC toolchain (`%USERPROFILE%msvc`, loaded via `. msvc-env.ps1`): `cargo test` 20 passed (1 keyring test ignored), `cargo fmt --check` and `cargo clippy --all-targets -- -D warnings` clean, `npm run desktop` builds and launches.
  - [ ] Still to do: manual walkthrough of the desktop UI, NFR-1/3 measurements, keyring round-trip test (ignored by default).


- [ ] Task 1e: Spec reconciliation and quick-add gaps (2026-11-28)
  - [x] Root `01/02/03/07` bundle copies marked superseded; `specs/` is the source of truth. As-built sections added to `design.md` and `requirements.md`.
  - [x] Natural-language due dates in quick add (`parseWhen`), snooze presets (1h / 3h / tomorrow 9 AM). 47 frontend tests pass.
  - [x] Browser build now persists plans (localStorage) and has a WebCrypto vault (PBKDF2 + AES-GCM) in place of the desktop-only message. 53 frontend tests pass.
  - [x] Debug vault seed gated 2026-11-28: debug builds only, opt-in via `DAYFOLD_TEST_VAULT=1`, compiled out of release, empty test vault purged on release start (21 Rust tests pass).
  - [x] Priority reorder 2026-11-28: waiting list ▲/▼ buttons and Alt+↑/↓; new nullable `action_items.sort_order` (migration 3); crossing a priority group changes the task's priority. 21 Rust and 58 frontend tests pass.
  - [x] Full test pass 2026-11-30 (see `specs/test-report.md`): 124 frontend, 12 helper, 37 Rust, 51 browser end-to-end tests; 6 bugs fixed (idle CPU 92% -> 0.8%, duplicate tasks on double Enter, comparator NaN, accessibility). Dockerfile, nginx.conf and CI jobs added but not yet built (no Docker/WSL on this PC).
  - [x] Local server 2026-11-30: new `app/server` (Fastify, `127.0.0.1:3210`) serves the built app and the Outlook-COM and Teams helper API, so Outlook and Teams sync works from a normal browser tab without `npm run dev`, WSL or Docker. Start with `npm start`. Fixed port 3210 that replaces a leftover Dayfold automatically. 29 server tests, 8 browser tests against it.
  - [x] You triage the mail 2026-11-30: sync no longer makes tasks on its own. Every email and Teams chat waits in Inbox > "Needs your call" until you pick **Need my action** (becomes a task) or **Informational** (filed away, no task); **Ask me again** undoes it. Only automated or bulk mail is filed without asking, and says so. The count and time-estimate headers ("39 shown · 19h 30m estimated") were replaced with plain task counts. Works in the browser and desktop builds (decisions are stored in the browser; Rust now also lists action-category mail).
  - [x] Runs without a terminal 2026-11-30: `Dayfold.cmd` / `npm run app -- start|stop|status|autostart on|off|shortcut`. Tested live (hidden start, idempotent start, stop, autostart and shortcut creation in a temp folder, launching the shortcut command).
  - [ ] Not done: VIP/score, custom snooze
- [ ] Task 1e: Deep links, Teams replies, Settings & MCP (added)
  - [x] Every synced Outlook item opens the real item in classic Outlook (COM `Display`), from Inbox, urgent rail, task details, task table and Shift+Enter in search. MCP tool `open_email`.
  - [x] Manual sync is always available (sidebar, profile menu, Inbox, Settings, Ctrl+K) with an animated progress card; auto-sync interval and range are configurable (0 = manual only).
  - [x] Teams: chats whose latest message is from someone else become planner tasks with "Open in Teams" links; tasks auto-complete once you reply. Microsoft Graph, device-code sign-in, Chat.Read/User.Read, refresh token encrypted with Windows DPAPI. Needs an Entra app client ID.
  - [x] Settings under the user profile: profile, Outlook, Teams, MCP servers (tool toggles, live connection test, Kiro config to copy).
  - [ ] Desktop (Rust) port of Teams sync and MCP management. Desktop has `open_in_outlook` and `open_external` written but not compiled.
  - [ ] Verify Teams against a real tenant (needs a client ID and, possibly, admin consent).

- [ ] Task 2: Provider Connectors & Authentication
  - [ ] 2.1 Implement local HTTP loopback server in Rust for OAuth PKCE callback handling.
  - [ ] 2.2 Configure Microsoft 365 Entra ID public client authentication and token refresh.
  - [ ] 2.3 Configure Slack OAuth flow and secure token persistence.
  - [ ] 2.4 Implement Outlook Mail delta query polling service in Rust.
  - [ ] 2.5 Implement Teams chat preview and mention polling in Rust.
  - [ ] 2.6 Implement Slack conversation history polling in Rust.

- [ ] Task 3: Urgency & Action Item Extraction
  - [ ] 3.1 Setup Bedrock runtime client with Claude 3.5 Sonnet for structured JSON extraction.
  - [ ] 3.2 Build rule-based offline heuristic parser for urgent keywords and deadlines.
  - [ ] 3.3 Link extracted action items to messages with source deep-links.

- [ ] Task 4: User Interface & Plan Layout
  - [ ] 4.1 Create responsive 3-column layout (Urgent Clearance, Action Items on Me, Quick Thoughts).
  - [ ] 4.2 Build Urgent Clearance message card component with Clear, Defer, and Convert actions.
  - [ ] 4.3 Build Action Items list with status toggles, priority badges, and inline editing.
  - [ ] 4.4 Build Quick Thoughts fast-entry component with natural language date parsing.
  - [x] 4.5 Register global desktop shortcut (`Ctrl/Cmd + Shift + Space`) for quick thought capture overlay. Built 2026-11-28: `tauri-plugin-global-shortcut`, hidden always-on-top `capture` window (`?capture=1` -> `QuickCapture.tsx`), `finish_capture` command, `plan-changed` event refreshes the main window. Hotkey show/hide verified by synthetic keypress; typing and saving in the box not yet tested by hand. macOS/Linux untested.

- [ ] Task 5: Verification & Packaging
  - [ ] 5.1 Verify offline mode, optimistic updates, and background sync cycle.
  - [ ] 5.2 Build release binaries for macOS (.dmg / .app), Windows (.msi / .exe), and Linux (.AppImage).
