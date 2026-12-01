//! Secret vault: passwords and login details, desktop only.
//!
//! - A random 256-bit data key encrypts every entry (AES-256-GCM, entry id as AAD).
//! - The data key is wrapped with a key derived from the master password by
//!   Argon2id (64 MiB, 3 passes). The normalised username is bound in as AAD, so a
//!   wrong username and a wrong password fail the same way. Neither is stored.
//! - The unwrapped data key lives only in memory, is zeroised on lock, and is
//!   dropped after `AUTO_LOCK` of inactivity.
//! - Five failed unlocks start an increasing back-off.

use std::mem::take;
use std::time::{Duration, Instant};

use aes_gcm::{
    aead::{Aead, KeyInit, Payload},
    Aes256Gcm, Nonce,
};
use argon2::{Algorithm, Argon2, Params, Version};
use base64::{engine::general_purpose::STANDARD as B64, Engine};
use rand::{rngs::OsRng, RngCore};
use rusqlite::{params, Connection, OptionalExtension};
use serde::{Deserialize, Serialize};
use zeroize::{Zeroize, Zeroizing};

use crate::error::{AppError, AppResult};

pub const AUTO_LOCK: Duration = Duration::from_secs(60);
pub const MIN_PASSWORD_CHARS: usize = 8;
const M_COST_KIB: u32 = 64 * 1024;
const T_COST: u32 = 3;
const P_COST: u32 = 1;
const FREE_ATTEMPTS: u32 = 5;
const MAX_BACKOFF_SECS: u64 = 300;
const MAX_FIELD_CHARS: usize = 20_000;

type Key = Zeroizing<[u8; 32]>;

// ---- crypto primitives ------------------------------------------------------

fn random_key() -> Key {
    let mut k = Zeroizing::new([0u8; 32]);
    OsRng.fill_bytes(k.as_mut_slice());
    k
}

fn derive(password: &str, salt: &[u8], m: u32, t: u32, p: u32) -> AppResult<Key> {
    let params =
        Params::new(m, t, p, Some(32)).map_err(|_| AppError::Invalid("kdf parameters".into()))?;
    let mut out = Zeroizing::new([0u8; 32]);
    Argon2::new(Algorithm::Argon2id, Version::V0x13, params)
        .hash_password_into(password.as_bytes(), salt, out.as_mut_slice())
        .map_err(|_| AppError::Invalid("key derivation failed".into()))?;
    Ok(out)
}

fn seal(key: &[u8; 32], plaintext: &[u8], aad: &[u8]) -> String {
    let mut nonce = [0u8; 12];
    OsRng.fill_bytes(&mut nonce);
    let ct = Aes256Gcm::new(key.into())
        .encrypt(
            Nonce::from_slice(&nonce),
            Payload {
                msg: plaintext,
                aad,
            },
        )
        .expect("AES-GCM encryption cannot fail for in-memory input");
    let mut out = nonce.to_vec();
    out.extend(ct);
    B64.encode(out)
}

fn open(key: &[u8; 32], encoded: &str, aad: &[u8]) -> Option<Zeroizing<Vec<u8>>> {
    let raw = B64.decode(encoded).ok()?;
    if raw.len() < 12 {
        return None;
    }
    let (nonce, ct) = raw.split_at(12);
    Aes256Gcm::new(key.into())
        .decrypt(Nonce::from_slice(nonce), Payload { msg: ct, aad })
        .ok()
        .map(Zeroizing::new)
}

fn owner_aad(username: &str) -> Vec<u8> {
    format!("dayfold-vault-v1|{}", username.trim().to_lowercase()).into_bytes()
}

// ---- master credentials -----------------------------------------------------

struct Meta {
    salt: Vec<u8>,
    m: u32,
    t: u32,
    p: u32,
    wrapped: String,
    is_test: bool,
}

fn load_meta(conn: &Connection) -> AppResult<Option<Meta>> {
    Ok(conn
        .query_row(
            "SELECT salt, m_cost, t_cost, p_cost, wrapped_key, is_test FROM vault_meta WHERE id = 1",
            [],
            |r| {
                Ok(Meta {
                    salt: r.get(0)?,
                    m: r.get(1)?,
                    t: r.get(2)?,
                    p: r.get(3)?,
                    wrapped: r.get(4)?,
                    is_test: r.get::<_, i64>(5)? != 0,
                })
            },
        )
        .optional()?)
}

