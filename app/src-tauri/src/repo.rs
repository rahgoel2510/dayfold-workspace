//! Data access. Free-text columns are encrypted on write and decrypted on read.

use chrono::{DateTime, Local};
use rusqlite::{params, Connection, OptionalExtension, Row};

use crate::crypto::FieldCipher;
use crate::error::{AppError, AppResult};
use crate::models::*;
use crate::outlook::OutlookEmail;
use crate::triage::{self, Category};

const MAX_TITLE_CHARS: usize = 500;
const MAX_NOTES_CHARS: usize = 20_000;
const MAX_ID_CHARS: usize = 64;
const MIN_DURATION: i64 = 5;
const MAX_DURATION: i64 = 12 * 60;
const FYI_WINDOW_SECS: i64 = 30 * 86_400;
const LOCAL_OUTLOOK_ACCOUNT: &str = "outlook-local";
const SYNC_STATS_KEY: &str = "outlook_sync";

pub struct Repo<'a> {
    conn: &'a Connection,
    cipher: &'a FieldCipher,
}

struct RawItem {
    id: String,
    source_message_id: Option<String>,
    origin_type: String,
    title: String,
    notes: Option<String>,
    due_date: Option<i64>,
    priority: String,
    is_completed: bool,
    scheduled_start: Option<i64>,
    duration_minutes: i64,
    sort_order: Option<f64>,
}

struct RawMessage {
    id: String,
    source_app: String,
    channel_or_folder: Option<String>,
    sender_name: String,
    subject: Option<String>,
    snippet: String,
    received_at: i64,
    urgency_reason: Option<String>,
    deep_link: Option<String>,
    is_read: bool,
}

const ITEM_COLUMNS: &str = "id, source_message_id, origin_type, title, notes, due_date, priority, \
     is_completed, scheduled_start, duration_minutes, sort_order";
const MESSAGE_COLUMNS: &str = "id, source_app, channel_or_folder, sender_name, subject, snippet, \
     received_at, urgency_reason, deep_link, is_read";

fn raw_item(r: &Row) -> rusqlite::Result<RawItem> {
    Ok(RawItem {
        id: r.get(0)?,
        source_message_id: r.get(1)?,
        origin_type: r.get(2)?,
        title: r.get(3)?,
        notes: r.get(4)?,
        due_date: r.get(5)?,
        priority: r.get(6)?,
        is_completed: r.get::<_, i64>(7)? != 0,
        scheduled_start: r.get(8)?,
        duration_minutes: r.get(9)?,
        sort_order: r.get(10)?,
    })
}

fn raw_message(r: &Row) -> rusqlite::Result<RawMessage> {
    Ok(RawMessage {
        id: r.get(0)?,
        source_app: r.get(1)?,
        channel_or_folder: r.get(2)?,
        sender_name: r.get(3)?,
        subject: r.get(4)?,
        snippet: r.get(5)?,
        received_at: r.get(6)?,
        urgency_reason: r.get(7)?,
        deep_link: r.get(8)?,
        is_read: r.get::<_, i64>(9)? != 0,
    })
}

fn validate_title(title: &str) -> AppResult<&str> {
    let t = title.trim();
    if t.is_empty() {
        return Err(AppError::Invalid("title is empty".into()));
    }
    if t.chars().count() > MAX_TITLE_CHARS {
        return Err(AppError::Invalid(format!(
            "title exceeds {MAX_TITLE_CHARS} characters"
        )));
    }
    Ok(t)
}

fn validate_notes(notes: &Option<String>) -> AppResult<()> {
    if notes
        .as_deref()
        .is_some_and(|n| n.chars().count() > MAX_NOTES_CHARS)
    {
        return Err(AppError::Invalid("notes are too long".into()));
    }
    Ok(())
}

fn validate_duration(d: i64) -> AppResult<i64> {
    if !(MIN_DURATION..=MAX_DURATION).contains(&d) {
        return Err(AppError::Invalid(format!(
            "duration must be {MIN_DURATION} to {MAX_DURATION} minutes"
        )));
    }
    Ok(d)
}

