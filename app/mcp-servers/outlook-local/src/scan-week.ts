/**
 * CLI: scans Outlook (and Teams when enabled) and writes app/.local/plan.json.
 * Prints counts only, never message text.
 *
 * Usage: npm run plan:scan [-- <days>]
 */
import path from "node:path";
import { PLAN_FILE } from "./paths.js";
import { createBackend } from "./platform.js";
import { runScan } from "./scan.js";
import { readSettings } from "./settings.js";
import { FileTokenStore } from "./dpapi.js";
import { JiraClient } from "./jira.js";
import { JIRA_TOKEN_FILE } from "./paths.js";
import { TeamsDesktop } from "./teamsDesktop.js";

const settings = readSettings();
const days = Math.min(30, Math.max(1, Number(process.argv[2] ?? settings.outlook.syncDays) || 7));
const plan = await runScan(
  createBackend(),
  settings,
  new TeamsDesktop(),
  days,
  new JiraClient(() => settings, new FileTokenStore(JIRA_TOKEN_FILE)),
);

const s = plan.stats;
console.log(
  `Scanned ${s.scanned} emails from the last ${days} days (${s.unread} unread, ${s.read} read).\n` +
    `Plan: ${s.urgent} urgent, ${s.action} need action, ${s.fyi} informational.\n` +
    (s.teams !== undefined ? `Teams: ${s.teams} chats waiting for your reply.\n` : "") +
    (s.teamsError ? `Teams skipped: ${s.teamsError}\n` : "") +
    (s.jira !== undefined ? `Jira: ${s.jira} open issues assigned to you.\n` : "") +
    (s.jiraError ? `Jira skipped: ${s.jiraError}\n` : "") +
    `Saved to ${path.relative(process.cwd(), PLAN_FILE)}`,
);
