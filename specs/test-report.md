# Dayfold test report

Run on Windows 11, 2026-11-30. Linux (WSL 2) and container runs are **pending**: WSL is not installed on this PC (see "Not yet done").

## Result at a glance

| Layer | Tests | Result |
|---|---|---|
| Frontend unit + component + flow (Vitest, jsdom) | 142 in 15 files | pass |
| Outlook/Teams helper (Node test runner) | 12 | pass |
| Rust core (`cargo test`) | 37, 1 ignored (needs the OS keyring) | pass |
| Browser end-to-end (Playwright, Chromium) | 60 (44 desktop viewport, 8 phone viewport, 8 against the local server) | pass |
| Local server (Fastify, node:test) | 29 | pass |
| Accessibility (axe, WCAG 2.1 A/AA) | 7 views | pass after fixes |
| `eslint`, `prettier`, `tsc --strict` | all files | clean |
| `cargo fmt --check`, `cargo clippy --all-targets -D warnings` | debug and release | clean |
| Dev-helper security probes | 10 hostile requests | all rejected |
| Production CSP (taken from `nginx.conf`) | app exercised under it | no violations |

Frontend statement coverage: 79% before this pass, 84% after.

## Coverage by area: happy path and negative path

| Area | Happy | Negative |
|---|---|---|
| Quick-add parsing and dates | weekdays, 12/24 h, midnight, month/year rollover | "Monitor"/"Sunny" are not dates, `13pm`, `25:99`, empty, 250 KB string, emoji, RTL text |
| Ordering | swap, cross-priority, 200 random moves stay consistent | unknown ids, no-ops, NaN/Infinity order values |
| Browser storage | tasks, completion, clear, defer and order survive reload | corrupt JSON, wrong shape, storage full or blocked, `getItem` throwing, returned copies cannot corrupt state |
| Browser vault | create, save, lock, unlock, change password, auto-lock | wrong password, lockout after 5 tries, tampered ciphertext, swapped wrapped key, weak/common/oversize input, locked or not set up, corrupt storage |
| UI (all 7 views) | create, edit, complete, reorder, drag to schedule and back, clear, defer, search palette, shortcuts | markup in titles stays text, empty/whitespace title, load failure with Retry, failed save rolls back, crash screen with Try again, 2,000 tasks, offline, unknown URL, double Enter, Esc, hostile search text |
| Quick capture window | saves with date, priority, estimate | empty, shorthand-only, save failure keeps text, markup |
| Rust core | CRUD, encryption, vault, triage, migrations | SQL-injection text, 501-char titles, bad durations and ids, duplicate ids, unknown/deleted items, wrong key, corrupted row, garbage database file, bad enum values, 13 hostile links, 8 bad Outlook ids, 1 MB triage input |
| Dev helper | settings, sync, Teams | missing header, foreign origin, cross-site form post, non-hex Outlook id, oversize body, invalid JSON, unknown route, `/@fs` file read |
| Accessibility | all views pass axe; keyboard-only tab sweep | focus never lands on an invisible element |

## Bugs found and fixed

| # | Severity | Finding | Fix |
|---|---|---|---|
| 1 | High (performance) | The animated, heavily blurred background used about **92% of a CPU core while idle** in the real desktop app (target 0.5%). | Static gradient background; the always-running button shimmer now runs only on hover. Idle CPU is now 0.83% in the desktop app and 0.3% in the headless probe. |
| 2 | Medium | Pressing Enter twice quickly created **two tasks** (New task dialog); the quick-capture box had the same race. | Submit guard in both. Covered by a browser test. |
| 3 | Medium | `byPriority` returned `NaN` when two tasks had neither a manual order nor a due date, an invalid comparator. | Explicit "missing sorts last" comparison. |
| 4 | Medium (accessibility) | Day timeline used `role="grid"` with no rows (critical), task cards nested a checkbox inside `role="button"`, two buttons had names that did not match their visible text. | Proper `group` roles with a real button for each title; labels now come from visible text. |
| 5 | Medium (accessibility) | Low text contrast on every view (secondary greys, blue buttons and links, amber text). | Darker secondary-grey tokens and blue/amber shades; all 7 views pass axe. |
| 6 | Low | The vault screen still said the vault only runs in the desktop app. | Message now explains the secure-context (WebCrypto) requirement. |