impl<'a> Repo<'a> {
    pub fn new(conn: &'a Connection, cipher: &'a FieldCipher) -> Self {
        Self { conn, cipher }
    }

    fn enc_opt(&self, v: &Option<String>) -> Option<String> {
        v.as_deref().map(|s| self.cipher.encrypt(s))
    }

    fn dec_opt(&self, v: Option<String>) -> AppResult<Option<String>> {
        v.map(|s| self.cipher.decrypt(&s))
            .transpose()
            .map_err(Into::into)
    }

    fn to_item(&self, raw: RawItem) -> AppResult<ActionItemDto> {
        Ok(ActionItemDto {
            id: raw.id,
            source_message_id: raw.source_message_id,
            origin_type: OriginType::parse(&raw.origin_type)
                .ok_or_else(|| AppError::Invalid("stored origin_type".into()))?,
            title: self.cipher.decrypt(&raw.title)?,
            notes: self.dec_opt(raw.notes)?,
            due_date: raw.due_date,
            priority: Priority::parse(&raw.priority)
                .ok_or_else(|| AppError::Invalid("stored priority".into()))?,
            is_completed: raw.is_completed,
            scheduled_start: raw.scheduled_start,
            duration_minutes: raw.duration_minutes,
            sort_order: raw.sort_order,
        })
    }

    fn to_message(&self, m: RawMessage) -> AppResult<MessageDto> {
        Ok(MessageDto {
            id: m.id,
            source_app: m.source_app,
            channel_or_folder: m.channel_or_folder,
            sender_name: self.cipher.decrypt(&m.sender_name)?,
            subject: self.dec_opt(m.subject)?,
            snippet: self.cipher.decrypt(&m.snippet)?,
            received_at: m.received_at,
            urgency_reason: self.dec_opt(m.urgency_reason)?,
            deep_link: m.deep_link,
            is_read: m.is_read,
        })
    }

    // ---- ingestion ---------------------------------------------------------

    pub fn upsert_account(&self, a: &NewAccount) -> AppResult<()> {
        self.conn.execute(
            "INSERT INTO accounts (id, provider, email, display_name) VALUES (?1, ?2, ?3, ?4)
             ON CONFLICT(id) DO UPDATE SET email = excluded.email, display_name = excluded.display_name",
            params![a.id, a.provider, self.cipher.encrypt(&a.email), self.enc_opt(&a.display_name)],
        )?;
        Ok(())
    }