fn write_meta(
    conn: &Connection,
    username: &str,
    password: &str,
    dek: &Key,
    is_test: bool,
) -> AppResult<()> {
    let mut salt = [0u8; 16];
    OsRng.fill_bytes(&mut salt);
    let kek = derive(password, &salt, M_COST_KIB, T_COST, P_COST)?;
    let wrapped = seal(&kek, dek.as_slice(), &owner_aad(username));
    conn.execute(
        "INSERT INTO vault_meta (id, salt, m_cost, t_cost, p_cost, wrapped_key, is_test, updated_at)
         VALUES (1, ?1, ?2, ?3, ?4, ?5, ?6, strftime('%s', 'now'))
         ON CONFLICT(id) DO UPDATE SET salt = excluded.salt, m_cost = excluded.m_cost,
             t_cost = excluded.t_cost, p_cost = excluded.p_cost, wrapped_key = excluded.wrapped_key,
             is_test = excluded.is_test, updated_at = excluded.updated_at",
        params![salt.to_vec(), M_COST_KIB, T_COST, P_COST, wrapped, is_test as i64],
    )?;
    Ok(())
}

fn unwrap_key(conn: &Connection, username: &str, password: &str) -> AppResult<Key> {
    let meta = load_meta(conn)?.ok_or(AppError::VaultNotSetUp)?;
    let kek = derive(password, &meta.salt, meta.m, meta.t, meta.p)?;
    let raw = open(&kek, &meta.wrapped, &owner_aad(username)).ok_or(AppError::VaultAuth)?;
    let mut key = Zeroizing::new([0u8; 32]);
    if raw.len() != 32 {
        return Err(AppError::VaultAuth);
    }
    key.copy_from_slice(&raw);
    Ok(key)
}

fn validate_new_credentials(username: &str, password: &str) -> AppResult<()> {
    if username.trim().is_empty() || username.chars().count() > 128 {
        return Err(AppError::Invalid(
            "username must be 1 to 128 characters".into(),
        ));
    }
    if password.chars().count() < MIN_PASSWORD_CHARS {
        return Err(AppError::Invalid(format!(
            "master password must be at least {MIN_PASSWORD_CHARS} characters"
        )));
    }
    if password.eq_ignore_ascii_case("admin") || password.eq_ignore_ascii_case("password") {
        return Err(AppError::Invalid(
            "choose a less common master password".into(),
        ));
    }
    Ok(())
}

pub fn is_initialized(conn: &Connection) -> AppResult<bool> {
    Ok(load_meta(conn)?.is_some())
}

fn initialize(conn: &Connection, username: &str, password: &str, is_test: bool) -> AppResult<()> {
    if is_initialized(conn)? {
        return Err(AppError::Invalid("vault is already set up".into()));
    }
    write_meta(conn, username, password, &random_key(), is_test)
}

/// Debug builds only, and only when asked for (see `lib.rs`): seeds `admin` / `admin`
/// so the vault can be tried straight away. Compiled out of release builds entirely.
#[cfg(debug_assertions)]
pub fn seed_test_credentials(conn: &Connection) -> AppResult<()> {
    if !is_initialized(conn)? {
        initialize(conn, "admin", "admin", true)?;
    }
    Ok(())
}

/// Release builds: a debug run may have left the throwaway `admin` / `admin` vault in the
/// shared app-data folder. If nothing was stored in it, remove it so the user is asked to
/// choose real credentials. A vault that already holds entries is kept (the UI warns).
#[cfg_attr(debug_assertions, allow(dead_code))]
pub fn purge_empty_test_vault(conn: &Connection) -> AppResult<()> {
    conn.execute(
        "DELETE FROM vault_meta WHERE id = 1 AND is_test = 1
         AND NOT EXISTS (SELECT 1 FROM vault_entries)",
        [],
    )?;
    Ok(())
}

// ---- session ----------------------------------------------------------------

#[derive(Default)]
pub struct Session {
    key: Option<Key>,
    last_used: Option<Instant>,
    failures: u32,
    blocked_until: Option<Instant>,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct VaultStatus {
    pub initialized: bool,
    pub unlocked: bool,
    pub using_test_credentials: bool,
    pub auto_lock_seconds: u64,
    pub min_password_chars: usize,
}

impl Session {
    /// Locks if the inactivity window has passed. Returns true if it locked now.
    pub fn expire(&mut self) -> bool {
        let stale = self.last_used.map_or(true, |t| t.elapsed() >= AUTO_LOCK);
        if self.key.is_some() && stale {
            self.lock();
            return true;
        }
        false
    }

