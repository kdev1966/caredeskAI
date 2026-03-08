use crate::commands::auth::require_role;
use crate::db::DbState;
use crate::models::audit::{AuditFilters, AuditLog};
use crate::models::auth::SessionStore;
use crate::models::patient::PaginatedResponse;
use tauri::State;

#[tauri::command]
pub fn get_audit_logs(
    state: State<DbState>,
    session_store: State<SessionStore>,
    token: String,
    filters: AuditFilters,
) -> Result<PaginatedResponse<AuditLog>, String> {
    require_role(&session_store, &token, &["admin"])?;
    let db = state.db.lock().map_err(|e| e.to_string())?;

    let page = filters.page.unwrap_or(1);
    let per_page = filters.per_page.unwrap_or(20);
    let offset = (page - 1) * per_page;

    // Use nullable parameters for optional filters (NULL = no filter)
    let total: i64 = db
        .query_row(
            "SELECT COUNT(*) FROM audit_log
             WHERE (?1 IS NULL OR user_id = ?1)
               AND (?2 IS NULL OR action = ?2)
               AND (?3 IS NULL OR table_name = ?3)
               AND (?4 IS NULL OR date(created_at) >= ?4)
               AND (?5 IS NULL OR date(created_at) <= ?5)",
            rusqlite::params![
                filters.user_id,
                filters.action,
                filters.table_name,
                filters.date_from,
                filters.date_to
            ],
            |row| row.get(0),
        )
        .map_err(|e| e.to_string())?;

    let mut stmt = db
        .prepare(
            "SELECT a.id, a.user_id, u.full_name, a.action, a.table_name, a.record_id, a.details, a.created_at
             FROM audit_log a
             LEFT JOIN user u ON u.id = a.user_id
             WHERE (?1 IS NULL OR a.user_id = ?1)
               AND (?2 IS NULL OR a.action = ?2)
               AND (?3 IS NULL OR a.table_name = ?3)
               AND (?4 IS NULL OR date(a.created_at) >= ?4)
               AND (?5 IS NULL OR date(a.created_at) <= ?5)
             ORDER BY a.created_at DESC
             LIMIT ?6 OFFSET ?7",
        )
        .map_err(|e| e.to_string())?;

    let result = stmt
        .query_map(
            rusqlite::params![
                filters.user_id,
                filters.action,
                filters.table_name,
                filters.date_from,
                filters.date_to,
                per_page,
                offset
            ],
            |row| {
                Ok(AuditLog {
                    id: row.get(0)?,
                    user_id: row.get(1)?,
                    user_name: row.get(2)?,
                    action: row.get(3)?,
                    table_name: row.get(4)?,
                    record_id: row.get(5)?,
                    details: row.get(6)?,
                    created_at: row.get(7)?,
                })
            },
        )
        .map_err(|e| e.to_string())?
        .collect::<Result<Vec<_>, _>>()
        .map_err(|e| e.to_string())?;

    Ok(PaginatedResponse {
        data: result,
        total,
        page,
        per_page,
    })
}

#[cfg(test)]
mod tests {
    use crate::db::make_test_db;

    fn seed_user(conn: &rusqlite::Connection) -> i64 {
        let h = bcrypt::hash("Test1234!", 4).unwrap();
        conn.execute("INSERT INTO user (username, password_hash, full_name, role) VALUES ('admin', ?1, 'Admin', 'admin')", rusqlite::params![h]).unwrap();
        conn.last_insert_rowid()
    }

    fn insert_log(conn: &rusqlite::Connection, user_id: i64, action: &str, table_name: &str) -> i64 {
        conn.execute(
            "INSERT INTO audit_log (user_id, action, table_name, details) VALUES (?1, ?2, ?3, 'test')",
            rusqlite::params![user_id, action, table_name],
        ).unwrap();
        conn.last_insert_rowid()
    }

    #[test]
    fn test_audit_log_creation() {
        let conn = make_test_db();
        let uid = seed_user(&conn);
        let id = insert_log(&conn, uid, "create", "patient");
        let action: String = conn.query_row("SELECT action FROM audit_log WHERE id = ?1", rusqlite::params![id], |r| r.get(0)).unwrap();
        assert_eq!(action, "create");
    }

    #[test]
    fn test_audit_log_filters_by_action() {
        let conn = make_test_db();
        let uid = seed_user(&conn);
        insert_log(&conn, uid, "create", "patient");
        insert_log(&conn, uid, "update", "patient");
        insert_log(&conn, uid, "delete", "appointment");
        // Filter by action = 'create'
        let count: i64 = conn.query_row(
            "SELECT COUNT(*) FROM audit_log WHERE (?1 IS NULL OR action = ?1)",
            rusqlite::params![Some("create")],
            |r| r.get(0),
        ).unwrap();
        assert_eq!(count, 1);
    }

    #[test]
    fn test_audit_log_filters_by_table() {
        let conn = make_test_db();
        let uid = seed_user(&conn);
        insert_log(&conn, uid, "create", "patient");
        insert_log(&conn, uid, "create", "appointment");
        insert_log(&conn, uid, "create", "patient");
        let count: i64 = conn.query_row(
            "SELECT COUNT(*) FROM audit_log WHERE (?1 IS NULL OR table_name = ?1)",
            rusqlite::params![Some("patient")],
            |r| r.get(0),
        ).unwrap();
        assert_eq!(count, 2);
    }

    #[test]
    fn test_audit_log_null_filter_returns_all() {
        let conn = make_test_db();
        let uid = seed_user(&conn);
        for _ in 0..5 {
            insert_log(&conn, uid, "login", "user");
        }
        let count: i64 = conn.query_row(
            "SELECT COUNT(*) FROM audit_log WHERE (?1 IS NULL OR action = ?1)",
            rusqlite::params![Option::<String>::None],
            |r| r.get(0),
        ).unwrap();
        assert_eq!(count, 5);
    }
}
