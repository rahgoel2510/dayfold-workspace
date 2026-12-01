//! SQLite persistence with versioned migrations (Task 1.2).
//! Free-text columns (subject, snippet, title, notes, sender_*) hold values
//! encrypted by `crypto::FieldCipher`. Ids, timestamps and flags stay plain so
//! indexes and filtering keep working.

use rusqlite::Connection;
use std::path::Path;

/// Each entry is applied once, in order. Append new migrations; never edit old ones.
const MIGRATIONS: &[&str] = &[
    r#"
CREATE TABLE IF NOT EXISTS accounts (
    id TEXT PRIMARY KEY,
    provider TEXT NOT NULL CHECK(provider IN ('microsoft_365', 'slack')),
    email TEXT NOT NULL,
    display_name TEXT,
    delta_token TEXT,
    created_at INTEGER NOT NULL DEFAULT (strftime('%s', 'now'))
);

CREATE TABLE IF NOT EXISTS messages (
    id TEXT PRIMARY KEY,
    account_id TEXT NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
    source_app TEXT NOT NULL CHECK(source_app IN ('outlook', 'teams', 'slack')),
    channel_or_folder TEXT,
    sender_name TEXT NOT NULL,
    sender_email TEXT,
    subject TEXT,
    snippet TEXT NOT NULL,
    received_at INTEGER NOT NULL,
    is_urgent INTEGER NOT NULL DEFAULT 0,
    urgency_reason TEXT,
    is_cleared INTEGER NOT NULL DEFAULT 0,
    snooze_until INTEGER,
    deep_link TEXT,
    created_at INTEGER NOT NULL DEFAULT (strftime('%s', 'now'))
);
CREATE INDEX IF NOT EXISTS idx_messages_urgency ON messages(is_urgent, is_cleared);

CREATE TABLE IF NOT EXISTS action_items (
    id TEXT PRIMARY KEY,
    source_message_id TEXT REFERENCES messages(id) ON DELETE SET NULL,
    origin_type TEXT NOT NULL CHECK(origin_type IN ('extracted', 'thought')),
    title TEXT NOT NULL,
    notes TEXT,
    due_date INTEGER,
    priority TEXT NOT NULL DEFAULT 'medium' CHECK(priority IN ('urgent', 'high', 'medium', 'low')),
    is_completed INTEGER NOT NULL DEFAULT 0,
    completed_at INTEGER,
    created_at INTEGER NOT NULL DEFAULT (strftime('%s', 'now'))
);
CREATE INDEX IF NOT EXISTS idx_action_items_status ON action_items(is_completed, due_date);
"#,
    // 2: planner scheduling, mail triage state, settings, secret vault.
    r#"
ALTER TABLE action_items ADD COLUMN scheduled_start INTEGER;
ALTER TABLE action_items ADD COLUMN duration_minutes INTEGER NOT NULL DEFAULT 30;
ALTER TABLE action_items ADD COLUMN is_deleted INTEGER NOT NULL DEFAULT 0;
CREATE INDEX IF NOT EXISTS idx_action_items_schedule ON action_items(scheduled_start);

ALTER TABLE messages ADD COLUMN category TEXT NOT NULL DEFAULT 'fyi'
    CHECK(category IN ('urgent', 'action', 'fyi'));
ALTER TABLE messages ADD COLUMN is_read INTEGER NOT NULL DEFAULT 0;
CREATE INDEX IF NOT EXISTS idx_messages_category ON messages(category, received_at);

CREATE TABLE IF NOT EXISTS kv (
    key TEXT PRIMARY KEY,
    value TEXT NOT NULL
);

-- Single row. The data key is wrapped with a key derived from the master
-- username + password (Argon2id); the credentials themselves are never stored.
CREATE TABLE IF NOT EXISTS vault_meta (
    id INTEGER PRIMARY KEY CHECK(id = 1),
    salt BLOB NOT NULL,
    m_cost INTEGER NOT NULL,
    t_cost INTEGER NOT NULL,
    p_cost INTEGER NOT NULL,
    wrapped_key TEXT NOT NULL,
    is_test INTEGER NOT NULL DEFAULT 0,
    updated_at INTEGER NOT NULL DEFAULT (strftime('%s', 'now'))
);

CREATE TABLE IF NOT EXISTS vault_entries (
    id TEXT PRIMARY KEY,
    payload TEXT NOT NULL,
    created_at INTEGER NOT NULL DEFAULT (strftime('%s', 'now')),
    updated_at INTEGER NOT NULL DEFAULT (strftime('%s', 'now'))
);
"#,
    // 3: manual ordering inside a priority group.
    r#"
ALTER TABLE action_items ADD COLUMN sort_order REAL;
"#,
];

pub fn open(path: &Path) -> rusqlite::Result<Connection> {
    let conn = Connection::open(path)?;
    init(&conn)?;
    Ok(conn)
}

pub fn init(conn: &Connection) -> rusqlite::Result<()> {
    conn.execute_batch("PRAGMA foreign_keys = ON; PRAGMA journal_mode = WAL;")?;
    migrate(conn)
}

fn migrate(conn: &Connection) -> rusqlite::Result<()> {
    let current: usize = conn.query_row("PRAGMA user_version", [], |r| r.get(0))?;
    for (i, sql) in MIGRATIONS.iter().enumerate().skip(current) {
        let tx = conn.unchecked_transaction()?;
        tx.execute_batch(sql)?;
        tx.execute_batch(&format!("PRAGMA user_version = {}", i + 1))?;
        tx.commit()?;
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn migrates_and_is_idempotent() {
        let conn = Connection::open_in_memory().unwrap();
        init(&conn).unwrap();
        init(&conn).unwrap();
        let n: i64 = conn
            .query_row(
                "SELECT count(*) FROM sqlite_master WHERE name IN ('accounts','messages','action_items')",
                [],
                |r| r.get(0),
            )
            .unwrap();
        assert_eq!(n, 3);
    }

    #[test]
    fn enforces_priority_check() {
        let conn = Connection::open_in_memory().unwrap();
        init(&conn).unwrap();
        let r = conn.execute(
            "INSERT INTO action_items (id, origin_type, title, priority) VALUES ('a','thought','t','bogus')",
            [],
        );
        assert!(r.is_err());
    }
}
