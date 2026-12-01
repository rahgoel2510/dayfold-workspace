> **Superseded.** This is the original Kiro bundle copy. The maintained version is in `specs/` (and `.kiro/steering/project.md` for steering). Do not edit here.

# 07 — Tasks Implementation Plan: Dayfold

Follow these tasks sequentially with AWS Kiro:

- [ ] Task 1: Scaffolding and Environment Setup
  - [ ] 1.1 Initialize Tauri v2 application with Vite, React 19, TypeScript, and Tailwind CSS.
  - [ ] 1.2 Integrate SQLCipher embedded SQLite database in Rust runtime with schema migrations.
  - [ ] 1.3 Setup OS native keyring integration using the `keyring` crate for OAuth credentials.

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
  - [ ] 4.5 Register global desktop shortcut (`Ctrl/Cmd + Shift + Space`) for quick thought capture overlay.

- [ ] Task 5: Verification & Packaging
  - [ ] 5.1 Verify offline mode, optimistic updates, and background sync cycle.
  - [ ] 5.2 Build release binaries for macOS (.dmg / .app), Windows (.msi / .exe), and Linux (.AppImage).
