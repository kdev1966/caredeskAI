use crate::commands::auth::{require_role, BCRYPT_COST};
use crate::db::DbState;
use crate::models::auth::SessionStore;
use crate::models::user::{CreateUser, UpdateUser, UserPublic};
use bcrypt::hash;
use tauri::State;

#[tauri::command]
pub fn create_user(state: State<DbState>, session_store: State<SessionStore>, token: String, data: CreateUser) -> Result<UserPublic, String> {
    require_role(&session_store, &token, &["admin"])?;
    let db = state.db.lock().map_err(|e| e.to_string())?;
    let password_hash = hash(&data.password, BCRYPT_COST).map_err(|e| e.to_string())?;

    db.execute(
        "INSERT INTO user (username, password_hash, full_name, role) VALUES (?1, ?2, ?3, ?4)",
        rusqlite::params![data.username, password_hash, data.full_name, data.role],
    )
    .map_err(|e| e.to_string())?;

    let id = db.last_insert_rowid();
    let mut stmt = db
        .prepare("SELECT id, username, full_name, role, is_active, created_at, updated_at FROM user WHERE id = ?1")
        .map_err(|e| e.to_string())?;

    let user = stmt
        .query_row(rusqlite::params![id], |row| {
            Ok(UserPublic {
                id: row.get(0)?,
                username: row.get(1)?,
                full_name: row.get(2)?,
                role: row.get(3)?,
                is_active: row.get(4)?,
                created_at: row.get(5)?,
                updated_at: row.get(6)?,
            })
        })
        .map_err(|e| e.to_string())?;

    Ok(user)
}

#[tauri::command]
pub fn get_user(state: State<DbState>, id: i64) -> Result<UserPublic, String> {
    let db = state.db.lock().map_err(|e| e.to_string())?;
    let mut stmt = db
        .prepare("SELECT id, username, full_name, role, is_active, created_at, updated_at FROM user WHERE id = ?1")
        .map_err(|e| e.to_string())?;

    stmt.query_row(rusqlite::params![id], |row| {
        Ok(UserPublic {
            id: row.get(0)?,
            username: row.get(1)?,
            full_name: row.get(2)?,
            role: row.get(3)?,
            is_active: row.get(4)?,
            created_at: row.get(5)?,
            updated_at: row.get(6)?,
        })
    })
    .map_err(|e| e.to_string())
}

#[tauri::command]
pub fn list_users(state: State<DbState>) -> Result<Vec<UserPublic>, String> {
    let db = state.db.lock().map_err(|e| e.to_string())?;
    let mut stmt = db
        .prepare("SELECT id, username, full_name, role, is_active, created_at, updated_at FROM user ORDER BY created_at DESC")
        .map_err(|e| e.to_string())?;

    let users = stmt
        .query_map([], |row| {
            Ok(UserPublic {
                id: row.get(0)?,
                username: row.get(1)?,
                full_name: row.get(2)?,
                role: row.get(3)?,
                is_active: row.get(4)?,
                created_at: row.get(5)?,
                updated_at: row.get(6)?,
            })
        })
        .map_err(|e| e.to_string())?
        .collect::<Result<Vec<_>, _>>()
        .map_err(|e| e.to_string())?;

    Ok(users)
}

#[tauri::command]
pub fn update_user(state: State<DbState>, session_store: State<SessionStore>, token: String, id: i64, data: UpdateUser) -> Result<UserPublic, String> {
    require_role(&session_store, &token, &["admin"])?;
    let db = state.db.lock().map_err(|e| e.to_string())?;

    if let Some(ref username) = data.username {
        db.execute(
            "UPDATE user SET username = ?1, updated_at = datetime('now') WHERE id = ?2",
            rusqlite::params![username, id],
        )
        .map_err(|e| e.to_string())?;
    }
    if let Some(ref full_name) = data.full_name {
        db.execute(
            "UPDATE user SET full_name = ?1, updated_at = datetime('now') WHERE id = ?2",
            rusqlite::params![full_name, id],
        )
        .map_err(|e| e.to_string())?;
    }
    if let Some(ref role) = data.role {
        db.execute(
            "UPDATE user SET role = ?1, updated_at = datetime('now') WHERE id = ?2",
            rusqlite::params![role, id],
        )
        .map_err(|e| e.to_string())?;
    }
    if let Some(is_active) = data.is_active {
        db.execute(
            "UPDATE user SET is_active = ?1, updated_at = datetime('now') WHERE id = ?2",
            rusqlite::params![is_active, id],
        )
        .map_err(|e| e.to_string())?;
    }

    drop(db);
    get_user(state, id)
}
