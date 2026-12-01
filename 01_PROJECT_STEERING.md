> **Superseded.** This is the original Kiro bundle copy. The maintained version is in `specs/` (and `.kiro/steering/project.md` for steering). Do not edit here.

# 01 — Project Steering: Dayfold

## 1. System Identity & Mission
**Dayfold** is a privacy-first, high-performance desktop application aggregating Microsoft Outlook, Teams, and Slack communications into an organized "Plan Format" workspace.

## 2. Core Technical Constraints
- **Application Engine**: Tauri v2 (Rust backend with React 19 + TypeScript frontend). Tauri provides strict OS memory isolation, zero Chromium bloat, and fast startup times (<1.5s).
- **Styling**: Tailwind CSS + shadcn/ui. Clean, distraction-free modern desktop aesthetics with native dark/light theme support.
- **Local Persistence**: Embedded SQLite with SQLCipher (256-bit AES encryption).
- **Credentials & Tokens**: Strict zero-plaintext policy. All OAuth refresh and access tokens must reside in native OS credential managers via the Rust `keyring` crate:
  - macOS: Keychain
  - Windows: Windows Credential Manager
  - Linux: Secret Service / org.freedesktop.secrets
- **Privacy Boundary**: Zero remote transmission or telemetry of message bodies. All indexing and parsing happens locally on-device. When cloud AI extraction is enabled (Amazon Bedrock), only sanitized message snippets are transmitted via TLS 1.3 and never stored remotely.

## 3. Architecture Principles
1. **Delta-Driven Sync**: Never pull full message histories repeatedly. Always persist delta sync tokens (`@odata.deltaLink` in Microsoft Graph and `latest_ts` in Slack) to minimize battery, network, and API quota usage.
2. **IPC Boundary Discipline**: Heavy operations (polling, cryptography, database persistence, network calls) must strictly run in the Rust runtime. The React UI layer only receives pre-formatted DTOs via Tauri IPC invoke handlers.
3. **Optimistic UI Updates**: Clearing an urgent message or checking off an action item must update the UI immediately, syncing state with local SQLite and remote APIs asynchronously.
