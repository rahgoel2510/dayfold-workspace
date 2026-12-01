# 02 — Requirements Document: Dayfold

## 1. Executive Summary
Professionals face communication fragmentation across corporate Outlook emails, Teams chats, and Slack workspaces. Important action items get lost in noisy threads. **Dayfold** solves this by unifying inbound streams into a tri-part layout:
1. **Urgent Clearance Queue**
2. **Action Items on Me**
3. **Personal Thoughts & Brain Dump**

---

## 2. Functional Requirements (FR)

### FR-1: Account Onboarding & Authentication
- **FR-1.1**: Support multi-account connection:
  - Microsoft 365 Work/School accounts (delegated OAuth 2.0 PKCE with local loopback callback).
  - Multiple Slack Workspaces (User Token OAuth flow).
- **FR-1.2**: Secure token auto-refresh without user re-authentication.

### FR-2: Urgent Message Clearance Queue
- **FR-2.1**: Ingest incoming unread messages from Outlook Inbox, Teams 1-on-1 chats, Teams channel mentions, and Slack DMs / mentions.
- **FR-2.2**: Score and highlight urgency based on:
  - Explicit high-importance flags (`importance eq 'high'`).
  - Direct mentions (`@user`).
  - Imminent temporal references (e.g. "by EOD", "ASAP", "in 1 hour").
- **FR-2.3**: One-click actions on each message card:
  - **Mark as Cleared / Read**: Acknowledges the item locally and flags the upstream provider.
  - **Defer / Snooze**: Hides from the urgent queue until a specified time (e.g., +2 hours, tomorrow morning).
  - **Convert to Action Item**: Spawns an entry in the "Action Items on Me" column.

### FR-3: Action Items on Me (Commitment Extraction)
- **FR-3.1**: Intelligent background extraction of explicit asks directed at the user from inbound messages.
- **FR-3.2**: Each action item must capture:
  - Title / Task summary.
  - Due date / time (if detected).
  - Source origin (Sender name, app badge, timestamp).
  - Source deep-link (opens native Outlook, Teams, or Slack app directly to the message).
- **FR-3.3**: User control: mark complete, reorder priority, edit title/due-date, or dismiss.

### FR-4: Personal Thoughts & Fast Capture
- **FR-4.1**: Fast-entry input field to capture unstructured thoughts, meeting notes, and self-assigned tasks.
- **FR-4.2**: Global system keyboard shortcut (`Ctrl/Cmd + Shift + Space`) opens a floating quick-capture window from anywhere in the OS.
- **FR-4.3**: Natural language date parser (e.g., "Review sales deck Friday 2pm" automatically sets due date).

---

## 3. Non-Functional Requirements (NFR)
- **NFR-1: Performance**: App launch cold start under 1.5 seconds. UI responsiveness maintained at 60 FPS during background sync.
- **NFR-2: Offline Support**: All existing action items, thoughts, and cached messages must be fully readable, editable, and searchable without an active internet connection.
- **NFR-3: Resource Footprint**: Idle memory consumption under 120 MB RAM; idle CPU usage under 0.5%.
- **NFR-4: Security**: Sensitive local database fields encrypted at rest using AES-256-GCM, with the key held in the OS keyring (replaces SQLCipher; see design.md section 2).

---

## 4. Implementation status (2026-11-28)

| Requirement | Status |
| :--- | :--- |
| FR-1 Multi-account OAuth (M365 PKCE, Slack) | Not built. Local Outlook COM and Teams device-code MCP used instead. |
| FR-2.1 Ingest | Partial: Outlook (local), Teams chats (MCP). No Slack, no channel mentions. |
| FR-2.2 Urgency scoring | Partial: importance + keywords, shown only as a hint. The user decides (see FR-3.1). No VIP boost or numeric score. |
| FR-2.3 Clear / Defer / Convert | Built. Snooze presets 1h/3h/tomorrow. Clear does not mark read upstream. |
| FR-3.1 Extraction | Changed: nothing is extracted automatically. Each mail or chat is shown for the user to mark "waiting on me" (creates the task) or "informational". Rules only give a hint. No Bedrock. |
| FR-3.2 Deep link | Outlook and Teams. |
| FR-3.3 Edit, complete, dismiss, reorder | Built. Reorder is in the Waiting list only (not Week or Projects). |
| FR-4.1 Thoughts | Partial: notes/tasks. No markdown checkbox support. |
| FR-4.2 Global shortcut + floating window | Built (desktop). Hotkey toggles the capture window; see tasks.md 4.5. |
| FR-4.3 Natural-language dates | Built in quick add. |
| NFR-1 to 3 | Unmeasured; Rust never compiled. |
| NFR-4 Encryption | Column-level AES-256-GCM (see design.md section 2). |
