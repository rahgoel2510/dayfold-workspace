> **Superseded.** This is the original Kiro bundle copy. The maintained version is in `specs/` (and `.kiro/steering/project.md` for steering). Do not edit here.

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
- **NFR-4: Security**: Local database encrypted at rest using AES-256 via SQLCipher.
