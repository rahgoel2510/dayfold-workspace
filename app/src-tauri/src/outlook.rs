//! Reads the local classic Outlook client through COM automation (Windows only).
//! Uses the same PowerShell script as the MCP server, so both stay in step.
//! Parameters travel as environment variables; nothing is interpolated into the script.

use serde::Deserialize;

use crate::error::{AppError, AppResult};

#[derive(Debug, Clone, Default, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct OutlookEmail {
    pub entry_id: String,
    pub subject: String,
    pub sender_name: String,
    pub sender_email: String,
    /// ISO 8601 (UTC)
    pub received_at: String,
    pub unread: bool,
    /// 0 low, 1 normal, 2 high
    pub importance: i64,
    pub has_attachments: bool,
    pub flagged: bool,
    pub preview: String,
}

/// Outlook EntryIDs are hex strings.
pub fn is_entry_id(id: &str) -> bool {
    (16..=1024).contains(&id.len()) && id.bytes().all(|b| b.is_ascii_hexdigit())
}

#[cfg(windows)]
fn run(action: &str, env: &[(&str, String)]) -> AppResult<Vec<u8>> {
    use base64::{engine::general_purpose::STANDARD as B64, Engine};
    use std::os::windows::process::CommandExt;

    const SCRIPT: &str = include_str!("../../mcp-servers/outlook-local/scripts/outlook.ps1");
    const CREATE_NO_WINDOW: u32 = 0x0800_0000;

    let utf16: Vec<u8> = SCRIPT.encode_utf16().flat_map(u16::to_le_bytes).collect();
    let encoded = B64.encode(utf16);

    let mut cmd = std::process::Command::new("powershell.exe");
    cmd.args(["-NoProfile", "-NonInteractive", "-EncodedCommand", &encoded])
        .env("DAYFOLD_ACTION", action)
        .creation_flags(CREATE_NO_WINDOW);
    for (k, v) in env {
        cmd.env(k, v);
    }
    let out = cmd
        .output()
        .map_err(|e| AppError::Outlook(format!("could not start PowerShell: {e}")))?;

    if !out.status.success() {
        let msg = String::from_utf8_lossy(&out.stderr).trim().to_string();
        return Err(AppError::Outlook(if msg.is_empty() {
            "automation failed. Is classic Outlook installed and set up?".into()
        } else {
            msg
        }));
    }
    Ok(out
        .stdout
        .strip_prefix(&[0xEF, 0xBB, 0xBF])
        .unwrap_or(&out.stdout)
        .to_vec())
}

#[cfg(not(windows))]
fn run(_action: &str, _env: &[(&str, String)]) -> AppResult<Vec<u8>> {
    Err(AppError::Outlook(
        "local Outlook is available on Windows only".into(),
    ))
}

pub fn list_recent(days: u32, limit: u32, preview_chars: u32) -> AppResult<Vec<OutlookEmail>> {
    let body = run(
        "list_recent",
        &[
            ("DAYFOLD_DAYS", days.to_string()),
            ("DAYFOLD_LIMIT", limit.to_string()),
            ("DAYFOLD_CHARS", preview_chars.to_string()),
        ],
    )?;
    serde_json::from_slice(&body).map_err(|_| AppError::Outlook("unreadable output".into()))
}

/// Opens the actual item in its own Outlook window.
pub fn open_item(entry_id: &str) -> AppResult<()> {
    if !is_entry_id(entry_id) {
        return Err(AppError::Invalid("not an Outlook item id".into()));
    }
    run("display", &[("DAYFOLD_ENTRY_ID", entry_id.to_string())]).map(|_| ())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn entry_id_validation() {
        assert!(is_entry_id("00000000A1B2C3D4E5F60718293A4B5C"));
        assert!(!is_entry_id("abc"));
        assert!(!is_entry_id("00000000A1B2C3D4E5F60718293A4B5C & calc"));
    }
}
