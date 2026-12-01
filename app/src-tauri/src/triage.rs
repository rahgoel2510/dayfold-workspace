//! Offline rule-based mail triage (specs Task 3.2). Runs on this machine only.
//! Mirrors `app/mcp-servers/outlook-local/src/triage.ts`; keep the two in step.

use std::sync::LazyLock;

use chrono::{DateTime, Datelike, Days, Local, NaiveDate, TimeZone};
use regex::Regex;

use crate::models::Priority;
use crate::outlook::OutlookEmail;

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Category {
    Urgent,
    Action,
    Fyi,
}

impl Category {
    pub fn as_str(self) -> &'static str {
        match self {
            Category::Urgent => "urgent",
            Category::Action => "action",
            Category::Fyi => "fyi",
        }
    }
}

#[derive(Debug, Clone, PartialEq)]
pub struct Triage {
    pub category: Category,
    pub priority: Priority,
    pub reason: &'static str,
    pub due: Option<i64>,
}

static URGENT: LazyLock<Regex> = LazyLock::new(|| {
    Regex::new(r"(?i)\b(urgent|asap|immediately|critical|blocker|blocked|escalat\w*|eod|end of day|cob|close of business|deadline|overdue|past due|time[- ]sensitive|action required|need(?:s|ed)? (?:your )?(?:approval|response|decision))\b").unwrap()
});
static ACTION: LazyLock<Regex> = LazyLock::new(|| {
    Regex::new(r"(?i)\b(please (?:review|confirm|approve|send|provide|update|reply|respond|sign|complete|share|check|let)|can you|could you|would you|need you to|let me know|action item|follow[- ]?up|reminder|due|rsvp|awaiting|waiting (?:on|for) you|your (?:input|feedback|approval|review)|to-?do)\b").unwrap()
});
static AUTOMATED_SENDER: LazyLock<Regex> = LazyLock::new(|| {
    Regex::new(r"(?i)(no-?reply|do-?not-?reply|notifications?@|newsletter|mailer-daemon|updates?@|alerts?@|digest|bounce|@.*\.(?:mailchimp|sendgrid)\.)").unwrap()
});
static AUTOMATED_SUBJECT: LazyLock<Regex> = LazyLock::new(|| {
    Regex::new(r"(?i)\b(unsubscribe|newsletter|digest|webinar|automatic reply|out of office|your order|receipt|weekly summary)\b").unwrap()
});
static DUE_TODAY: LazyLock<Regex> = LazyLock::new(|| {
    Regex::new(r"\b(today|tonight|eod|end of day|cob|close of business)\b").unwrap()
});
static DUE_TOMORROW: LazyLock<Regex> = LazyLock::new(|| Regex::new(r"\btomorrow\b").unwrap());
static DUE_WEEKDAY: LazyLock<Regex> = LazyLock::new(|| {
    Regex::new(r"\b(?:by|on|before|until)\s+(?:next\s+)?(sunday|monday|tuesday|wednesday|thursday|friday|saturday)\b").unwrap()
});
static REPLY_PREFIX: LazyLock<Regex> =
    LazyLock::new(|| Regex::new(r"(?i)^\s*((re|fw|fwd)\s*:\s*)+").unwrap());

const WEEKDAYS: [&str; 7] = [
    "sunday",
    "monday",
    "tuesday",
    "wednesday",
    "thursday",
    "friday",
    "saturday",
];

pub fn clean_subject(s: &str) -> String {
    let cleaned = REPLY_PREFIX.replace(s, "").trim().to_string();
    if cleaned.is_empty() {
        "(no subject)".into()
    } else {
        cleaned
    }
}

fn five_pm(d: NaiveDate) -> Option<i64> {
    Local
        .from_local_datetime(&d.and_hms_opt(17, 0, 0)?)
        .earliest()
        .map(|t| t.timestamp())
}

