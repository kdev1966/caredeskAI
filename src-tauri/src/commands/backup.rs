use crate::commands::auth::validate_session_token;
use crate::db::DbState;
use crate::models::auth::SessionStore;
use chrono::Local;
use rusqlite::backup::Backup;
use serde::Serialize;
use std::time::Duration;
use tauri::State;

// ─── Types ───────────────────────────────────────────────────────────────────

#[derive(Debug, Serialize, Clone)]
pub struct BackupInfo {
    pub name: String,
    pub path: String,
    pub size_bytes: u64,
    pub created_at: String,
}

// ─── Internal helpers ────────────────────────────────────────────────────────

fn backups_dir(app_handle: &tauri::AppHandle) -> Result<std::path::PathBuf, String> {
    use tauri::Manager;
    let app_dir = app_handle
        .path()
        .app_data_dir()
        .map_err(|e| e.to_string())?;
    Ok(app_dir.join("backups"))
}

fn do_backup(db: &rusqlite::Connection, dir: &std::path::Path) -> Result<String, String> {
    std::fs::create_dir_all(dir).map_err(|e| e.to_string())?;

    let timestamp = Local::now().format("%Y-%m-%d_%H%M%S").to_string();
    let file_name = format!("caredesk_backup_{}.db", timestamp);
    let backup_path = dir.join(&file_name);

    let mut dest = rusqlite::Connection::open(&backup_path).map_err(|e| e.to_string())?;
    let backup = Backup::new(db, &mut dest).map_err(|e| e.to_string())?;
    backup
        .run_to_completion(5, Duration::from_millis(250), None)
        .map_err(|e| e.to_string())?;

    rotate_backups(dir, 7)?;

    Ok(backup_path.to_string_lossy().to_string())
}

fn rotate_backups(dir: &std::path::Path, keep: usize) -> Result<(), String> {
    let mut files: Vec<_> = match std::fs::read_dir(dir) {
        Ok(entries) => entries
            .filter_map(|e| e.ok())
            .filter(|e| {
                let n = e.file_name();
                let s = n.to_string_lossy();
                s.starts_with("caredesk_backup_") && s.ends_with(".db")
            })
            .map(|e| e.path())
            .collect(),
        Err(_) => return Ok(()),
    };

    files.sort();
    while files.len() > keep {
        if let Some(oldest) = files.first() {
            let _ = std::fs::remove_file(oldest);
            files.remove(0);
        }
    }
    Ok(())
}

fn should_auto_backup(dir: &std::path::Path) -> bool {
    let mut files: Vec<_> = match std::fs::read_dir(dir) {
        Ok(entries) => entries
            .filter_map(|e| e.ok())
            .filter(|e| {
                let n = e.file_name();
                let s = n.to_string_lossy();
                s.starts_with("caredesk_backup_") && s.ends_with(".db")
            })
            .map(|e| e.path())
            .collect(),
        Err(_) => return true,
    };

    if files.is_empty() {
        return true;
    }

    files.sort();
    let latest = files.last().unwrap();

    if let Ok(meta) = std::fs::metadata(latest) {
        if let Ok(modified) = meta.modified() {
            if let Ok(elapsed) = std::time::SystemTime::now().duration_since(modified) {
                return elapsed.as_secs() > 86_400; // 24 hours
            }
        }
    }
    true
}

/// Called once on startup from a background thread.
pub fn run_auto_backup(app_handle: tauri::AppHandle) {
    use tauri::Manager;

    let app_dir = match app_handle.path().app_data_dir() {
        Ok(d) => d,
        Err(_) => return,
    };
    let dir = app_dir.join("backups");

    if !should_auto_backup(&dir) {
        return;
    }

    let state: tauri::State<DbState> = app_handle.state();
    let db = match state.db.lock() {
        Ok(g) => g,
        Err(_) => return,
    };
    let _ = do_backup(&db, &dir);
}

// ─── Commands ────────────────────────────────────────────────────────────────

