import type { EmailSummary } from "./backend.js";
import { jiraPriority, type JiraIssue } from "./jira.js";

/**
 * Offline rule-based triage (specs Task 3.2). Runs entirely on this machine:
 * nothing is sent to any service. Every email lands in exactly one bucket.
 */
export type Category = "urgent" | "action" | "fyi";
export type Priority = "urgent" | "high" | "medium" | "low";

export interface Triage {
  category: Category;
  priority: Priority;
  reason: string;
  /** Unix seconds */
  dueDate?: number;
}

const URGENT =
  /\b(urgent|asap|immediately|critical|blocker|blocked|escalat\w*|eod|end of day|cob|close of business|deadline|overdue|past due|time[- ]sensitive|action required|need(?:s|ed)? (?:your )?(?:approval|response|decision))\b/i;
const ACTION =
  /\b(please (?:review|confirm|approve|send|provide|update|reply|respond|sign|complete|share|check|let)|can you|could you|would you|need you to|let me know|action item|follow[- ]?up|reminder|due|rsvp|awaiting|waiting (?:on|for) you|your (?:input|feedback|approval|review)|to-?do)\b/i;
const AUTOMATED_SENDER =
  /(no-?reply|do-?not-?reply|notifications?@|newsletter|mailer-daemon|updates?@|alerts?@|digest|bounce|@.*\.(?:mailchimp|sendgrid)\.)/i;
const AUTOMATED_SUBJECT =
  /\b(unsubscribe|newsletter|digest|webinar|automatic reply|out of office|your order|receipt|weekly summary)\b/i;

const WEEKDAYS = ["sunday", "monday", "tuesday", "wednesday", "thursday", "friday", "saturday"];

export const cleanSubject = (s: string) =>
  s.replace(/^\s*((re|fw|fwd)\s*:\s*)+/i, "").trim() || "(no subject)";

function atFivePm(d: Date): number {
  const x = new Date(d);
  x.setHours(17, 0, 0, 0);
  return Math.floor(x.getTime() / 1000);
}

/** Finds phrases like "today", "by EOD", "tomorrow", "by Friday". */
export function extractDue(text: string, now: Date): number | undefined {
  const t = text.toLowerCase();
  if (/\b(today|tonight|eod|end of day|cob|close of business)\b/.test(t)) return atFivePm(now);
  if (/\btomorrow\b/.test(t)) return atFivePm(new Date(now.getTime() + 86_400_000));
  const m = t.match(
    new RegExp(`\\b(?:by|on|before|until)\\s+(?:next\\s+)?(${WEEKDAYS.join("|")})\\b`),
  );
  if (m) {
    const target = WEEKDAYS.indexOf(m[1]!);
    let delta = (target - now.getDay() + 7) % 7;
    if (delta === 0) delta = 7;
    return atFivePm(new Date(now.getTime() + delta * 86_400_000));
  }
  return undefined;
}

export function triageEmail(e: EmailSummary, now: Date = new Date()): Triage {
  const subject = e.subject ?? "";
  const text = `${subject}\n${e.preview ?? ""}`;
  const automated = AUTOMATED_SENDER.test(e.senderEmail ?? "") || AUTOMATED_SUBJECT.test(subject);
  const dueDate = extractDue(text, now);

  if (automated) return { category: "fyi", priority: "low", reason: "Automated or bulk mail" };

  if (e.importance === 2)
    return { category: "urgent", priority: "urgent", reason: "Marked high importance", dueDate };
  if (URGENT.test(text))
    return { category: "urgent", priority: "urgent", reason: "Urgent wording", dueDate };
  if (e.flagged)
    return { category: "action", priority: "high", reason: "Flagged in Outlook", dueDate };
  if (ACTION.test(text)) {
    return {
      category: "action",
      priority: dueDate ? "high" : "medium",
      reason: "Asks for something from you",
      dueDate,
    };
  }
  if (/\?\s*($|\n)/.test(subject) || /\?/.test((e.preview ?? "").slice(0, 300))) {
    return { category: "action", priority: "medium", reason: "Contains a question", dueDate };
  }
  return { category: "fyi", priority: "low", reason: "Informational" };
}

