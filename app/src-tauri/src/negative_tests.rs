//! Negative and hostile-input tests across the Rust core: tampering, injection,
//! oversize fields, unknown ids, bad links, corrupt databases and old schemas.

use chrono::Local;
use rusqlite::Connection;

use crate::crypto::FieldCipher;
use crate::db;
use crate::error::AppError;
use crate::models::{CreateActionItemDto, OriginType, Priority, UpdateActionItemDto};
use crate::outlook::{is_entry_id, OutlookEmail};
use crate::repo::Repo;
use crate::triage;

fn nf<T>(r: Result<T, AppError>) -> bool {
    matches!(r, Err(AppError::NotFound(_)))
}

fn invalid<T>(r: Result<T, AppError>) -> bool {
    matches!(r, Err(AppError::Invalid(_)))
}

fn setup() -> (Connection, FieldCipher) {
    let conn = Connection::open_in_memory().unwrap();
    db::init(&conn).unwrap();
    (conn, FieldCipher::from_key(&[7u8; 32]))
}

fn create(title: &str) -> CreateActionItemDto {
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

fn update(title: &str) -> UpdateActionItemDto {
    UpdateActionItemDto {
        title: title.into(),
        notes: None,
        due_date: None,
        priority: Priority::Medium,
        scheduled_start: None,
        duration_minutes: 30,
        sort_order: None,
    }
}

// ---- external links ---------------------------------------------------------

#[test]
fn only_teams_https_links_are_openable() {
    for ok in [
        "https://teams.microsoft.com/l/message/1",
        "https://teams.cloud.microsoft/l/chat/2",
    ] {
        assert!(crate::is_teams_link(ok), "{ok}");
    }
    for bad in [
        "",
        "javascript:alert(1)",
        "file:///C:/Windows/System32/calc.exe",
        "http://teams.microsoft.com/l/x",
        "https://teams.microsoft.com.evil.com/x",
        "https://evil.com/https://teams.microsoft.com/",
        "https://teams.microsoft.com",
        "https://teams.microsoft.com/\"&calc.exe",
        "https://teams.microsoft.com/x\r\nHost: evil",
        "https://teams.microsoft.com/x\0y",
        "HTTPS://TEAMS.MICROSOFT.COM/x",
        " https://teams.microsoft.com/x",
        "ms-teams://l/x",
    ] {
        assert!(!crate::is_teams_link(bad), "{bad:?}");
    }
}

// ---- Outlook entry ids ------------------------------------------------------

#[test]
fn entry_ids_must_be_bounded_hex() {
    assert!(is_entry_id(&"AB12".repeat(8)));
    assert!(is_entry_id(&"a".repeat(1024)));
    for bad in [
        String::new(),
        "abc".into(),
        "zz".repeat(16),
        "0000000000000000'; DROP TABLE x;--".into(),
        "0".repeat(15),
        "0".repeat(1025),
        format!("{}\n", "0".repeat(16)),
        "ＡＢ１２".repeat(8),
    ] {
        assert!(!is_entry_id(&bad), "{bad:?}");
    }
}

// ---- encryption -------------------------------------------------------------

#[test]
fn ciphertext_tampering_and_garbage_are_rejected() {
    let c = FieldCipher::from_key(&[1u8; 32]);
    let good = c.encrypt("secret");
    // Flip one character in the middle of the payload.
    let mut chars: Vec<char> = good.chars().collect();
    let mid = chars.len() / 2;
    chars[mid] = if chars[mid] == 'A' { 'B' } else { 'A' };
    let tampered: String = chars.into_iter().collect();
    assert!(c.decrypt(&tampered).is_err());
    for junk in [
        "",
        "!!!not base64!!!",
        "AAAA",
        &good[..8],
        &format!("{good}AAAA"),
    ] {
        assert!(c.decrypt(junk).is_err(), "{junk:?}");
    }
    assert!(FieldCipher::from_key(&[2u8; 32]).decrypt(&good).is_err());
}

#[test]
fn encryption_round_trips_unicode_and_large_text() {
    let c = FieldCipher::from_key(&[1u8; 32]);
    for text in ["", "🏦 bank — مرحبا — 你好", &"x".repeat(200_000)] {
        assert_eq!(c.decrypt(&c.encrypt(text)).unwrap(), text);
    }
    assert_ne!(c.encrypt("same"), c.encrypt("same"), "nonces must differ");
}

// ---- repository: input validation ------------------------------------------

#[test]
fn hostile_text_is_stored_literally_and_encrypted() {
    let (conn, cipher) = setup();
    let repo = Repo::new(&conn, &cipher);
    let nasty = "Robert'); DROP TABLE action_items;-- <script>alert(1)</script> \u{0000}";
    let t = repo.create_action_item(&create(nasty)).unwrap();
    assert_eq!(t.title, nasty.trim());

    let raw: String = conn
        .query_row(
            "SELECT title FROM action_items WHERE id = ?1",
            [&t.id],
            |r| r.get(0),
        )
        .unwrap();
    assert!(
        !raw.contains("DROP TABLE"),
        "stored title must be ciphertext"
    );
    let n: i64 = conn
        .query_row("SELECT COUNT(*) FROM action_items", [], |r| r.get(0))
        .unwrap();
    assert_eq!(n, 1);
}

#[test]
fn size_and_shape_limits_are_enforced() {
    let (conn, cipher) = setup();
    let repo = Repo::new(&conn, &cipher);

    assert!(repo.create_action_item(&create(&"x".repeat(500))).is_ok());
    assert!(invalid(repo.create_action_item(&create(&"x".repeat(501)))));
    assert!(invalid(repo.create_action_item(&create(""))));
    assert!(invalid(repo.create_action_item(&create("   \t\n"))));

    let mut notes = create("ok");
    notes.notes = Some("n".repeat(20_001));
    assert!(invalid(repo.create_action_item(&notes)));

    for bad_minutes in [-1, 0, 1, 721, i64::MAX, i64::MIN] {
        let mut d = create("ok");
        d.duration_minutes = Some(bad_minutes);
        assert!(invalid(repo.create_action_item(&d)), "{bad_minutes}");
    }
    for bad_id in ["".to_string(), "i".repeat(65)] {
        let mut d = create("ok");
        d.id = Some(bad_id);
        assert!(invalid(repo.create_action_item(&d)));
    }
}

#[test]
fn duplicate_client_ids_are_an_error_not_a_panic() {
    let (conn, cipher) = setup();
    let repo = Repo::new(&conn, &cipher);
    let mut d = create("first");
    d.id = Some("same".into());
    repo.create_action_item(&d).unwrap();
    assert!(repo.create_action_item(&d).is_err());
}

#[test]
fn unknown_and_deleted_items_report_not_found() {
    let (conn, cipher) = setup();
    let repo = Repo::new(&conn, &cipher);

    assert!(nf(repo.update_action_item("nope", &update("x"))));
    assert!(nf(repo.toggle_action_item("nope", true, 1)));
    assert!(nf(repo.delete_action_item("nope")));
    assert!(nf(repo.clear_message("nope")));
    assert!(nf(repo.defer_message("nope", 5)));

    let t = repo.create_action_item(&create("gone")).unwrap();
    repo.delete_action_item(&t.id).unwrap();
    assert!(nf(repo.delete_action_item(&t.id)), "double delete");
    assert!(nf(repo.update_action_item(&t.id, &update("x"))));
    assert!(nf(repo.toggle_action_item(&t.id, true, 1)));
}

#[test]
fn sort_order_controls_order_inside_a_priority_group() {
    let (conn, cipher) = setup();
    let repo = Repo::new(&conn, &cipher);
    let mut ids = vec![];
    for (title, order) in [("a", 3.0), ("b", 1.0), ("c", 2.0)] {
        let t = repo.create_action_item(&create(title)).unwrap();
        let mut u = update(title);
        u.sort_order = Some(order);
        repo.update_action_item(&t.id, &u).unwrap();
        ids.push(t.id);
    }
    let titles: Vec<String> = repo
        .action_items(OriginType::Thought)
        .unwrap()
        .into_iter()
        .map(|t| t.title)
        .collect();
    assert_eq!(titles, ["b", "c", "a"]);
}

#[test]
fn non_finite_sort_orders_are_refused() {
    let (conn, cipher) = setup();
    let repo = Repo::new(&conn, &cipher);
    let t = repo.create_action_item(&create("x")).unwrap();
    for bad in [f64::NAN, f64::INFINITY, f64::NEG_INFINITY] {
        let mut u = update("x");
        u.sort_order = Some(bad);
        assert!(matches!(
            repo.update_action_item(&t.id, &u),
            Err(AppError::Invalid(_))
        ));
    }
}

#[test]
fn reading_with_the_wrong_key_fails_cleanly() {
    let (conn, cipher) = setup();
    Repo::new(&conn, &cipher)
        .create_action_item(&create("private"))
        .unwrap();
    let other = FieldCipher::from_key(&[99u8; 32]);
    assert!(Repo::new(&conn, &other)
        .action_items(OriginType::Thought)
        .is_err());
}

#[test]
fn a_corrupted_row_does_not_panic_the_listing() {
    let (conn, cipher) = setup();
    let repo = Repo::new(&conn, &cipher);
    let t = repo.create_action_item(&create("fine")).unwrap();
    conn.execute(
        "UPDATE action_items SET title = 'not-valid-ciphertext' WHERE id = ?1",
        [&t.id],
    )
    .unwrap();
    assert!(repo.action_items(OriginType::Thought).is_err());
}

// ---- database: migrations and corruption ------------------------------------

#[test]
fn a_garbage_database_file_is_an_error_not_a_panic() {
    let path = std::env::temp_dir().join(format!("dayfold-garbage-{}.db", std::process::id()));
    std::fs::write(
        &path,
        b"this is definitely not an sqlite database, just text".repeat(50),
    )
    .unwrap();
    assert!(db::open(&path).is_err());
    let _ = std::fs::remove_file(&path);
}

#[test]
fn constraints_reject_bad_enum_values_at_the_database() {
    let (conn, _) = setup();
    let bad = conn.execute(
        "INSERT INTO action_items (id, origin_type, title, priority) VALUES ('x','thought','t','critical')",
        [],
    );
    assert!(bad.is_err());
    let bad = conn.execute(
        "INSERT INTO action_items (id, origin_type, title) VALUES ('y','nonsense','t')",
        [],
    );
    assert!(bad.is_err());
}

// ---- triage -----------------------------------------------------------------

fn mail(subject: &str, preview: &str, sender: &str, importance: i64) -> OutlookEmail {
    OutlookEmail {
        entry_id: "0".repeat(32),
        subject: subject.into(),
        preview: preview.into(),
        sender_email: sender.into(),
        sender_name: "S".into(),
        importance,
        received_at: "2025-01-08T08:00:00Z".into(),
        ..Default::default()
    }
}

#[test]
fn triage_never_panics_on_odd_input() {
    let now = Local::now();
    let huge = "urgent ".repeat(200_000);
    for e in [
        mail("", "", "", 0),
        mail(&huge, &huge, "a@b.c", 2),
        mail("🔥 due tomorrow", "مرحبا", "x@y.z", -5),
        mail("a\u{0000}b", "c\u{202e}d", "bad sender", i64::MAX),
        mail("due 31st Feb", "by 99:99", "q@w.e", 1),
    ] {
        let _ = triage::triage(&e, now);
    }
}

#[test]
fn automated_senders_stay_fyi_even_when_shouting() {
    let t = triage::triage(
        &mail(
            "URGENT!!! ACTION REQUIRED",
            "critical",
            "no-reply@vendor.com",
            2,
        ),
        Local::now(),
    );
    assert_eq!(t.category.as_str(), "fyi");
    assert_eq!(t.priority, Priority::Low);
}
