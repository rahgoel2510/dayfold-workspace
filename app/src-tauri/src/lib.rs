mod crypto;
mod db;
mod error;
mod keyring_service;
mod models;
mod outlook;
mod repo;
mod triage;
mod vault;

#[cfg(test)]
mod negative_tests;

use std::sync::Mutex;
use std::time::{Duration, SystemTime, UNIX_EPOCH};

use tauri::{Emitter, Manager, State};
use tauri_plugin_global_shortcut::{Code, GlobalShortcutExt, Modifiers, Shortcut, ShortcutState};
use zeroize::Zeroizing;

use error::{AppError, AppResult};
use models::{ActionItemDto, CreateActionItemDto, PlanStateDto, UpdateActionItemDto};
use repo::Repo;
use vault::{VaultEntry, VaultEntryInput, VaultEntrySummary, VaultStatus};

pub struct AppState {
    db: Mutex<rusqlite::Connection>,
    cipher: crypto::FieldCipher,
    vault: Mutex<vault::Session>,
}

impl AppState {
    fn with_repo<T>(&self, f: impl FnOnce(&Repo) -> AppResult<T>) -> AppResult<T> {
        let conn = self.db.lock().map_err(|_| AppError::Lock)?;
        f(&Repo::new(&conn, &self.cipher))
    }

    /// Lock order is always vault, then database.
    fn with_vault<T>(
        &self,
        f: impl FnOnce(&mut vault::Session, &rusqlite::Connection) -> AppResult<T>,
    ) -> AppResult<T> {
        let mut session = self.vault.lock().map_err(|_| AppError::Lock)?;
        let conn = self.db.lock().map_err(|_| AppError::Lock)?;
        f(&mut session, &conn)
    }
}

fn now() -> i64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_secs() as i64)
        .unwrap_or(0)
}

// ---- plan -------------------------------------------------------------------

#[tauri::command]
fn get_plan_state(state: State<'_, AppState>) -> AppResult<PlanStateDto> {
    state.with_repo(|r| r.plan_state(now()))
}

#[tauri::command]
async fn sync_outlook(state: State<'_, AppState>, days: Option<u32>) -> AppResult<PlanStateDto> {
    let days = days.unwrap_or(7).clamp(1, 30);
    let emails =
        tauri::async_runtime::spawn_blocking(move || outlook::list_recent(days, 1000, 400))
            .await
            .map_err(|e| AppError::Outlook(e.to_string()))??;
    state.with_repo(|r| {
        r.ingest_outlook(&emails, days, chrono::Local::now())?;
        r.plan_state(now())
    })
}

#[tauri::command]
async fn open_in_outlook(entry_id: String) -> AppResult<()> {
    tauri::async_runtime::spawn_blocking(move || outlook::open_item(&entry_id))
        .await
        .map_err(|e| AppError::Outlook(e.to_string()))?
}

/// Only https links on Microsoft's Teams hosts may be handed to the OS.
fn is_teams_link(url: &str) -> bool {
    const ALLOWED: [&str; 2] = [
        "https://teams.microsoft.com/",
        "https://teams.cloud.microsoft/",
    ];
    ALLOWED.iter().any(|p| url.starts_with(p)) && !url.chars().any(|c| c.is_control() || c == '"')
}

/// Opens a link in its native app (Teams). Only https links to Microsoft Teams are allowed.
#[tauri::command]
fn open_external(url: String) -> AppResult<()> {
    if !is_teams_link(&url) {
        return Err(AppError::Invalid(
            "only Microsoft Teams links can be opened".into(),
        ));
    }
    #[cfg(windows)]
    {
        // explorer.exe hands the URL to the registered handler (Teams or the browser).
        std::process::Command::new("explorer.exe")
            .arg(&url)
            .spawn()
            .map_err(|e| AppError::Invalid(e.to_string()))?;
    }
    #[cfg(target_os = "macos")]
    std::process::Command::new("open")
        .arg(&url)
        .spawn()
        .map_err(|e| AppError::Invalid(e.to_string()))?;
    #[cfg(all(unix, not(target_os = "macos")))]
    std::process::Command::new("xdg-open")
        .arg(&url)
        .spawn()
        .map_err(|e| AppError::Invalid(e.to_string()))?;
    Ok(())
}

