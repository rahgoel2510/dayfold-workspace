import { test } from "node:test";
import assert from "node:assert/strict";
import type { EmailSummary } from "../backend.js";
import { buildPlan, cleanSubject, extractDue, triageEmail } from "../triage.js";

const base: EmailSummary = {
  entryId: "1",
  subject: "Hello",
  senderName: "Ann",
  senderEmail: "ann@corp.com",
  receivedAt: "2025-01-06T10:00:00Z",
  unread: true,
  importance: 1,
  hasAttachments: false,
  flagged: false,
  preview: "just saying hi",
};
// Wednesday
const now = new Date("2025-01-08T09:00:00");

test("urgent wording and high importance are urgent", () => {
  assert.equal(triageEmail({ ...base, subject: "URGENT: sign-off" }, now).category, "urgent");
  assert.equal(triageEmail({ ...base, importance: 2 }, now).category, "urgent");
});

test("requests and questions need action; plain mail is fyi", () => {
  assert.equal(
    triageEmail({ ...base, preview: "Could you review the doc?" }, now).category,
    "action",
  );
  assert.equal(triageEmail({ ...base, preview: "Is the build green?" }, now).category, "action");
  assert.equal(triageEmail({ ...base, flagged: true }, now).category, "action");
  assert.equal(triageEmail(base, now).category, "fyi");
});

test("automated senders are fyi even with urgent words", () => {
  const r = triageEmail(
    { ...base, senderEmail: "no-reply@x.com", subject: "Urgent: your invoice" },
    now,
  );
  assert.equal(r.category, "fyi");
});

test("due date hints", () => {
  assert.ok(extractDue("need this by EOD", now));
  assert.ok(extractDue("send it tomorrow", now)! > extractDue("today", now)!);
  const fri = extractDue("by Friday", now)!;
  assert.equal(new Date(fri * 1000).getDay(), 5);
  assert.equal(extractDue("whenever", now), undefined);
});

test("every email lands in exactly one bucket and read state is kept", () => {
  const emails: EmailSummary[] = [
    { ...base, entryId: "a", subject: "URGENT deploy", unread: false },
    { ...base, entryId: "b", preview: "Can you reply?" },
    { ...base, entryId: "c" },
  ];
  const plan = buildPlan(emails, 7, now);
  const { stats } = plan;
  assert.equal(stats.scanned, 3);
  assert.equal(stats.urgent + stats.action + stats.fyi, 3);
  assert.equal(stats.read, 1);
  assert.equal(plan.urgentMessages[0]?.isRead, true);
  assert.equal(plan.actionItems.length, 2);
  assert.equal(plan.fyiMessages.length, 1);
  // Mail that needs action is listed as a message too, so the app can ask about it.
  assert.equal(plan.actionMessages.length, 1);
  assert.equal(plan.actionMessages[0]?.id, "b");
  const everyId = [...plan.urgentMessages, ...plan.actionMessages, ...plan.fyiMessages]
    .map((m) => m.id)
    .sort();
  assert.deepEqual(everyId, ["a", "b", "c"]);
});

test("cleanSubject strips reply prefixes", () => {
  assert.equal(cleanSubject("RE: Fwd: Budget"), "Budget");
  assert.equal(cleanSubject(""), "(no subject)");
});
