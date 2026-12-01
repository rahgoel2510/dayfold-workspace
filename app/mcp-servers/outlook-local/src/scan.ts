import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import type { OutlookBackend } from "./backend.js";
import { PLAN_FILE } from "./paths.js";
import type { DayfoldSettings } from "./settings.js";
import type { JiraClient } from "./jira.js";
import type { TeamsDesktop } from "./teamsDesktop.js";
import { addJiraToPlan, addTeamsToPlan, buildPlan, type LocalPlan } from "./triage.js";

/**
 * Reads Outlook (and the Teams desktop app when enabled and open), triages everything
 * locally and writes app/.local/plan.json. Teams problems never block Outlook.
 */
export async function runScan(
  backend: OutlookBackend,
  settings: DayfoldSettings,
  teams?: Pick<TeamsDesktop, "status" | "pendingChats">,
  days = settings.outlook.syncDays,
  jira?: Pick<JiraClient, "status" | "assigned">,
): Promise<LocalPlan> {
  const emails = await backend.listRecent(days, 1000, 400);
  const plan = buildPlan(emails, days);

  if (teams && settings.teams.enabled) {
    try {
      const status = await teams.status();
      if (status.ready) addTeamsToPlan(plan, await teams.pendingChats(days));
      else plan.stats.teamsError = status.reason ?? "Teams is not ready";
    } catch (e) {
      plan.stats.teamsError = e instanceof Error ? e.message : String(e);
    }
  }

  if (jira && settings.jira.enabled) {
    try {
      const status = await jira.status();
      if (status.ready) addJiraToPlan(plan, await jira.assigned());
      else plan.stats.jiraError = status.reason ?? "Jira is not ready";
    } catch (e) {
      plan.stats.jiraError = e instanceof Error ? e.message : String(e);
    }
  }

  await mkdir(path.dirname(PLAN_FILE), { recursive: true });
  await writeFile(PLAN_FILE, JSON.stringify(plan, null, 2), "utf8");
  return plan;
}