// ---- plan building ----------------------------------------------------------

export interface PlanMessage {
  id: string;
  sourceApp: "outlook" | "teams" | "jira";
  channelOrFolder: string;
  /** Link that opens the item in its source app (Teams). Outlook items open by id. */
  deepLink?: string;
  senderName: string;
  subject: string;
  snippet: string;
  receivedAt: number;
  urgencyReason?: string;
  isRead: boolean;
}

export interface PlanItem {
  id: string;
  sourceMessageId: string;
  originType: "extracted";
  title: string;
  dueDate?: number;
  priority: Priority;
  isCompleted: false;
}

export interface PlanStats {
  scanned: number;
  unread: number;
  read: number;
  urgent: number;
  action: number;
  fyi: number;
  days: number;
  since: number;
  generatedAt: number;
  /** Teams chats waiting for your reply. */
  teams?: number;
  /** Set when Teams was enabled but could not be read. */
  teamsError?: string;
  /** Open Jira issues assigned to you. */
  jira?: number;
  /** Set when Jira was enabled but could not be read. */
  jiraError?: string;
}

export interface LocalPlan {
  urgentMessages: PlanMessage[];
  actionItems: PlanItem[];
  fyiMessages: PlanMessage[];
  /** Mail the rules think asks something of you. Listed so the app can ask you to decide. */
  actionMessages: PlanMessage[];
  teamsPending: PlanMessage[];
  /** Open Jira issues assigned to you. */
  jiraPending: PlanMessage[];
  thoughts: [];
  stats: PlanStats;
}

export interface TeamsPendingInput {
  chatId: string;
  topic: string;
  senderName: string;
  text: string;
  createdAt: string;
  webUrl: string;
  mentionsMe: boolean;
  importance: string;
  unread: boolean;
}

/**
 * Every Teams chat waiting on you becomes a planner task (never FYI: someone is
 * waiting for an answer). Mentions and urgent wording raise the priority.
 */
export function addTeamsToPlan(
  plan: LocalPlan,
  items: TeamsPendingInput[],
  now: Date = new Date(),
): LocalPlan {
  for (const c of items) {
    const t = triageEmail(
      {
        entryId: c.chatId,
        subject: c.topic,
        senderName: c.senderName,
        senderEmail: "",
        receivedAt: c.createdAt,
        unread: c.unread,
        importance: c.importance === "urgent" || c.importance === "high" ? 2 : 1,
        hasAttachments: false,
        flagged: false,
        preview: c.text,
      },
      now,
    );
    const urgent = t.category === "urgent";
    const reason = urgent ? t.reason : c.mentionsMe ? "Mentioned you" : "Waiting for your reply";
    const priority: Priority = urgent
      ? "urgent"
      : c.mentionsMe
        ? "high"
        : t.priority === "low"
          ? "medium"
          : t.priority;
    const id = `teams:${c.chatId}`;
    const name = c.topic || c.senderName;
    const msg: PlanMessage = {
      id,
      sourceApp: "teams",
      channelOrFolder: c.topic || "Chat",
      deepLink: c.webUrl || undefined,
      senderName: c.senderName,
      subject: name,
      snippet: c.text.slice(0, 200),
      receivedAt: toUnix(c.createdAt),
      urgencyReason: reason,
      isRead: !c.unread,
    };
    plan.teamsPending.push(msg);
    if (urgent) plan.urgentMessages.push(msg);
    plan.actionItems.push({
      id: `task:${id}`,
      sourceMessageId: id,
      originType: "extracted",
      title: `Reply in Teams: ${name}`,
      dueDate: t.dueDate,
      priority,
      isCompleted: false,
    });
  }
  const byNewest = (a: PlanMessage, b: PlanMessage) => b.receivedAt - a.receivedAt;
  plan.urgentMessages.sort(byNewest);
  plan.teamsPending.sort(byNewest);
  plan.stats.teams = items.length;
  return plan;
}

const toUnix = (iso: string) => Math.floor(new Date(iso).getTime() / 1000);