    /// Re-ingesting refreshes content and read state but never un-clears or un-snoozes.
    pub fn upsert_message(&self, m: &NewMessage) -> AppResult<()> {
        self.conn.execute(
            "INSERT INTO messages (id, account_id, source_app, channel_or_folder, sender_name,
                 sender_email, subject, snippet, received_at, is_urgent, urgency_reason, deep_link,
                 category, is_read)
             VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?13, ?14)
             ON CONFLICT(id) DO UPDATE SET
                 subject = excluded.subject, snippet = excluded.snippet,
                 is_urgent = excluded.is_urgent, urgency_reason = excluded.urgency_reason,
                 category = excluded.category, is_read = excluded.is_read",
            params![
                m.id,
                m.account_id,
                m.source_app,
                m.channel_or_folder,
                self.cipher.encrypt(&m.sender_name),
                self.enc_opt(&m.sender_email),
                self.enc_opt(&m.subject),
                self.cipher.encrypt(&m.snippet),
                m.received_at,
                (m.category == "urgent") as i64,
                self.enc_opt(&m.urgency_reason),
                m.deep_link,
                m.category,
                m.is_read as i64,
            ],
        )?;
        Ok(())
    }

    /// Triage + persist a mailbox scan. Tasks are created once per email; a task the
    /// user has completed, rescheduled or deleted is left alone on later syncs.
    pub fn ingest_outlook(
        &self,
        emails: &[OutlookEmail],
        days: u32,
        now: DateTime<Local>,
    ) -> AppResult<SyncStatsDto> {
        let tx = self.conn.unchecked_transaction()?;
        self.upsert_account(&NewAccount {
            id: LOCAL_OUTLOOK_ACCOUNT.into(),
            provider: "microsoft_365".into(),
            email: "local Outlook profile".into(),
            display_name: Some("Outlook (this PC)".into()),
        })?;

        let mut stats = SyncStatsDto {
            days,
            since: now.timestamp() - i64::from(days) * 86_400,
            generated_at: now.timestamp(),
            ..Default::default()
        };

        for e in emails.iter().filter(|e| !e.entry_id.is_empty()) {
            let t = triage::triage(e, now);
            let received_at = DateTime::parse_from_rfc3339(&e.received_at)
                .map(|d| d.timestamp())
                .unwrap_or(stats.generated_at);
            let subject = triage::clean_subject(&e.subject);
            let sender = if e.sender_name.is_empty() {
                e.sender_email.clone()
            } else {
                e.sender_name.clone()
            };

            stats.scanned += 1;
            if e.unread {
                stats.unread += 1
            } else {
                stats.read += 1
            }
            match t.category {
                Category::Urgent => stats.urgent += 1,
                Category::Action => stats.action += 1,
                Category::Fyi => stats.fyi += 1,
            }

            self.upsert_message(&NewMessage {
                id: e.entry_id.clone(),
                account_id: LOCAL_OUTLOOK_ACCOUNT.into(),
                source_app: "outlook".into(),
                channel_or_folder: Some("Inbox".into()),
                sender_name: if sender.is_empty() {
                    "Unknown".into()
                } else {
                    sender
                },
                sender_email: (!e.sender_email.is_empty()).then(|| e.sender_email.clone()),
                subject: Some(subject.clone()),
                snippet: e.preview.chars().take(400).collect(),
                received_at,
                category: t.category.as_str().into(),
                is_read: !e.unread,
                urgency_reason: Some(t.reason.into()),
                deep_link: None,
            })?;

            if t.category != Category::Fyi {
                let verb = if t.category == Category::Urgent {
                    "Handle"
                } else {
                    "Reply to"
                };
                self.conn.execute(
                    "INSERT OR IGNORE INTO action_items
                        (id, source_message_id, origin_type, title, due_date, priority)
                     VALUES (?1, ?2, 'extracted', ?3, ?4, ?5)",
                    params![
                        format!("task:{}", e.entry_id),
                        e.entry_id,
                        self.cipher.encrypt(&format!("{verb}: {subject}")),
                        t.due,
                        t.priority.as_str(),
                    ],
                )?;
            }
        }

        let json = serde_json::to_string(&stats).map_err(|_| AppError::Invalid("stats".into()))?;
        self.conn.execute(
            "INSERT INTO kv (key, value) VALUES (?1, ?2) ON CONFLICT(key) DO UPDATE SET value = excluded.value",
            params![SYNC_STATS_KEY, json],
        )?;
        tx.commit()?;
        Ok(stats)
    }

    // ---- plan queries ------------------------------------------------------

    fn messages_where(
        &self,
        clause: &str,
        param: i64,
        order_limit: &str,
    ) -> AppResult<Vec<MessageDto>> {
        let sql = format!("SELECT {MESSAGE_COLUMNS} FROM messages WHERE {clause} {order_limit}");
        let mut stmt = self.conn.prepare(&sql)?;
        let raws = stmt
            .query_map([param], raw_message)?
            .collect::<Result<Vec<_>, _>>()?;
        raws.into_iter().map(|m| self.to_message(m)).collect()
    }

    pub fn urgent_messages(&self, now: i64) -> AppResult<Vec<MessageDto>> {
        self.messages_where(
            "is_urgent = 1 AND is_cleared = 0 AND (snooze_until IS NULL OR snooze_until <= ?1)",
            now,
            "ORDER BY received_at DESC",
        )
    }

    pub fn fyi_messages(&self, now: i64) -> AppResult<Vec<MessageDto>> {
        self.messages_where(
            "category = 'fyi' AND received_at >= ?1",
            now - FYI_WINDOW_SECS,
            "ORDER BY received_at DESC LIMIT 300",
        )
    }

    /// Mail the rules think asks something of the user. Listed so the app can ask the user to
    /// decide, instead of silently turning it into a task.
    pub fn action_messages(&self, now: i64) -> AppResult<Vec<MessageDto>> {
        self.messages_where(
            "category = 'action' AND is_urgent = 0 AND received_at >= ?1",
            now - FYI_WINDOW_SECS,
            "ORDER BY received_at DESC LIMIT 300",
        )
    }

    pub fn action_items(&self, origin: OriginType) -> AppResult<Vec<ActionItemDto>> {
        let sql = format!(
            "SELECT {ITEM_COLUMNS} FROM action_items WHERE origin_type = ?1 AND is_deleted = 0
             ORDER BY is_completed ASC,
                CASE priority WHEN 'urgent' THEN 0 WHEN 'high' THEN 1 WHEN 'medium' THEN 2 ELSE 3 END,
                sort_order IS NULL, sort_order,
                created_at DESC"
        );
        let mut stmt = self.conn.prepare(&sql)?;
        let raws = stmt
            .query_map([origin.as_str()], raw_item)?
            .collect::<Result<Vec<_>, _>>()?;
        raws.into_iter().map(|r| self.to_item(r)).collect()
    }

    fn sync_stats(&self) -> AppResult<Option<SyncStatsDto>> {
        let v: Option<String> = self
            .conn
            .query_row(
                "SELECT value FROM kv WHERE key = ?1",
                [SYNC_STATS_KEY],
                |r| r.get(0),
            )
            .optional()?;
        Ok(v.and_then(|s| serde_json::from_str(&s).ok()))
    }

    pub fn plan_state(&self, now: i64) -> AppResult<PlanStateDto> {
        Ok(PlanStateDto {
            urgent_messages: self.urgent_messages(now)?,
            action_items: self.action_items(OriginType::Extracted)?,
            thoughts: self.action_items(OriginType::Thought)?,
            fyi_messages: self.fyi_messages(now)?,
            action_messages: self.action_messages(now)?,
            stats: self.sync_stats()?,
        })
    }

    // ---- mutations ---------------------------------------------------------

    pub fn clear_message(&self, id: &str) -> AppResult<()> {
        let n = self
            .conn
            .execute("UPDATE messages SET is_cleared = 1 WHERE id = ?1", [id])?;
        if n == 0 {
            return Err(AppError::NotFound(format!("message {id}")));
        }
        Ok(())
    }

    pub fn defer_message(&self, id: &str, until: i64) -> AppResult<()> {
        let n = self.conn.execute(
            "UPDATE messages SET snooze_until = ?2 WHERE id = ?1",
            params![id, until],
        )?;
        if n == 0 {
            return Err(AppError::NotFound(format!("message {id}")));
        }
        Ok(())
    }

    pub fn create_action_item(&self, dto: &CreateActionItemDto) -> AppResult<ActionItemDto> {
        let title = validate_title(&dto.title)?;
        validate_notes(&dto.notes)?;
        let duration = validate_duration(dto.duration_minutes.unwrap_or(30))?;
        let id = match &dto.id {
            Some(id) if !id.is_empty() && id.chars().count() <= MAX_ID_CHARS => id.clone(),
            Some(_) => return Err(AppError::Invalid("id".into())),
            None => uuid::Uuid::new_v4().to_string(),
        };
        let priority = dto.priority.unwrap_or(Priority::Medium);

        self.conn.execute(
            "INSERT INTO action_items
                (id, source_message_id, origin_type, title, notes, due_date, priority,
                 scheduled_start, duration_minutes)
             VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9)",
            params![
                id,
                dto.source_message_id,
                dto.origin_type.as_str(),
                self.cipher.encrypt(title),
                self.enc_opt(&dto.notes),
                dto.due_date,
                priority.as_str(),
                dto.scheduled_start,
                duration,
            ],
        )?;
        self.get_action_item(&id)
    }

    pub fn update_action_item(
        &self,
        id: &str,
        dto: &UpdateActionItemDto,
    ) -> AppResult<ActionItemDto> {
        let title = validate_title(&dto.title)?;
        validate_notes(&dto.notes)?;
        let duration = validate_duration(dto.duration_minutes)?;
        if dto.sort_order.is_some_and(|o| !o.is_finite()) {
            return Err(AppError::Invalid("sort_order".into()));
        }
        let notes = dto.notes.as_ref().filter(|n| !n.trim().is_empty()).cloned();
        let n = self.conn.execute(
            "UPDATE action_items SET title = ?2, notes = ?3, due_date = ?4, priority = ?5,
                 scheduled_start = ?6, duration_minutes = ?7, sort_order = ?8
             WHERE id = ?1 AND is_deleted = 0",
            params![
                id,
                self.cipher.encrypt(title),
                self.enc_opt(&notes),
                dto.due_date,
                dto.priority.as_str(),
                dto.scheduled_start,
                duration,
                dto.sort_order,
            ],
        )?;
        if n == 0 {
            return Err(AppError::NotFound(format!("action item {id}")));
        }
        self.get_action_item(id)
    }

    /// Soft delete, so a later mail sync does not re-create the task.
    pub fn delete_action_item(&self, id: &str) -> AppResult<()> {
        let n = self.conn.execute(
            "UPDATE action_items SET is_deleted = 1 WHERE id = ?1 AND is_deleted = 0",
            [id],
        )?;
        if n == 0 {
            return Err(AppError::NotFound(format!("action item {id}")));
        }
        Ok(())
    }

    pub fn toggle_action_item(
        &self,
        id: &str,
        completed: bool,
        now: i64,
    ) -> AppResult<ActionItemDto> {
        let n = self.conn.execute(
            "UPDATE action_items SET is_completed = ?2, completed_at = ?3 WHERE id = ?1 AND is_deleted = 0",
            params![id, completed as i64, if completed { Some(now) } else { None }],
        )?;
        if n == 0 {
            return Err(AppError::NotFound(format!("action item {id}")));
        }
        self.get_action_item(id)
    }

    fn get_action_item(&self, id: &str) -> AppResult<ActionItemDto> {
        let sql =
            format!("SELECT {ITEM_COLUMNS} FROM action_items WHERE id = ?1 AND is_deleted = 0");
        let raw = self
            .conn
            .query_row(&sql, [id], raw_item)
            .optional()?
            .ok_or_else(|| AppError::NotFound(format!("action item {id}")))?;
        self.to_item(raw)
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::db;
    use chrono::TimeZone;

    fn setup() -> (Connection, FieldCipher) {
        let conn = Connection::open_in_memory().unwrap();
        db::init(&conn).unwrap();
        (conn, FieldCipher::from_key(&[9u8; 32]))
    }

    fn email(id: &str, subject: &str, unread: bool) -> OutlookEmail {
        OutlookEmail {
            entry_id: id.into(),
            subject: subject.into(),
            sender_name: "Priya".into(),
            sender_email: "p@corp.com".into(),
            received_at: "2025-01-08T08:00:00Z".into(),
            unread,
            importance: 1,
            preview: "please confirm the numbers".into(),
            ..Default::default()
        }
    }

    fn thought(title: &str) -> CreateActionItemDto {
        CreateActionItemDto {
            id: None,
            title: title.into(),
            notes: None,
            due_date: None,
            priority: None,
            origin_type: OriginType::Thought,
            source_message_id: None,
            scheduled_start: None,
            duration_minutes: None,
        }
    }

    fn now() -> DateTime<Local> {
        Local.with_ymd_and_hms(2025, 1, 8, 9, 0, 0).unwrap()
    }

    #[test]
    fn ingest_triages_encrypts_and_is_idempotent() {
        let (conn, cipher) = setup();
        let repo = Repo::new(&conn, &cipher);
        let mails = vec![
            email("u1", "URGENT: budget", false),
            email("a1", "Numbers", true),
            OutlookEmail {
                preview: "fyi only".into(),
                ..email("f1", "Lunch menu", true)
            },
        ];
        let stats = repo.ingest_outlook(&mails, 7, now()).unwrap();
        assert_eq!(
            (stats.scanned, stats.urgent, stats.action, stats.fyi),
            (3, 1, 1, 1)
        );
        assert_eq!((stats.unread, stats.read), (2, 1));

        let stored: String = conn
            .query_row("SELECT snippet FROM messages WHERE id = 'u1'", [], |r| {
                r.get(0)
            })
            .unwrap();
        assert!(!stored.contains("confirm"));

        let plan = repo.plan_state(now().timestamp()).unwrap();
        assert_eq!(plan.urgent_messages.len(), 1);
        assert!(plan.urgent_messages[0].is_read);
        assert_eq!(plan.action_items.len(), 2);
        assert_eq!(plan.fyi_messages.len(), 1);
        // Mail that needs action is listed as a message too, so the user can be asked about it.
        assert_eq!(plan.action_messages.len(), 1);
        assert_eq!(plan.action_messages[0].id, "a1");
        assert_eq!(plan.stats.unwrap().scanned, 3);

        // A completed or deleted task is not re-created by the next sync.
        repo.toggle_action_item("task:u1", true, 1).unwrap();
        repo.delete_action_item("task:a1").unwrap();
        repo.ingest_outlook(&mails, 7, now()).unwrap();
        let plan = repo.plan_state(now().timestamp()).unwrap();
        assert_eq!(plan.action_items.len(), 1);
        assert!(plan.action_items[0].is_completed);
    }

    #[test]
    fn urgent_queue_hides_cleared_and_snoozed() {
        let (conn, cipher) = setup();
        let repo = Repo::new(&conn, &cipher);
        let mails = vec![
            email("a", "URGENT a", true),
            email("b", "URGENT b", true),
            email("c", "URGENT c", true),
        ];
        repo.ingest_outlook(&mails, 7, now()).unwrap();
        repo.clear_message("a").unwrap();
        repo.defer_message("b", now().timestamp() + 3600).unwrap();
        let ids: Vec<_> = repo
            .urgent_messages(now().timestamp())
            .unwrap()
            .into_iter()
            .map(|m| m.id)
            .collect();
        assert_eq!(ids, ["c"]);
        let later = repo.urgent_messages(now().timestamp() + 7200).unwrap();
        assert_eq!(later.len(), 2);
    }

    #[test]
    fn schedule_update_and_validation() {
        let (conn, cipher) = setup();
        let repo = Repo::new(&conn, &cipher);
        assert!(matches!(
            repo.create_action_item(&thought("  ")),
            Err(AppError::Invalid(_))
        ));

        let t = repo.create_action_item(&thought(" Write report ")).unwrap();
        assert_eq!(t.title, "Write report");
        assert_eq!(t.duration_minutes, 30);
        assert_eq!(t.scheduled_start, None);

        let upd = UpdateActionItemDto {
            title: "Write report v2".into(),
            notes: Some("outline first".into()),
            due_date: Some(100),
            priority: Priority::High,
            scheduled_start: Some(5_000),
            duration_minutes: 90,
            sort_order: Some(2.0),
        };
        let u = repo.update_action_item(&t.id, &upd).unwrap();
        assert_eq!(u.sort_order, Some(2.0));
        let nan = UpdateActionItemDto {
            sort_order: Some(f64::NAN),
            ..upd.clone()
        };
        assert!(matches!(
            repo.update_action_item(&t.id, &nan),
            Err(AppError::Invalid(_))
        ));
        assert_eq!(
            (u.scheduled_start, u.duration_minutes, u.priority),
            (Some(5_000), 90, Priority::High)
        );
        assert_eq!(u.notes.as_deref(), Some("outline first"));

        let bad = UpdateActionItemDto {
            duration_minutes: 1,
            ..upd
        };
        assert!(matches!(
            repo.update_action_item(&t.id, &bad),
            Err(AppError::Invalid(_))
        ));

        repo.delete_action_item(&t.id).unwrap();
        assert!(matches!(
            repo.toggle_action_item(&t.id, true, 1),
            Err(AppError::NotFound(_))
        ));
        assert!(repo.plan_state(0).unwrap().thoughts.is_empty());
    }

    #[test]
    fn missing_rows_report_not_found() {
        let (conn, cipher) = setup();
        let repo = Repo::new(&conn, &cipher);
        assert!(matches!(
            repo.clear_message("nope"),
            Err(AppError::NotFound(_))
        ));
        assert!(matches!(
            repo.delete_action_item("nope"),
            Err(AppError::NotFound(_))
        ));
    }
}