## Measured against the non-functional requirements (release build, Windows)

| Requirement | Target | Measured | Verdict |
|---|---|---|---|
| NFR-1 cold start | under 1.5 s | window visible in about 0.6 s (0.58 s and 0.66 s in two runs) | meets |
| NFR-3 idle CPU | under 0.5% | 0.83% of one core over 30 s (was 92%) | close, not met |
| NFR-3 idle memory | under 120 MB | Dayfold process 37 MB; WebView2 processes bring the total to 391 MB private (662 MB working set, shared pages counted repeatedly) | **not met, and not reachable with WebView2** |

Recommendation: restate NFR-3 as "native process under 60 MB, whole app including WebView2 under 450 MB private". The original wording assumed no Chromium runtime, but Tauri on Windows uses WebView2.

## Local server (added after the first pass)

Two more defects were found and fixed while building it: the first version accepted a plain-text POST (Fastify's default parser) and its static-file cache headers were being overridden. It was also checked live with the real Outlook helper using read-only requests: app shell served with the local marker, settings and Teams status returned, requests without the header or with a foreign Host refused with 403, and port 3210 listening on 127.0.0.1 only. **A real mailbox sync through the new server has not been run**; click Sync in the app to try it.

## Triage change (after the local server)

Mail is no longer turned into tasks automatically. Tests added: 10 for the decision logic, 8 UI flows with real storage and reload, and a browser test of the Inbox, plus the local-server browser tests now check that a second sync neither duplicates nor re-asks. One defect was caught on the way: clearing a card removed the message from the app entirely, so it could not be listed or undone; Clear now files it as informational.

## Open findings (not fixed)

1. **Dependencies (`npm audit`: 9 issues).** 2 critical (`vitest`, `tinypool`) and 3 moderate are test tooling only; `sharp` (high) is used only by the logo script; `zod` (high, memory exhaustion on oversized input) is a runtime dependency of the local MCP helper. All need major-version upgrades, which I did not apply blindly.
2. **Browser vault is weaker than the desktop vault** (PBKDF2, 600k rounds, versus memory-hard Argon2id) and is tied to the browser profile.
3. **Real mail on disk.** `app/.local/plan.json` holds a scan of a real mailbox. It is ignored by git and Docker, but do not zip or share the project folder with it inside.
4. **Build warning.** `@tauri-apps/api/event` is imported both statically and dynamically; harmless but the main bundle is over 500 kB.

## Not yet done

- **Linux via WSL 2.** WSL is not installed. After `wsl --install -d Ubuntu` (admin, reboot) I can run `npm run check`, `npm run e2e` and `cargo test` on Linux.
- **Container image.** `Dockerfile`, `nginx.conf`, `.dockerignore` and `docker-compose.yml` are written and a CI job builds, lints (hadolint) and probes the image, but nothing has been built or run yet: there is no Docker here. Their one testable piece, the CSP, is tested.
- **Firefox and WebKit** were not installed; only Chromium ran.
- **Real services.** Outlook (COM) and Teams were exercised only through fakes and the helper's unit tests.
- **Desktop GUI automation.** Only smoke checks were done (launch, hotkey toggles the capture window, startup, memory, CPU). No WebDriver-driven walkthrough of the desktop UI.
- **Typing and saving in the quick-capture window** was verified in tests but not by hand on the desktop.

## How to re-run

```powershell
npm run check                                  # lint, types, unit tests, helper tests
npm run test:cov -w @dayfold/app               # with coverage
npm run e2e:install -w @dayfold/app            # once: downloads Chromium (~150 MB)
npm run e2e -w @dayfold/app                    # browser tests (builds and serves the app itself)
. $env:USERPROFILE\msvc\msvc-env.ps1           # Rust toolchain for this PC
cd app\src-tauri; cargo fmt --check; cargo clippy --all-targets -- -D warnings; cargo test
docker build --target test .                   # same checks in a container, once Docker or WSL is available
```
