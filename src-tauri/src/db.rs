use bcrypt::hash;
use rusqlite::Connection;
use std::path::PathBuf;
use std::sync::Mutex;

pub struct DbState {
    pub db: Mutex<Connection>,
}

pub fn init_db(db_path: &PathBuf) -> Connection {
    let conn = Connection::open(db_path).expect("Failed to open database");

    conn.execute_batch("PRAGMA journal_mode = WAL;")
        .expect("Failed to set WAL mode");
    conn.execute_batch("PRAGMA foreign_keys = ON;")
        .expect("Failed to enable foreign keys");

    let migration = include_str!("../migrations/001_init.sql");

    // Filter out PRAGMA statements (already executed above)
    let filtered: String = migration
        .lines()
        .filter(|line| {
            let trimmed = line.trim();
            !trimmed.starts_with("PRAGMA")
        })
        .collect::<Vec<&str>>()
        .join("\n");

    conn.execute_batch(&filtered)
        .expect("Failed to run migrations");

    // Schema migrations for existing databases
    let _ = conn.execute("ALTER TABLE appointment ADD COLUMN fee REAL DEFAULT 0.0", []);
    let _ = conn.execute("ALTER TABLE payment ADD COLUMN appointment_id INTEGER", []);

    seed_admin(&conn);

    conn
}

#[cfg(test)]
pub(crate) fn make_test_db() -> Connection {
    let conn = Connection::open_in_memory().expect("in-memory db");
    conn.execute_batch("PRAGMA foreign_keys = ON;").unwrap();
    let migration = include_str!("../migrations/001_init.sql");
    let filtered: String = migration
        .lines()
        .filter(|line| !line.trim().starts_with("PRAGMA"))
        .collect::<Vec<&str>>()
        .join("\n");
    conn.execute_batch(&filtered).unwrap();
    conn
}

fn seed_admin(conn: &Connection) {
    let count: i64 = conn
        .query_row("SELECT COUNT(*) FROM user", [], |row| row.get(0))
        .unwrap_or(0);

    if count == 0 {
        let password_hash =
            hash("CareDesk2026!", 12).expect("Failed to hash default admin password");
        conn.execute(
            "INSERT INTO user (username, password_hash, full_name, role, is_active) VALUES (?1, ?2, ?3, ?4, 1)",
            rusqlite::params!["admin", password_hash, "Administrateur", "admin"],
        )
        .expect("Failed to seed admin user");
    }
}