    pub fn lock(&mut self) {
        self.key = None; // Zeroizing wipes the key on drop
        self.last_used = None;
    }

    pub fn touch(&mut self) -> AppResult<()> {
        self.key(|_| Ok(()))
    }

    /// Runs `f` with the data key and refreshes the inactivity timer.
    pub fn key<T>(&mut self, f: impl FnOnce(&[u8; 32]) -> AppResult<T>) -> AppResult<T> {
        self.expire();
        let key = self.key.as_ref().ok_or(AppError::VaultLocked)?;
        let out = f(key)?;
        self.last_used = Some(Instant::now());
        Ok(out)
    }

    pub fn status(&mut self, conn: &Connection) -> AppResult<VaultStatus> {
        self.expire();
        let meta = load_meta(conn)?;
        Ok(VaultStatus {
            initialized: meta.is_some(),
            unlocked: self.key.is_some(),
            using_test_credentials: meta.is_some_and(|m| m.is_test),
            auto_lock_seconds: AUTO_LOCK.as_secs(),
            min_password_chars: MIN_PASSWORD_CHARS,
        })
    }

    fn check_throttle(&self) -> AppResult<()> {
        if let Some(until) = self.blocked_until {
            let now = Instant::now();
            if until > now {
                return Err(AppError::VaultThrottled((until - now).as_secs().max(1)));
            }
        }
        Ok(())
    }

    fn record(&mut self, result: &AppResult<Key>) {
        match result {
            Ok(_) => {
                self.failures = 0;
                self.blocked_until = None;
            }
            Err(AppError::VaultAuth) => {
                self.failures += 1;
                if self.failures >= FREE_ATTEMPTS {
                    let secs =
                        (15u64 << (self.failures - FREE_ATTEMPTS).min(5)).min(MAX_BACKOFF_SECS);
                    self.blocked_until = Some(Instant::now() + Duration::from_secs(secs));
                }
            }
            Err(_) => {}
        }
    }

    fn verify(&mut self, conn: &Connection, username: &str, password: &str) -> AppResult<Key> {
        self.check_throttle()?;
        let result = unwrap_key(conn, username, password);
        self.record(&result);
        result
    }

    pub fn setup(&mut self, conn: &Connection, username: &str, password: &str) -> AppResult<()> {
        validate_new_credentials(username, password)?;
        initialize(conn, username, password, false)?;
        self.unlock(conn, username, password)
    }

    pub fn unlock(&mut self, conn: &Connection, username: &str, password: &str) -> AppResult<()> {
        let key = self.verify(conn, username, password)?;
        self.key = Some(key);
        self.last_used = Some(Instant::now());
        Ok(())
    }

    /// Re-wraps the data key under new credentials. Entries are untouched.
    pub fn change_credentials(
        &mut self,
        conn: &Connection,
        current_username: &str,
        current_password: &str,
        new_username: &str,
        new_password: &str,
    ) -> AppResult<()> {
        validate_new_credentials(new_username, new_password)?;
        let key = self.verify(conn, current_username, current_password)?;
        write_meta(conn, new_username, new_password, &key, false)?;
        self.key = Some(key);
        self.last_used = Some(Instant::now());
        Ok(())
    }

