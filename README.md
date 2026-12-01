# Dayfold

**Your whole work day, folded into one calm view.** Dayfold brings Outlook mail, Microsoft Teams chats and Jira issues into one private daily planner. File each item in a click, plan the day, and get reminders for what is overdue or unanswered.

[![CI](https://github.com/rahgoel2510/dayfold-workspace/actions/workflows/ci.yml/badge.svg)](https://github.com/rahgoel2510/dayfold-workspace/actions/workflows/ci.yml)
[![Website](https://github.com/rahgoel2510/dayfold-workspace/actions/workflows/pages.yml/badge.svg)](https://rahgoel2510.github.io/dayfold-workspace/)

**Website:** https://rahgoel2510.github.io/dayfold-workspace/ · **Download:** [latest release](https://github.com/rahgoel2510/dayfold-workspace/releases/latest)

![Dayfold inbox triage](site/img/inbox.webp)

## What it does

- **One inbox** for Outlook email, unread Teams chats and the Jira issues assigned to you.
- **Four clear answers** per item: Need my action, My commitment, Waiting / follow up, For awareness. Select many and file them at once, with Undo.
- **Projects** with colours, created on the fly, for mail, chats, issues and tasks.
- **Smart reminders:** overdue and due-soon tasks, work left untouched, follow-ups nobody answered, with snooze.
- **Day plan:** a waiting list, a schedule you drag tasks onto, priorities and progress.
- **Powered by MCP:** every connection with its health, last sync and capabilities. AI assistants such as Kiro or Claude can use your tools through Dayfold.
- **Private:** mail, chats and issues are triaged on your PC. No Microsoft 365 sign-in, no admin rights. Jira is read-only and its token is stored encrypted for your Windows user.

## Download (Windows 10 and 11)

Each [release](https://github.com/rahgoel2510/dayfold-workspace/releases) has two downloads:

| File | What it is |
| :--- | :--- |
| `Dayfold-portable-windows-x64.zip` | The full app: Outlook, Teams and Jira. Unzip it and run `dayfold.cmd up`. Its own Node runtime is included; no Docker, WSL or admin rights. |
| `Dayfold-Setup .exe / .msi` | The desktop app (Tauri). Reads Outlook. Teams and Jira use the portable build. |

macOS and Linux are planned for a later phase. The code already compiles and passes its tests on both in CI.

## Run from source

Needs Node 22. On Windows, classic Outlook and the new Teams app are what Dayfold reads.

```powershell
npm install
npm start            # builds, then serves http://localhost:3210 (always this port)
```

| Command | What it does |
| :--- | :--- |
| `npm run check` | Lint, typecheck and every unit test |
| `npm run e2e -w @dayfold/app` | Browser end-to-end tests (Playwright) |
| `npm run container` | Builds `container/`: a self-contained folder with its own Node runtime, a `data/` volume and a supervisor (`dayfold up / down / ps / logs`) |
| `npm run app -- start` | Starts Dayfold in the background and opens its own window (`stop`, `status`, `autostart on`, `shortcut`) |
| `npm run desktop` | The Tauri desktop app in development (needs Rust) |

## Repository map

| Path | What is in it |
| :--- | :--- |
| `app/src` | The React app (TypeScript, Tailwind, Vite) |
| `app/src-tauri` | The Tauri / Rust desktop shell |
| `app/server` | The local Fastify server that serves the app and the Outlook, Teams and Jira API on localhost only |
| `app/mcp-servers/outlook-local` | The Outlook, Teams (UI Automation) and Jira readers, and the MCP server |
| `site` | The public website (GitHub Pages) |
| `specs` | Requirements, design, tasks and the test report |
| `.github/workflows` | CI, Windows release build, website deploy |

## Security and privacy

The local server listens on loopback only, checks the Host and Origin of every request and requires a custom header, so another website cannot talk to it. The Jira token never leaves the server and is never returned to the page. See `specs/design.md` for the details.

---

> **Built with Kiro.** The numbered files below are the original spec-driven plan. The maintained, as-built specs are in `specs/` and describe what the app actually does today.

## 🗂️ Sequential File Guide & Workflow

To develop Dayfold systematically with AWS Kiro or standard development workflows, follow each file in this exact numerical sequence:

| Step | File Path | Purpose & Role |
| :--- | :--- | :--- |
| **01** | `01_PROJECT_STEERING.md` (or `.kiro/steering/project.md`) | **Global Steering & Guardrails**: Sets tech stack rules (Tauri v2 + Rust + React + SQLite/SQLCipher), security standards (OS Keyring, zero remote telemetry of message text), and coding conventions. |
| **02** | `02_REQUIREMENTS.md` (or `specs/requirements.md`) | **Functional & Non-Functional Requirements**: Outlines user stories, acceptance criteria, layout definitions (Urgent Queue, Action Items, Quick Thoughts), and offline capabilities. |
| **03** | `03_DESIGN_SYSTEM_ARCHITECTURE.md` (or `specs/design.md`) | **System Architecture & Data Schemas**: Defines IPC protocols between React and Rust, SQLite relational schema, token encryption, and message extraction pipelines. |
| **04** | `04_API_INTEGRATIONS_SPEC.md` | **API Integration Contracts**: Detailed reference for Microsoft Graph (Mail & Teams delta queries, OAuth PKCE loopback) and Slack (Web API & conversations history). |
| **05** | `05_AI_ACTION_EXTRACTION.md` | **Urgency & Action Extraction Engine**: Prompt schemas, structured JSON output formats, and dual-mode execution (local ONNX fallback + Amazon Bedrock Claude). |
| **06** | `06_UI_LAYOUT_SPECS.md` | **UI/UX & Plan Layout Specification**: Component hierarchy, 3-column responsive daily plan grid, keyboard shortcuts (`Ctrl/Cmd + Shift + Space`), and quick-action flows. |
| **07** | `07_TASKS_IMPLEMENTATION_PLAN.md` (or `specs/tasks.md`) | **Implementation Checklist**: Step-by-step sequential tasks for AWS Kiro agents to execute, from scaffolding to deployment. |

---

## 🚀 Getting Started with AWS Kiro

1. **Unzip the Bundle**:
   Extract `dayfold-spec-bundle.zip` into your project root directory.

2. **Kiro Configuration**:
   The `.kiro/steering/project.md` file is automatically detected by AWS Kiro. Ensure your IDE agent context includes:
   - `.kiro/steering/project.md`
   - `specs/requirements.md`
   - `specs/design.md`
   - `specs/tasks.md`

3. **Executing with Kiro**:
   In Kiro's chat / spec execution prompt:
   ```text
   Review specs/requirements.md, specs/design.md, and execute task 1.1 in specs/tasks.md to scaffold the Tauri v2 desktop application.
   ```
   Proceed task by task as outlined in `07_TASKS_IMPLEMENTATION_PLAN.md`.
