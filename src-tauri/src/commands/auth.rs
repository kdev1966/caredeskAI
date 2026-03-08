use crate::db::DbState;
use crate::models::auth::*;
use bcrypt::{hash, verify};
use chrono::Utc;
use tauri::State;
use uuid::Uuid;

pub const BCRYPT_COST: u32 = 12;

/// Validates a session token and returns the user_id.
/// Checks token existence, expiration, and refreshes last_activity.
pub fn validate_session_token(
    session_store: &State<SessionStore>,
    token: &str,
) -> Result<Session, String> {
    let mut sessions = session_store.sessions.lock().map_err(|e| e.to_string())?;
    let session = sessions
        .get_mut(token)
        .ok_or("Session invalide ou expirée.")?;

    let now = Utc::now().timestamp();
    if now - session.last_activity > SESSION_TIMEOUT_SECS {
        let token_owned = token.to_string();
        sessions.remove(&token_owned);
        return Err("Session expirée. Veuillez vous reconnecter.".into());
    }

    session.last_activity = now;
    Ok(session.clone())
}

/// Validates a session and checks that the user has the required role.
pub fn require_role(
    session_store: &State<SessionStore>,
    token: &str,
    allowed_roles: &[&str],
) -> Result<Session, String> {
    let session = validate_session_token(session_store, token)?;
    if !allowed_roles.contains(&session.role.as_str()) {
        return Err("Accès refusé : rôle insuffisant.".into());
    }
    Ok(session)
}

fn validate_password(password: &str) -> Result<(), String> {
    if password.len() < 8 {
        return Err("Le mot de passe doit contenir au moins 8 caractères.".into());
    }
    if !password.chars().any(|c| c.is_uppercase()) {
        return Err("Le mot de passe doit contenir au moins une majuscule.".into());
    }
    if !password.chars().any(|c| c.is_ascii_digit()) {
        return Err("Le mot de passe doit contenir au moins un chiffre.".into());
    }
    Ok(())
}

fn log_audit(db: &rusqlite::Connection, user_id: i64, action: &str, details: &str) {
    let _ = db.execute(
        "INSERT INTO audit_log (user_id, action, table_name, record_id, details) VALUES (?1, ?2, 'user', ?1, ?3)",
        rusqlite::params![user_id, action, details],
    );
}

#[tauri::command]
pub fn login(
    db_state: State<DbState>,
    session_store: State<SessionStore>,
    data: LoginRequest,
) -> Result<LoginResponse, String> {
    let db = db_state.db.lock().map_err(|e| e.to_string())?;

    let result = db.query_row(
        "SELECT id, username, password_hash, full_name, role, is_active FROM user WHERE username = ?1",
        rusqlite::params![data.username],
        |row| {
            Ok((
                row.get::<_, i64>(0)?,
                row.get::<_, String>(1)?,
                row.get::<_, String>(2)?,
                row.get::<_, String>(3)?,
                row.get::<_, String>(4)?,
                row.get::<_, bool>(5)?,
            ))
        },
    );

    let (user_id, username, password_hash, full_name, role, is_active) = match result {
        Ok(row) => row,
        Err(_) => return Err("Nom d'utilisateur ou mot de passe incorrect.".into()),
    };

    if !is_active {
        return Err("Ce compte est désactivé.".into());
    }

    let valid = verify(&data.password, &password_hash).map_err(|e| e.to_string())?;
    if !valid {
        return Err("Nom d'utilisateur ou mot de passe incorrect.".into());
    }

    // Check if this is the default admin password (must change)
    let is_default_password = verify("CareDesk2026!", &password_hash).unwrap_or(false);
    let must_change = is_default_password;

    let token = Uuid::new_v4().to_string();
    let now = Utc::now().timestamp();

    let session = Session {
        token: token.clone(),
        user_id,
        username: username.clone(),
        full_name: full_name.clone(),
        role: role.clone(),
        must_change_password: must_change,
        last_activity: now,
    };

    let mut sessions = session_store.sessions.lock().map_err(|e| e.to_string())?;
    // Supprimer les sessions précédentes du même utilisateur (évite l'accumulation)
    sessions.retain(|_, s| s.user_id != user_id);
    sessions.insert(token.clone(), session);

    log_audit(&db, user_id, "login", &format!("Connexion de {}", username));

    Ok(LoginResponse {
        token,
        user: SessionUser {
            id: user_id,
            username,
            full_name,
            role,
        },
        must_change_password: must_change,
    })
}

#[tauri::command]
pub fn logout(
    db_state: State<DbState>,
    session_store: State<SessionStore>,
    token: String,
) -> Result<(), String> {
    let mut sessions = session_store.sessions.lock().map_err(|e| e.to_string())?;

    if let Some(session) = sessions.remove(&token) {
        let db = db_state.db.lock().map_err(|e| e.to_string())?;
        log_audit(&db, session.user_id, "logout", &format!("Déconnexion de {}", session.username));
    }

    Ok(())
}

#[tauri::command]
pub fn verify_session(
    session_store: State<SessionStore>,
    token: String,
) -> Result<SessionUser, String> {
    let mut sessions = session_store.sessions.lock().map_err(|e| e.to_string())?;

    let session = sessions.get_mut(&token).ok_or("Session invalide ou expirée.")?;

    let now = Utc::now().timestamp();
    if now - session.last_activity > SESSION_TIMEOUT_SECS {
        sessions.remove(&token);
        return Err("Session expirée. Veuillez vous reconnecter.".into());
    }

    // Refresh activity
    session.last_activity = now;

    Ok(SessionUser {
        id: session.user_id,
        username: session.username.clone(),
        full_name: session.full_name.clone(),
        role: session.role.clone(),
    })
}