/** End of the due day in local time, so a task due today is not overdue until the day is over. */
const endOfDay = (ymd: string) => {
  const [y, m, d] = ymd.split("-").map(Number);
  return Math.floor(new Date(y!, m! - 1, d!, 23, 59, 0).getTime() / 1000);
};

/**
 * Every open Jira issue assigned to you waits in the inbox to be filed, like mail and Teams chats.
 * Its priority and due date come from Jira. Nothing becomes a task you see until you say so.
 */
export function addJiraToPlan(plan: LocalPlan, issues: JiraIssue[]): LocalPlan {
  for (const i of issues) {
    const id = `jira:${i.key}`;
    const priority = jiraPriority(i.priority);
    const dueDate = i.dueDate ? endOfDay(i.dueDate) : undefined;
    const subject = `${i.key}: ${i.summary}`;
    const msg: PlanMessage = {
      id,
      sourceApp: "jira",
      channelOrFolder: i.status,
      deepLink: i.url,
      senderName: i.key,
      subject,
      snippet: `${i.issueType} · ${i.status}${i.priority ? ` · ${i.priority}` : ""}`,
      receivedAt: toUnix(i.updated),
      urgencyReason:
        priority === "urgent" || priority === "high"
          ? `${i.priority} priority in Jira`
          : dueDate
            ? "Has a due date"
            : "Assigned to you",
      isRead: false,
    };
    plan.jiraPending.push(msg);
    if (priority === "urgent") plan.urgentMessages.push(msg);
    plan.actionItems.push({
      id: `task:${id}`,
      sourceMessageId: id,
      originType: "extracted",
      title: subject,
      dueDate,
      priority,
      isCompleted: false,
    });
  }
  const byNewest = (a: PlanMessage, b: PlanMessage) => b.receivedAt - a.receivedAt;
  plan.urgentMessages.sort(byNewest);
  plan.jiraPending.sort(byNewest);
  plan.stats.jira = issues.length;
  return plan;
}

export function buildPlan(emails: EmailSummary[], days: number, now: Date = new Date()): LocalPlan {
  const urgentMessages: PlanMessage[] = [];
  const fyiMessages: PlanMessage[] = [];
  const actionMessages: PlanMessage[] = [];
  const actionItems: PlanItem[] = [];
  const stats: PlanStats = {
    scanned: emails.length,
    unread: emails.filter((e) => e.unread).length,
    read: emails.filter((e) => !e.unread).length,
    urgent: 0,
    action: 0,
    fyi: 0,
    days,
    since: Math.floor(now.getTime() / 1000) - days * 86_400,
    generatedAt: Math.floor(now.getTime() / 1000),
  };

  for (const e of emails) {
    const t = triageEmail(e, now);
    const msg: PlanMessage = {
      id: e.entryId,
      sourceApp: "outlook",
      channelOrFolder: "Inbox",
      senderName: e.senderName || e.senderEmail || "Unknown",
      subject: cleanSubject(e.subject ?? ""),
      snippet: (e.preview ?? "").slice(0, 200),
      receivedAt: toUnix(e.receivedAt),
      urgencyReason: t.reason,
      isRead: !e.unread,
    };
    stats[t.category] += 1;

    if (t.category === "fyi") {
      fyiMessages.push(msg);
      continue;
    }
    if (t.category === "urgent") urgentMessages.push(msg);
    else actionMessages.push(msg);
    actionItems.push({
      id: `task:${e.entryId}`,
      sourceMessageId: e.entryId,
      originType: "extracted",
      title: `${t.category === "urgent" ? "Handle" : "Reply to"}: ${msg.subject}`,
      dueDate: t.dueDate,
      priority: t.priority,
      isCompleted: false,
    });
  }

  const byNewest = (a: PlanMessage, b: PlanMessage) => b.receivedAt - a.receivedAt;
  urgentMessages.sort(byNewest);
  fyiMessages.sort(byNewest);
  actionMessages.sort(byNewest);
  return {
    urgentMessages,
    actionItems,
    fyiMessages,
    actionMessages,
    teamsPending: [],
    jiraPending: [],
    thoughts: [],
    stats,
  };
}
