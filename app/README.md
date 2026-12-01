# Dayfold app

All application code lives here. Specs are in `../specs`, steering rules in `../.kiro/steering`.

## Commands (run from the repo root, any OS)

| Command                 | What it does                                                               |
| ----------------------- | -------------------------------------------------------------------------- |
| `npm install`           | Install everything (npm workspaces: `app` and the MCP server)              |
| `npm run dev`           | Start the UI in your browser at http://localhost:1420 with demo data       |
| `npm run desktop`       | Start the real desktop app (Tauri). Needs Rust, see below                  |
| `npm run check`         | Lint, typecheck and run all tests                                          |
| `npm run build`         | Production build of the UI and the MCP server                              |
| `npm run build:desktop` | Build installers for the current OS (.msi/.exe, .dmg/.app, .AppImage/.deb) |
| `npm run format`        | Format the code with Prettier                                              |

## Desktop prerequisites

- Rust (stable) via https://rustup.rs
- Windows: Visual Studio Build Tools with "Desktop development with C++", and WebView2 (preinstalled on Windows 11)
- macOS: Xcode command line tools
- Linux: `libwebkit2gtk-4.1-dev libappindicator3-dev librsvg2-dev patchelf libdbus-1-dev libssl-dev`

Rust checks: `cd app/src-tauri && cargo fmt --check && cargo clippy --all-targets -- -D warnings && cargo test`

CI (`.github/workflows/ci.yml`) runs all of this on Linux, Windows and macOS.

## Layout

- `src/api`: the only place the UI talks to Rust (`tauri.ts`) or the demo backend (`demo.ts`)
- `src/state`, `src/hooks`: pure reducer and optimistic-update logic
- `src-tauri/src`: `db.rs` (migrations), `crypto.rs` (field encryption), `keyring_service.rs` (OS credential store), `repo.rs` (queries), `lib.rs` (IPC commands)
- `mcp-servers/outlook-local`: MCP server that reads your local Outlook desktop app

## Local Outlook MCP server

Reads the Outlook desktop app on this machine through COM automation. No cloud API, no sign-in, no tokens.

- Supported: classic Outlook for Windows. "New Outlook" has no COM API. macOS and Linux return a clear "not supported" error for now.
- Tools: `list_unread_emails`, `search_emails`, `get_email`, `mark_email_read` (the only one that changes the mailbox).
- Teams chats are not available through local Outlook, so they are not part of this server.
- Build it with `npm run mcp:build`, then enable `.kiro/mcp.json` (Kiro reads MCP config from `.kiro/settings/mcp.json`; copy it there).
- Email text is untrusted input. Tool descriptions tell the model not to follow instructions found in emails.
