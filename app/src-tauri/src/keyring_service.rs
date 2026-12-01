//! OS-native credential storage (Task 1.3).
//! Windows Credential Manager, macOS Keychain, Linux Secret Service.
//! OAuth tokens and the database field-encryption key live here, never on disk.
//!
//! Keys starting with `internal:` are reserved for the app itself (for example the
//! database key). The webview-facing API (`validate_user_key`) rejects them, so a
//! compromised UI cannot overwrite, delete or probe them.

use keyring::Entry;

const SERVICE: &str = "com.adhic.dayfold";
const INTERNAL_PREFIX: &str = "internal:";
const MAX_KEY_LEN: usize = 128;

#[derive(Debug, thiserror::Error)]
pub enum KeyringError {
    #[error("keyring error: {0}")]
    Keyring(#[from] keyring::Error),
    #[error("invalid secret name")]
    InvalidKey,
}

/// Accepts `[A-Za-z0-9:_.@-]{1,128}` and rejects the reserved `internal:` prefix.
pub fn validate_user_key(key: &str) -> Result<(), KeyringError> {
    let ok_chars = key
        .chars()
        .all(|c| c.is_ascii_alphanumeric() || matches!(c, ':' | '_' | '.' | '@' | '-'));
    if key.is_empty()
        || key.len() > MAX_KEY_LEN
        || !ok_chars
        || key.to_ascii_lowercase().starts_with(INTERNAL_PREFIX)
    {
        return Err(KeyringError::InvalidKey);
    }
    Ok(())
}

pub fn internal_key(name: &str) -> String {
    format!("{INTERNAL_PREFIX}{name}")
}

fn entry(key: &str) -> Result<Entry, KeyringError> {
    Ok(Entry::new(SERVICE, key)?)
}

pub fn set_secret(key: &str, value: &str) -> Result<(), KeyringError> {
    Ok(entry(key)?.set_password(value)?)
}

/// Returns `Ok(None)` when no secret is stored under `key`.
pub fn get_secret(key: &str) -> Result<Option<String>, KeyringError> {
    match entry(key)?.get_password() {
        Ok(v) => Ok(Some(v)),
        Err(keyring::Error::NoEntry) => Ok(None),
        Err(e) => Err(e.into()),
    }
}

/// Deleting a missing secret is not an error.
pub fn delete_secret(key: &str) -> Result<(), KeyringError> {
    match entry(key)?.delete_credential() {
        Ok(()) | Err(keyring::Error::NoEntry) => Ok(()),
        Err(e) => Err(e.into()),
    }
}

/// Key naming convention for provider tokens: `<account_id>:<access|refresh>`.
/// Unused until the OAuth connectors (spec Task 2) land.
#[allow(dead_code)]
pub fn token_key(account_id: &str, kind: &str) -> String {
    format!("{account_id}:{kind}")
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn accepts_token_keys() {
        assert!(validate_user_key(&token_key("acct@example.com", "refresh")).is_ok());
    }

    #[test]
    fn rejects_reserved_empty_long_and_odd_names() {
        assert!(validate_user_key("internal:db-field-key").is_err());
        assert!(validate_user_key("INTERNAL:x").is_err());
        assert!(validate_user_key("").is_err());
        assert!(validate_user_key(&"a".repeat(129)).is_err());
        assert!(validate_user_key("has space").is_err());
        assert!(validate_user_key("../etc").is_err());
    }

    /// Needs a real OS credential store, so it is skipped by default:
    /// `cargo test -- --ignored keyring_roundtrip`
    #[test]
    #[ignore]
    fn keyring_roundtrip() {
        let key = "test:roundtrip";
        set_secret(key, "s3cret").unwrap();
        assert_eq!(get_secret(key).unwrap().as_deref(), Some("s3cret"));
        delete_secret(key).unwrap();
        assert_eq!(get_secret(key).unwrap(), None);
    }
}
