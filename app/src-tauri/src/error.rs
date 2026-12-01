use serde::{Serialize, Serializer};

use crate::crypto::CryptoError;
use crate::keyring_service::KeyringError;

#[derive(Debug, thiserror::Error)]
pub enum AppError {
    #[error("database error: {0}")]
    Db(#[from] rusqlite::Error),
    #[error(transparent)]
    Crypto(#[from] CryptoError),
    #[error(transparent)]
    Keyring(#[from] KeyringError),
    #[error("not found: {0}")]
    NotFound(String),
    #[error("invalid input: {0}")]
    Invalid(String),
    #[error("application state is unavailable")]
    Lock,
    #[error("Outlook: {0}")]
    Outlook(String),
    #[error("Vault is locked")]
    VaultLocked,
    #[error("Vault is not set up")]
    VaultNotSetUp,
    #[error("Incorrect username or password")]
    VaultAuth,
    #[error("Too many attempts. Try again in {0} seconds.")]
    VaultThrottled(u64),
}

pub type AppResult<T> = Result<T, AppError>;

/// Tauri sends command errors to the UI as a plain string.
impl Serialize for AppError {
    fn serialize<S: Serializer>(&self, s: S) -> Result<S::Ok, S::Error> {
        s.serialize_str(&self.to_string())
    }
}