#[tauri::command]
fn clear_message(state: State<'_, AppState>, message_id: String) -> AppResult<()> {
    state.with_repo(|r| r.clear_message(&message_id))
}

#[tauri::command]
fn defer_message(state: State<'_, AppState>, message_id: String, until: i64) -> AppResult<()> {
    state.with_repo(|r| r.defer_message(&message_id, until))
}

#[tauri::command]
fn create_action_item(
    state: State<'_, AppState>,
    payload: CreateActionItemDto,
) -> AppResult<ActionItemDto> {
    state.with_repo(|r| r.create_action_item(&payload))
}

#[tauri::command]
fn update_action_item(
    state: State<'_, AppState>,
    id: String,
    payload: UpdateActionItemDto,
) -> AppResult<ActionItemDto> {
    state.with_repo(|r| r.update_action_item(&id, &payload))
}

#[tauri::command]
fn delete_action_item(state: State<'_, AppState>, id: String) -> AppResult<()> {
    state.with_repo(|r| r.delete_action_item(&id))
}

#[tauri::command]
fn toggle_action_item(
    state: State<'_, AppState>,
    id: String,
    completed: bool,
) -> AppResult<ActionItemDto> {
    state.with_repo(|r| r.toggle_action_item(&id, completed, now()))
}

// ---- vault ------------------------------------------------------------------
// Passwords arriving over IPC are wrapped in `Zeroizing` so they are wiped after use.

#[tauri::command]
fn vault_status(state: State<'_, AppState>) -> AppResult<VaultStatus> {
    state.with_vault(|s, c| s.status(c))
}

#[tauri::command]
fn vault_setup(
    state: State<'_, AppState>,
    username: String,
    password: String,
) -> AppResult<VaultStatus> {
    let password = Zeroizing::new(password);
    state.with_vault(|s, c| {
        s.setup(c, &username, &password)?;
        s.status(c)
    })
}

#[tauri::command]
fn vault_unlock(
    state: State<'_, AppState>,
    username: String,
    password: String,
) -> AppResult<VaultStatus> {
    let password = Zeroizing::new(password);
    state.with_vault(|s, c| {
        s.unlock(c, &username, &password)?;
        s.status(c)
    })
}

#[tauri::command]
fn vault_lock(state: State<'_, AppState>) -> AppResult<()> {
    state.with_vault(|s, _| {
        s.lock();
        Ok(())
    })
}

#[tauri::command]
fn vault_touch(state: State<'_, AppState>) -> AppResult<()> {
    state.with_vault(|s, _| s.touch())
}

#[tauri::command]
fn vault_change_credentials(
    state: State<'_, AppState>,
    current_username: String,
    current_password: String,
    new_username: String,
    new_password: String,
) -> AppResult<VaultStatus> {
    let current_password = Zeroizing::new(current_password);
    let new_password = Zeroizing::new(new_password);
    state.with_vault(|s, c| {
        s.change_credentials(
            c,
            &current_username,
            &current_password,
            &new_username,
            &new_password,
        )?;
        s.status(c)
    })
}

#[tauri::command]
fn vault_list(state: State<'_, AppState>) -> AppResult<Vec<VaultEntrySummary>> {
    state.with_vault(|s, c| s.key(|k| vault::list(c, k)))
}

#[tauri::command]
fn vault_get(state: State<'_, AppState>, id: String) -> AppResult<VaultEntry> {
    state.with_vault(|s, c| s.key(|k| vault::get(c, k, &id)))
}

#[tauri::command]
fn vault_save(state: State<'_, AppState>, entry: VaultEntryInput) -> AppResult<VaultEntry> {
    state.with_vault(|s, c| s.key(|k| vault::save(c, k, entry)))
}

#[tauri::command]
fn vault_delete(state: State<'_, AppState>, id: String) -> AppResult<()> {
    state.with_vault(|s, c| s.key(|_| vault::delete(c, &id)))
}

// ---- keyring (write-only from the UI) ---------------------------------------

#[tauri::command]
fn store_secret(key: String, value: String) -> AppResult<()> {
    let value = Zeroizing::new(value);
    keyring_service::validate_user_key(&key)?;
    Ok(keyring_service::set_secret(&key, &value)?)
}

#[tauri::command]
fn has_secret(key: String) -> AppResult<bool> {
    keyring_service::validate_user_key(&key)?;
    Ok(keyring_service::get_secret(&key)?.is_some())
}