#[tauri::command]
pub fn create_backup(
    state: State<DbState>,
    session_store: State<SessionStore>,
    app_handle: tauri::AppHandle,
    token: Option<String>,
) -> Result<String, String> {
    let user_id = token
        .as_deref()
        .map(|t| validate_session_token(&session_store, t).map(|s| s.user_id))
        .transpose()?;
    let db = state.db.lock().map_err(|e| e.to_string())?;
    let dir = backups_dir(&app_handle)?;
    let path = do_backup(&db, &dir)?;

    if let Some(uid) = user_id {
        let _ = db.execute(
            "INSERT INTO audit_log (user_id, action, table_name, details) VALUES (?1, 'backup', 'system', ?2)",
            rusqlite::params![uid, &path],
        );
    }

    Ok(path)
}

#[tauri::command]
pub fn list_backups(app_handle: tauri::AppHandle) -> Result<Vec<BackupInfo>, String> {
    let dir = backups_dir(&app_handle)?;

    let mut infos: Vec<BackupInfo> = match std::fs::read_dir(&dir) {
        Ok(entries) => entries
            .filter_map(|e| e.ok())
            .filter(|e| {
                let n = e.file_name();
                let s = n.to_string_lossy();
                s.starts_with("caredesk_backup_") && s.ends_with(".db")
            })
            .filter_map(|e| {
                let path = e.path();
                let meta = std::fs::metadata(&path).ok()?;
                let modified = meta.modified().ok()?;
                let dt: chrono::DateTime<Local> = modified.into();
                Some(BackupInfo {
                    name: e.file_name().to_string_lossy().to_string(),
                    path: path.to_string_lossy().to_string(),
                    size_bytes: meta.len(),
                    created_at: dt.format("%Y-%m-%d %H:%M:%S").to_string(),
                })
            })
            .collect(),
        Err(_) => vec![],
    };

    infos.sort_by(|a, b| b.name.cmp(&a.name));
    Ok(infos)
}

#[tauri::command]
pub fn restore_backup(
    state: State<DbState>,
    session_store: State<SessionStore>,
    app_handle: tauri::AppHandle,
    token: Option<String>,
    file_path: String,
) -> Result<(), String> {
    let user_id = token
        .as_deref()
        .map(|t| validate_session_token(&session_store, t).map(|s| s.user_id))
        .transpose()?;
    // 1. Integrity check on the backup file
    let source = rusqlite::Connection::open(&file_path).map_err(|e| e.to_string())?;
    let integrity: String = source
        .query_row("PRAGMA integrity_check", [], |row| row.get(0))
        .map_err(|e| e.to_string())?;
    if integrity != "ok" {
        return Err(format!("Fichier corrompu : {}", integrity));
    }

    let mut db = state.db.lock().map_err(|e| e.to_string())?;

    // 2. Safety backup of current DB — in a block so borrows are released before restore
    {
        let dir = backups_dir(&app_handle)?;
        std::fs::create_dir_all(&dir).map_err(|e| e.to_string())?;
        let safety_name = format!(
            "safety_before_restore_{}.db",
            Local::now().format("%Y-%m-%d_%H%M%S")
        );
        let safety_path = dir.join(&safety_name);
        let mut safety_dest =
            rusqlite::Connection::open(&safety_path).map_err(|e| e.to_string())?;
        let safety = Backup::new(&*db, &mut safety_dest).map_err(|e| e.to_string())?;
        safety
            .run_to_completion(5, Duration::from_millis(250), None)
            .map_err(|e| e.to_string())?;
    }

    // 3. Restore: FROM backup file TO current DB — block so Backup drops before audit
    {
        let restore = Backup::new(&source, &mut *db).map_err(|e| e.to_string())?;
        restore
            .run_to_completion(5, Duration::from_millis(250), None)
            .map_err(|e| e.to_string())?;
    }

    // 4. Audit log
    if let Some(uid) = user_id {
        let _ = db.execute(
            "INSERT INTO audit_log (user_id, action, table_name, details) VALUES (?1, 'restore', 'system', ?2)",
            rusqlite::params![uid, &file_path],
        );
    }

    Ok(())
}