/// Finds phrases like "today", "by EOD", "tomorrow", "by Friday".
pub fn extract_due(text: &str, now: DateTime<Local>) -> Option<i64> {
    let t = text.to_lowercase();
    let today = now.date_naive();
    if DUE_TODAY.is_match(&t) {
        return five_pm(today);
    }
    if DUE_TOMORROW.is_match(&t) {
        return five_pm(today.checked_add_days(Days::new(1))?);
    }
    let day = DUE_WEEKDAY.captures(&t)?.get(1)?.as_str();
    let target = WEEKDAYS.iter().position(|w| *w == day)? as u32;
    let current = now.weekday().num_days_from_sunday();
    let delta = match (target + 7 - current) % 7 {
        0 => 7,
        d => d,
    };
    five_pm(today.checked_add_days(Days::new(delta.into()))?)
}

pub fn triage(e: &OutlookEmail, now: DateTime<Local>) -> Triage {
    let text = format!("{}\n{}", e.subject, e.preview);
    let automated =
        AUTOMATED_SENDER.is_match(&e.sender_email) || AUTOMATED_SUBJECT.is_match(&e.subject);
    let due = extract_due(&text, now);
    let t = |category, priority, reason| Triage {
        category,
        priority,
        reason,
        due,
    };

    if automated {
        return Triage {
            category: Category::Fyi,
            priority: Priority::Low,
            reason: "Automated or bulk mail",
            due: None,
        };
    }
    if e.importance == 2 {
        return t(Category::Urgent, Priority::Urgent, "Marked high importance");
    }
    if URGENT.is_match(&text) {
        return t(Category::Urgent, Priority::Urgent, "Urgent wording");
    }
    if e.flagged {
        return t(Category::Action, Priority::High, "Flagged in Outlook");
    }
    if ACTION.is_match(&text) {
        let p = if due.is_some() {
            Priority::High
        } else {
            Priority::Medium
        };
        return t(Category::Action, p, "Asks for something from you");
    }
    let head: String = e.preview.chars().take(300).collect();
    if e.subject.trim_end().ends_with('?') || head.contains('?') {
        return t(Category::Action, Priority::Medium, "Contains a question");
    }
    Triage {
        category: Category::Fyi,
        priority: Priority::Low,
        reason: "Informational",
        due: None,
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn email() -> OutlookEmail {
        OutlookEmail {
            entry_id: "1".into(),
            subject: "Hello".into(),
            sender_name: "Ann".into(),
            sender_email: "ann@corp.com".into(),
            received_at: "2025-01-06T10:00:00Z".into(),
            unread: true,
            importance: 1,
            preview: "just saying hi".into(),
            ..Default::default()
        }
    }

    fn wednesday() -> DateTime<Local> {
        Local.with_ymd_and_hms(2025, 1, 8, 9, 0, 0).unwrap()
    }

    #[test]
    fn categories() {
        let now = wednesday();
        assert_eq!(
            triage(
                &OutlookEmail {
                    subject: "URGENT: sign".into(),
                    ..email()
                },
                now
            )
            .category,
            Category::Urgent
        );
        assert_eq!(
            triage(
                &OutlookEmail {
                    importance: 2,
                    ..email()
                },
                now
            )
            .category,
            Category::Urgent
        );
        assert_eq!(
            triage(
                &OutlookEmail {
                    preview: "Could you review?".into(),
                    ..email()
                },
                now
            )
            .category,
            Category::Action
        );
        assert_eq!(
            triage(
                &OutlookEmail {
                    flagged: true,
                    ..email()
                },
                now
            )
            .category,
            Category::Action
        );
        assert_eq!(triage(&email(), now).category, Category::Fyi);
        let bulk = OutlookEmail {
            sender_email: "no-reply@x.com".into(),
            subject: "Urgent invoice".into(),
            ..email()
        };
        assert_eq!(triage(&bulk, now).category, Category::Fyi);
    }

    #[test]
    fn due_dates() {
        let now = wednesday();
        assert!(extract_due("by EOD", now).is_some());
        assert!(extract_due("tomorrow", now) > extract_due("today", now));
        let fri = extract_due("by Friday", now).unwrap();
        let d = Local.timestamp_opt(fri, 0).unwrap();
        assert_eq!(d.weekday().num_days_from_sunday(), 5);
        assert_eq!(extract_due("whenever", now), None);
    }

    #[test]
    fn subjects() {
        assert_eq!(clean_subject("RE: Fwd: Budget"), "Budget");
        assert_eq!(clean_subject("  "), "(no subject)");
    }
}