    #[cfg(test)]
    fn backdate(&mut self, by: Duration) {
        self.last_used = self.last_used.and_then(|t| t.checked_sub(by));
    }
}

// ---- entries ----------------------------------------------------------------

// Plaintext secrets are wiped from memory when these structs are dropped.

#[derive(Serialize, Deserialize)]
struct EntryData {
    title: String,
    username: String,
    password: String,
    url: String,
    notes: String,
}

impl Drop for EntryData {
    fn drop(&mut self) {
        self.password.zeroize();
        self.notes.zeroize();
        self.username.zeroize();
    }
}

impl Drop for VaultEntryInput {
    fn drop(&mut self) {
        self.password.zeroize();
        self.notes.zeroize();
        self.username.zeroize();
    }
}

impl Drop for VaultEntry {
    fn drop(&mut self) {
        self.password.zeroize();
        self.notes.zeroize();
        self.username.zeroize();
    }
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct VaultEntryInput {
    pub id: Option<String>,
    pub title: String,
    #[serde(default)]
    pub username: String,
    #[serde(default)]
    pub password: String,
    #[serde(default)]
    pub url: String,
    #[serde(default)]
    pub notes: String,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct VaultEntry {
    pub id: String,
    pub title: String,
    pub username: String,
    pub password: String,
    pub url: String,
    pub notes: String,
    pub updated_at: i64,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct VaultEntrySummary {
    pub id: String,
    pub title: String,
    pub username: String,
    pub url: String,
    pub has_notes: bool,
    pub updated_at: i64,
}

fn decode(key: &[u8; 32], id: &str, payload: &str) -> AppResult<EntryData> {
    let raw = open(key, payload, id.as_bytes())
        .ok_or_else(|| AppError::Invalid("vault entry could not be decrypted".into()))?;
    serde_json::from_slice(&raw).map_err(|_| AppError::Invalid("vault entry is corrupt".into()))
}

pub fn list(conn: &Connection, key: &[u8; 32]) -> AppResult<Vec<VaultEntrySummary>> {
    let mut stmt = conn.prepare("SELECT id, payload, updated_at FROM vault_entries")?;
    let rows = stmt
        .query_map([], |r| {
            Ok((
                r.get::<_, String>(0)?,
                r.get::<_, String>(1)?,
                r.get::<_, i64>(2)?,
            ))
        })?
        .collect::<Result<Vec<_>, _>>()?;
    let mut out = rows
        .into_iter()
        .map(|(id, payload, updated_at)| {
            let mut d = decode(key, &id, &payload)?;
            Ok(VaultEntrySummary {
                id,
                title: take(&mut d.title),
                username: d.username.clone(),
                url: take(&mut d.url),
                has_notes: !d.notes.is_empty(),
                updated_at,
            })
        })
        .collect::<AppResult<Vec<_>>>()?;
    out.sort_by_key(|e| e.title.to_lowercase());
    Ok(out)
}

pub fn get(conn: &Connection, key: &[u8; 32], id: &str) -> AppResult<VaultEntry> {
    let (payload, updated_at): (String, i64) = conn
        .query_row(
            "SELECT payload, updated_at FROM vault_entries WHERE id = ?1",
            [id],
            |r| Ok((r.get(0)?, r.get(1)?)),
        )
        .optional()?
        .ok_or_else(|| AppError::NotFound("vault entry".into()))?;
    let mut d = decode(key, id, &payload)?;
    Ok(VaultEntry {
        id: id.to_string(),
        title: take(&mut d.title),
        username: take(&mut d.username),
        password: take(&mut d.password),
        url: take(&mut d.url),
        notes: take(&mut d.notes),
        updated_at,
    })
}

pub fn save(
    conn: &Connection,
    key: &[u8; 32],
    mut input: VaultEntryInput,
) -> AppResult<VaultEntry> {
    let title = input.title.trim();
    if title.is_empty() {
        return Err(AppError::Invalid("title is required".into()));
    }
    for (name, v) in [
        ("title", &input.title),
        ("username", &input.username),
        ("password", &input.password),
        ("url", &input.url),
        ("notes", &input.notes),
    ] {
        if v.chars().count() > MAX_FIELD_CHARS {
            return Err(AppError::Invalid(format!("{name} is too long")));
        }
    }
    let id = match input.id.as_deref() {
        Some(id) if !id.is_empty() && id.len() <= 64 => id.to_string(),
        Some(_) => return Err(AppError::Invalid("id".into())),
        None => uuid::Uuid::new_v4().to_string(),
    };
    let data = EntryData {
        title: title.to_string(),
        username: take(&mut input.username),
        password: take(&mut input.password),
        url: input.url.trim().to_string(),
        notes: take(&mut input.notes),
    };
    let json =
        Zeroizing::new(serde_json::to_vec(&data).map_err(|_| AppError::Invalid("entry".into()))?);
    let payload = seal(key, &json, id.as_bytes());
    conn.execute(
        "INSERT INTO vault_entries (id, payload, updated_at) VALUES (?1, ?2, strftime('%s', 'now'))
         ON CONFLICT(id) DO UPDATE SET payload = excluded.payload, updated_at = excluded.updated_at",
        params![id, payload],
    )?;
    get(conn, key, &id)
}

pub fn delete(conn: &Connection, id: &str) -> AppResult<()> {
    let n = conn.execute("DELETE FROM vault_entries WHERE id = ?1", [id])?;
    if n == 0 {
        return Err(AppError::NotFound("vault entry".into()));
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::db;

    fn conn() -> Connection {
        let c = Connection::open_in_memory().unwrap();
        db::init(&c).unwrap();
        c
    }

    fn entry(title: &str, password: &str) -> VaultEntryInput {
        VaultEntryInput {
            id: None,
            title: title.into(),
            username: "me".into(),
            password: password.into(),
            url: "https://example.com".into(),
            notes: String::new(),
        }
    }

    #[test]
    #[cfg(debug_assertions)]
    fn test_seed_unlocks_with_admin_and_rejects_wrong_credentials() {
        let c = conn();
        seed_test_credentials(&c).unwrap();
        let mut s = Session::default();
        assert!(s.status(&c).unwrap().using_test_credentials);
        assert!(matches!(
            s.unlock(&c, "admin", "wrong"),
            Err(AppError::VaultAuth)
        ));
        assert!(matches!(
            s.unlock(&c, "someone", "admin"),
            Err(AppError::VaultAuth)
        ));
        s.unlock(&c, " Admin ", "admin").unwrap();
        assert!(s.status(&c).unwrap().unlocked);
    }

    #[test]
    fn entries_are_encrypted_and_round_trip() {
        let c = conn();
        let mut s = Session::default();
        s.setup(&c, "owner", "correct horse battery").unwrap();
        let saved = s
            .key(|k| save(&c, k, entry("Bank", "hunter2-secret")))
            .unwrap();
        let raw: String = c
            .query_row("SELECT payload FROM vault_entries", [], |r| r.get(0))
            .unwrap();
        assert!(!raw.contains("hunter2") && !raw.contains("Bank"));
        let got = s.key(|k| get(&c, k, &saved.id)).unwrap();
        assert_eq!(got.password, "hunter2-secret");
        let listed = s.key(|k| list(&c, k)).unwrap();
        assert_eq!(listed.len(), 1);
        assert_eq!(listed[0].title, "Bank");
    }

    #[test]
    fn locked_vault_refuses_access_and_auto_locks() {
        let c = conn();
        let mut s = Session::default();
        s.setup(&c, "owner", "correct horse battery").unwrap();
        s.backdate(AUTO_LOCK + Duration::from_secs(1));
        assert!(matches!(s.key(|k| list(&c, k)), Err(AppError::VaultLocked)));
        assert!(!s.status(&c).unwrap().unlocked);
    }

    #[test]
    #[cfg(debug_assertions)]
    fn change_credentials_keeps_entries_and_retires_old_ones() {
        let c = conn();
        seed_test_credentials(&c).unwrap();
        let mut s = Session::default();
        s.unlock(&c, "admin", "admin").unwrap();
        s.key(|k| save(&c, k, entry("Mail", "pw"))).unwrap();

        assert!(matches!(
            s.change_credentials(&c, "admin", "admin", "me", "short"),
            Err(AppError::Invalid(_))
        ));
        s.change_credentials(&c, "admin", "admin", "me", "a much better phrase")
            .unwrap();
        s.lock();

        assert!(matches!(
            s.unlock(&c, "admin", "admin"),
            Err(AppError::VaultAuth)
        ));
        s.unlock(&c, "me", "a much better phrase").unwrap();
        assert_eq!(s.key(|k| list(&c, k)).unwrap().len(), 1);
        assert!(!s.status(&c).unwrap().using_test_credentials);
    }

    #[test]
    #[cfg(debug_assertions)]
    fn repeated_failures_are_throttled() {
        let c = conn();
        seed_test_credentials(&c).unwrap();
        let mut s = Session::default();
        for _ in 0..FREE_ATTEMPTS {
            assert!(matches!(
                s.unlock(&c, "admin", "nope"),
                Err(AppError::VaultAuth)
            ));
        }
        assert!(matches!(
            s.unlock(&c, "admin", "admin"),
            Err(AppError::VaultThrottled(_))
        ));
    }

    #[test]
    fn purge_removes_only_an_empty_test_vault() {
        let c = conn();
        initialize(&c, "admin", "admin", true).unwrap();
        purge_empty_test_vault(&c).unwrap();
        assert!(!is_initialized(&c).unwrap());

        initialize(&c, "me", "a long enough phrase", false).unwrap();
        purge_empty_test_vault(&c).unwrap();
        assert!(is_initialized(&c).unwrap(), "real vaults are never purged");
    }

    #[test]
    fn setup_rejects_weak_passwords_and_double_setup() {
        let c = conn();
        let mut s = Session::default();
        assert!(matches!(
            s.setup(&c, "me", "admin"),
            Err(AppError::Invalid(_))
        ));
        s.setup(&c, "me", "long enough phrase").unwrap();
        assert!(matches!(
            s.setup(&c, "me", "another long phrase"),
            Err(AppError::Invalid(_))
        ));
    }
}