#[tauri::command]
pub fn export_database(state: State<DbState>, destination: String) -> Result<(), String> {
    let db = state.db.lock().map_err(|e| e.to_string())?;
    let mut dest = rusqlite::Connection::open(&destination).map_err(|e| e.to_string())?;
    let backup = Backup::new(&*db, &mut dest).map_err(|e| e.to_string())?;
    backup
        .run_to_completion(5, Duration::from_millis(250), None)
        .map_err(|e| e.to_string())
}

#[tauri::command]
pub fn import_database(
    state: State<DbState>,
    session_store: State<SessionStore>,
    token: Option<String>,
    source: String,
) -> Result<(), String> {
    let user_id = token
        .as_deref()
        .map(|t| validate_session_token(&session_store, t).map(|s| s.user_id))
        .transpose()?;
    let source_conn = rusqlite::Connection::open(&source).map_err(|e| e.to_string())?;
    let integrity: String = source_conn
        .query_row("PRAGMA integrity_check", [], |row| row.get(0))
        .map_err(|e| e.to_string())?;
    if integrity != "ok" {
        return Err(format!("Fichier source corrompu : {}", integrity));
    }

    let mut db = state.db.lock().map_err(|e| e.to_string())?;
    {
        let backup = Backup::new(&source_conn, &mut *db).map_err(|e| e.to_string())?;
        backup
            .run_to_completion(5, Duration::from_millis(250), None)
            .map_err(|e| e.to_string())?;
    }

    if let Some(uid) = user_id {
        let _ = db.execute(
            "INSERT INTO audit_log (user_id, action, table_name, details) VALUES (?1, 'import', 'system', ?2)",
            rusqlite::params![uid, &source],
        );
    }

    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::db::make_test_db;

    fn unique_dir(name: &str) -> std::path::PathBuf {
        let pid = std::process::id();
        std::env::temp_dir().join(format!("caredesk_{}_{}", name, pid))
    }

    #[test]
    fn test_create_backup() {
        let conn = make_test_db();
        conn.execute("INSERT INTO patient (ref_number, first_name, last_name, insurance_type) VALUES ('PAT-T-0001', 'Test', 'Patient', 'private')", []).unwrap();
        let dir = unique_dir("backup");
        std::fs::create_dir_all(&dir).unwrap();
        let result = do_backup(&conn, &dir);
        assert!(result.is_ok(), "Backup should succeed: {:?}", result.err());
        let path = std::path::PathBuf::from(result.unwrap());
        assert!(path.exists(), "Backup file should exist");
        let _ = std::fs::remove_dir_all(&dir);
    }

    #[test]
    fn test_backup_rotation() {
        let dir = unique_dir("rotation");
        std::fs::create_dir_all(&dir).unwrap();
        for i in 1..=9u32 {
            let f = dir.join(format!("caredesk_backup_2026-01-{:02}_090000.db", i));
            std::fs::write(&f, b"dummy").unwrap();
        }
        rotate_backups(&dir, 7).unwrap();
        let count = std::fs::read_dir(&dir).unwrap()
            .filter_map(|e| e.ok())
            .filter(|e| {
                let n = e.file_name();
                let s = n.to_string_lossy();
                s.starts_with("caredesk_backup_") && s.ends_with(".db")
            })
            .count();
        assert_eq!(count, 7, "Should retain exactly 7 backups, got {}", count);
        let _ = std::fs::remove_dir_all(&dir);
    }

    #[test]
    fn test_restore_backup_integrity() {
        let conn = make_test_db();
        conn.execute("INSERT INTO patient (ref_number, first_name, last_name, insurance_type) VALUES ('PAT-T-0001', 'Test', 'Patient', 'private')", []).unwrap();
        let dir = unique_dir("restore");
        std::fs::create_dir_all(&dir).unwrap();
        let backup_path = do_backup(&conn, &dir).unwrap();
        let backup_conn = rusqlite::Connection::open(&backup_path).unwrap();
        let integrity: String = backup_conn.query_row("PRAGMA integrity_check", [], |r| r.get(0)).unwrap();
        assert_eq!(integrity, "ok");
        let count: i64 = backup_conn.query_row("SELECT COUNT(*) FROM patient", [], |r| r.get(0)).unwrap();
        assert_eq!(count, 1);
        let _ = std::fs::remove_dir_all(&dir);
    }
}