#[tauri::command]
fn delete_secret(key: String) -> AppResult<()> {
    keyring_service::validate_user_key(&key)?;
    Ok(keyring_service::delete_secret(&key)?)
}

/// Quick-capture hotkey: Ctrl+Shift+Space (Cmd+Shift+Space on macOS).
fn capture_shortcut() -> Shortcut {
    #[cfg(target_os = "macos")]
    let mods = Modifiers::SUPER | Modifiers::SHIFT;
    #[cfg(not(target_os = "macos"))]
    let mods = Modifiers::CONTROL | Modifiers::SHIFT;
    Shortcut::new(Some(mods), Code::Space)
}

/// Shows the small capture window over whatever app is active, or hides it again.
fn toggle_capture(app: &tauri::AppHandle) {
    let Some(win) = app.get_webview_window("capture") else {
        return;
    };
    if win.is_visible().unwrap_or(false) {
        let _ = win.hide();
    } else {
        let _ = win.center();
        let _ = win.show();
        let _ = win.set_focus();
        let _ = win.emit("capture-open", ());
    }
}

/// Called by the capture window after it saves (or cancels): hides it and, when
/// something was saved, tells the main window to reload.
#[tauri::command]
fn finish_capture(app: tauri::AppHandle, saved: bool) {
    if let Some(win) = app.get_webview_window("capture") {
        let _ = win.hide();
    }
    if saved {
        let _ = app.emit_to("main", "plan-changed", ());
    }
}

pub fn run() {
    let shortcut = capture_shortcut();
    tauri::Builder::default()
        .plugin(
            tauri_plugin_global_shortcut::Builder::new()
                .with_handler(move |app, pressed, event| {
                    if event.state() == ShortcutState::Pressed && pressed == &shortcut {
                        toggle_capture(app);
                    }
                })
                .build(),
        )
        .on_window_event(|window, event| match event {
            // The hidden capture window must not keep the app alive after the main one closes.
            tauri::WindowEvent::Destroyed if window.label() == "main" => {
                window.app_handle().exit(0);
            }
            // Dismiss the capture box when it loses focus.
            tauri::WindowEvent::Focused(false) if window.label() == "capture" => {
                let _ = window.hide();
            }
            _ => {}
        })
        .setup(move |app| {
            if let Err(e) = app.global_shortcut().register(shortcut) {
                // Another app may own the hotkey. Quick capture is optional, so keep running.
                eprintln!("quick-capture shortcut unavailable: {e}");
            }
            let dir = app.path().app_data_dir()?;
            std::fs::create_dir_all(&dir)?;
            let conn = db::open(&dir.join("dayfold.db"))?;
            // The throwaway admin/admin vault exists only in debug builds and only on request,
            // because debug and release builds share one app-data folder.
            #[cfg(debug_assertions)]
            if std::env::var_os("DAYFOLD_TEST_VAULT").is_some_and(|v| v == "1") {
                vault::seed_test_credentials(&conn)?;
            }
            #[cfg(not(debug_assertions))]
            vault::purge_empty_test_vault(&conn)?;
            let cipher = crypto::FieldCipher::from_keyring()?;
            app.manage(AppState {
                db: Mutex::new(conn),
                cipher,
                vault: Mutex::new(vault::Session::default()),
            });

            // Auto-lock: drop the vault key after inactivity and tell the UI.
            let handle = app.handle().clone();
            std::thread::spawn(move || loop {
                std::thread::sleep(Duration::from_secs(2));
                let state = handle.state::<AppState>();
                let locked_now = state.vault.lock().map(|mut s| s.expire()).unwrap_or(false);
                if locked_now {
                    let _ = handle.emit("vault-locked", ());
                }
            });
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            get_plan_state,
            sync_outlook,
            open_in_outlook,
            open_external,
            clear_message,
            defer_message,
            create_action_item,
            update_action_item,
            delete_action_item,
            toggle_action_item,
            vault_status,
            vault_setup,
            vault_unlock,
            vault_lock,
            vault_touch,
            vault_change_credentials,
            vault_list,
            vault_get,
            vault_save,
            vault_delete,
            store_secret,
            has_secret,
            delete_secret,
            finish_capture
        ])
        .run(tauri::generate_context!())
        .expect("error while running Dayfold");
}