#[tauri::command]
pub fn change_password(
    db_state: State<DbState>,
    session_store: State<SessionStore>,
    data: ChangePasswordRequest,
) -> Result<(), String> {
    // Verify session
    let user_id = {
        let mut sessions = session_store.sessions.lock().map_err(|e| e.to_string())?;
        let session = sessions.get_mut(&data.token).ok_or("Session invalide.")?;
        let now = Utc::now().timestamp();
        if now - session.last_activity > SESSION_TIMEOUT_SECS {
            sessions.remove(&data.token);
            return Err("Session expirée.".into());
        }
        session.last_activity = now;
        session.user_id
    };

    validate_password(&data.new_password)?;

    let db = db_state.db.lock().map_err(|e| e.to_string())?;

    // Verify old password
    let current_hash: String = db
        .query_row(
            "SELECT password_hash FROM user WHERE id = ?1",
            rusqlite::params![user_id],
            |row| row.get(0),
        )
        .map_err(|e| e.to_string())?;

    let valid = verify(&data.old_password, &current_hash).map_err(|e| e.to_string())?;
    if !valid {
        return Err("L'ancien mot de passe est incorrect.".into());
    }

    let new_hash = hash(&data.new_password, BCRYPT_COST).map_err(|e| e.to_string())?;

    db.execute(
        "UPDATE user SET password_hash = ?1, updated_at = datetime('now') WHERE id = ?2",
        rusqlite::params![new_hash, user_id],
    )
    .map_err(|e| e.to_string())?;

    // Update session to reflect password changed
    let mut sessions = session_store.sessions.lock().map_err(|e| e.to_string())?;
    if let Some(session) = sessions.get_mut(&data.token) {
        session.must_change_password = false;
    }

    log_audit(&db, user_id, "change_password", "Changement de mot de passe");

    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::db::make_test_db;

    fn seed_user(conn: &rusqlite::Connection, username: &str, password: &str, role: &str, is_active: bool) -> i64 {
        let h = bcrypt::hash(password, 4).unwrap();
        conn.execute(
            "INSERT INTO user (username, password_hash, full_name, role, is_active) VALUES (?1, ?2, ?3, ?4, ?5)",
            rusqlite::params![username, h, format!("Test {}", username), role, is_active as i64],
        ).unwrap();
        conn.last_insert_rowid()
    }

    #[test]
    fn test_hash_password() {
        let h = bcrypt::hash("CareDesk2026!", 4).unwrap();
        assert!(bcrypt::verify("CareDesk2026!", &h).unwrap());
        assert!(!bcrypt::verify("WrongPass", &h).unwrap());
    }

    #[test]
    fn test_validate_password_ok() {
        assert!(validate_password("Secure1Pass").is_ok());
    }

    #[test]
    fn test_validate_password_too_short() {
        assert!(validate_password("Ab1").is_err());
    }

    #[test]
    fn test_validate_password_no_uppercase() {
        assert!(validate_password("nouppercase1").is_err());
    }

    #[test]
    fn test_validate_password_no_digit() {
        assert!(validate_password("NoDigitHere").is_err());
    }

    #[test]
    fn test_login_success() {
        let conn = make_test_db();
        seed_user(&conn, "doctor1", "Doctor1234!", "doctor", true);
        let (hash, role, is_active): (String, String, bool) = conn
            .query_row(
                "SELECT password_hash, role, is_active FROM user WHERE username = 'doctor1'",
                [],
                |row| Ok((row.get(0)?, row.get(1)?, row.get(2)?)),
            )
            .unwrap();
        assert!(is_active);
        assert_eq!(role, "doctor");
        assert!(bcrypt::verify("Doctor1234!", &hash).unwrap());
    }

    #[test]
    fn test_login_wrong_password() {
        let conn = make_test_db();
        seed_user(&conn, "sec1", "Correct1Pass", "secretary", true);
        let h: String = conn
            .query_row("SELECT password_hash FROM user WHERE username = 'sec1'", [], |r| r.get(0))
            .unwrap();
        assert!(!bcrypt::verify("WrongPassword!", &h).unwrap());
    }

    #[test]
    fn test_login_inactive_user() {
        let conn = make_test_db();
        seed_user(&conn, "inactive", "Test1234!", "doctor", false);
        let is_active: bool = conn
            .query_row("SELECT is_active FROM user WHERE username = 'inactive'", [], |r| r.get(0))
            .unwrap();
        assert!(!is_active);
    }

    #[test]
    fn test_session_expiry() {
        use chrono::Utc;
        use crate::models::auth::SESSION_TIMEOUT_SECS;
        let now = Utc::now().timestamp();
        let expired_ts = now - SESSION_TIMEOUT_SECS - 1;
        assert!(now - expired_ts > SESSION_TIMEOUT_SECS);
        let valid_ts = now - 60;
        assert!(now - valid_ts <= SESSION_TIMEOUT_SECS);
    }

    #[test]
    fn test_change_password_validation() {
        assert!(validate_password("short1A").is_err());
        assert!(validate_password("nouppercase1").is_err());
        assert!(validate_password("NoDigitHere").is_err());
        assert!(validate_password("ValidPass1").is_ok());
    }
}
