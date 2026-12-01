//! Column-level encryption (replaces SQLCipher, see specs/design.md section 2).
//! Sensitive text columns are stored as base64(nonce || AES-256-GCM ciphertext).
//! The 256-bit key is generated once and kept in the OS keyring.

use aes_gcm::{
    aead::{Aead, KeyInit},
    Aes256Gcm, Nonce,
};
use base64::{engine::general_purpose::STANDARD as B64, Engine};
use rand::{rngs::OsRng, RngCore};

use crate::keyring_service;

const DB_KEY_NAME: &str = "db-field-key";

#[derive(Debug, thiserror::Error)]
pub enum CryptoError {
    #[error(transparent)]
    Keyring(#[from] keyring_service::KeyringError),
    #[error("invalid key material")]
    BadKey,
    #[error("decryption failed")]
    Decrypt,
}

pub struct FieldCipher(Aes256Gcm);

impl FieldCipher {
    pub fn from_key(key: &[u8; 32]) -> Self {
        Self(Aes256Gcm::new(key.into()))
    }

    /// Loads the key from the OS keyring, creating it on first run.
    pub fn from_keyring() -> Result<Self, CryptoError> {
        let name = keyring_service::internal_key(DB_KEY_NAME);
        let key = match keyring_service::get_secret(&name)? {
            Some(b64) => B64.decode(b64).map_err(|_| CryptoError::BadKey)?,
            None => {
                let mut k = [0u8; 32];
                OsRng.fill_bytes(&mut k);
                keyring_service::set_secret(&name, &B64.encode(k))?;
                k.to_vec()
            }
        };
        let key: [u8; 32] = key.try_into().map_err(|_| CryptoError::BadKey)?;
        Ok(Self::from_key(&key))
    }

    pub fn encrypt(&self, plaintext: &str) -> String {
        let mut nonce = [0u8; 12];
        OsRng.fill_bytes(&mut nonce);
        let ct = self
            .0
            .encrypt(Nonce::from_slice(&nonce), plaintext.as_bytes())
            .expect("AES-GCM encryption cannot fail for in-memory input");
        let mut out = nonce.to_vec();
        out.extend(ct);
        B64.encode(out)
    }

    pub fn decrypt(&self, encoded: &str) -> Result<String, CryptoError> {
        let raw = B64.decode(encoded).map_err(|_| CryptoError::Decrypt)?;
        if raw.len() < 12 {
            return Err(CryptoError::Decrypt);
        }
        let (nonce, ct) = raw.split_at(12);
        let pt = self
            .0
            .decrypt(Nonce::from_slice(nonce), ct)
            .map_err(|_| CryptoError::Decrypt)?;
        String::from_utf8(pt).map_err(|_| CryptoError::Decrypt)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn roundtrip_and_unique_nonce() {
        let c = FieldCipher::from_key(&[7u8; 32]);
        let a = c.encrypt("hello");
        let b = c.encrypt("hello");
        assert_ne!(a, b);
        assert_eq!(c.decrypt(&a).unwrap(), "hello");
    }

    #[test]
    fn wrong_key_fails() {
        let a = FieldCipher::from_key(&[1u8; 32]).encrypt("secret");
        assert!(FieldCipher::from_key(&[2u8; 32]).decrypt(&a).is_err());
    }
}
