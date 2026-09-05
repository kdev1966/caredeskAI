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

    // v0.8 : l'index FTS5 des consultations est créé par 001_init.sql (IF NOT EXISTS).
    // On note ici s'il était absent avant : dans ce cas la base est antérieure à
    // l'index et son contenu existant doit être réindexé plus bas.
    let consultation_fts_missing: bool = conn
        .query_row(
            "SELECT COUNT(*) FROM sqlite_master WHERE type='table' AND name='consultation_fts'",
            [],
            |row| row.get::<_, i64>(0),
        )
        .unwrap_or(0)
        == 0;

    conn.execute_batch(&filtered)
        .expect("Failed to run migrations");

    // ── Schema migrations for existing databases ──────────────────────────────

    // v0.1 → v0.2
    let _ = conn.execute("ALTER TABLE appointment ADD COLUMN fee REAL DEFAULT 0.0", []);
    let _ = conn.execute("ALTER TABLE payment ADD COLUMN appointment_id INTEGER", []);
    // v0.3.1 : suivi remboursement CNAM
    let _ = conn.execute("ALTER TABLE payment ADD COLUMN cnam_paid_at TEXT", []);
    // v0.4 : constantes vitales dans les consultations
    let _ = conn.execute("ALTER TABLE consultation ADD COLUMN blood_pressure TEXT", []);
    let _ = conn.execute("ALTER TABLE consultation ADD COLUMN weight REAL", []);
    let _ = conn.execute("ALTER TABLE consultation ADD COLUMN temperature REAL", []);
    let _ = conn.execute("ALTER TABLE consultation ADD COLUMN heart_rate INTEGER", []);
    // v0.5 : numéro de fiche patient (correspondance fiche carton)
    let _ = conn.execute("ALTER TABLE patient ADD COLUMN file_number TEXT", []);

    // v0.6 : type assurance cnam_general + options assurance configurables
    let _ = conn.execute(
        "ALTER TABLE cabinet_settings ADD COLUMN insurance_options TEXT DEFAULT '[\"private\",\"cnam_general\",\"cnam_public\",\"cnam_famille\",\"cnam_remboursement\"]'",
        [],
    );

    // Rebuild patient table to add cnam_general to CHECK constraint
    let needs_insurance_migration: bool = conn
        .query_row(
            "SELECT sql FROM sqlite_master WHERE type='table' AND name='patient'",
            [],
            |row| row.get::<_, String>(0),
        )
        .map(|sql| !sql.contains("cnam_general"))
        .unwrap_or(false);

    if needs_insurance_migration {
        conn.execute_batch("
            PRAGMA foreign_keys = OFF;

            DROP TRIGGER IF EXISTS patient_fts_insert;
            DROP TRIGGER IF EXISTS patient_fts_update;
            DROP TRIGGER IF EXISTS patient_fts_delete;
            DROP TABLE IF EXISTS patient_fts;

            CREATE TABLE patient_v3 (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                ref_number TEXT NOT NULL UNIQUE,
                cin TEXT UNIQUE,
                first_name TEXT NOT NULL,
                last_name TEXT NOT NULL,
                first_name_ar TEXT,
                last_name_ar TEXT,
                birth_date TEXT,
                gender TEXT CHECK(gender IN ('M', 'F')),
                phone TEXT,
                email TEXT,
                address TEXT,
                blood_type TEXT,
                insurance_type TEXT NOT NULL DEFAULT 'private' CHECK(insurance_type IN ('private', 'cnam_general', 'cnam_public', 'cnam_famille', 'cnam_remboursement')),
                cnam_number TEXT,
                file_number TEXT,
                created_at TEXT NOT NULL DEFAULT (datetime('now')),
                updated_at TEXT NOT NULL DEFAULT (datetime('now')),
                deleted_at TEXT
            );

            INSERT INTO patient_v3 SELECT id, ref_number, cin, first_name, last_name, first_name_ar, last_name_ar, birth_date, gender, phone, email, address, blood_type, insurance_type, cnam_number, file_number, created_at, updated_at, deleted_at FROM patient;

            DROP TABLE patient;
            ALTER TABLE patient_v3 RENAME TO patient;

            CREATE VIRTUAL TABLE IF NOT EXISTS patient_fts USING fts5(
                first_name, last_name, first_name_ar, last_name_ar, phone, ref_number, cin,
                content='patient', content_rowid='id', tokenize='unicode61'
            );

            INSERT INTO patient_fts(rowid, first_name, last_name, first_name_ar, last_name_ar, phone, ref_number, cin)
            SELECT id, first_name, last_name, first_name_ar, last_name_ar, phone, ref_number, cin FROM patient;

            CREATE TRIGGER IF NOT EXISTS patient_fts_insert AFTER INSERT ON patient BEGIN
                INSERT INTO patient_fts(rowid, first_name, last_name, first_name_ar, last_name_ar, phone, ref_number, cin)
                VALUES (NEW.id, NEW.first_name, NEW.last_name, NEW.first_name_ar, NEW.last_name_ar, NEW.phone, NEW.ref_number, NEW.cin);
            END;

            CREATE TRIGGER IF NOT EXISTS patient_fts_update AFTER UPDATE ON patient BEGIN
                INSERT INTO patient_fts(patient_fts, rowid, first_name, last_name, first_name_ar, last_name_ar, phone, ref_number, cin)
                VALUES ('delete', OLD.id, OLD.first_name, OLD.last_name, OLD.first_name_ar, OLD.last_name_ar, OLD.phone, OLD.ref_number, OLD.cin);
                INSERT INTO patient_fts(rowid, first_name, last_name, first_name_ar, last_name_ar, phone, ref_number, cin)
                VALUES (NEW.id, NEW.first_name, NEW.last_name, NEW.first_name_ar, NEW.last_name_ar, NEW.phone, NEW.ref_number, NEW.cin);
            END;

            CREATE TRIGGER IF NOT EXISTS patient_fts_delete AFTER DELETE ON patient BEGIN
                INSERT INTO patient_fts(patient_fts, rowid, first_name, last_name, first_name_ar, last_name_ar, phone, ref_number, cin)
                VALUES ('delete', OLD.id, OLD.first_name, OLD.last_name, OLD.first_name_ar, OLD.last_name_ar, OLD.phone, OLD.ref_number, OLD.cin);
            END;

            PRAGMA foreign_keys = ON;
        ").expect("v0.6 migration failed");
    }

    // v0.2 → v0.3 : refonte CNAM (régimes officiels Tunisie)
    let needs_cnam_migration: bool = conn
        .query_row(
            "SELECT COUNT(*) FROM pragma_table_info('cabinet_settings') WHERE name = 'cnam_generaliste_fee'",
            [],
            |row| row.get::<_, i64>(0),
        )
        .unwrap_or(0) == 0;

    if needs_cnam_migration {
        // 1. Nouveaux champs tarifaires dans cabinet_settings
        let _ = conn.execute("ALTER TABLE cabinet_settings ADD COLUMN cnam_generaliste_fee REAL DEFAULT 30.0", []);
        let _ = conn.execute("ALTER TABLE cabinet_settings ADD COLUMN cnam_specialiste_fee REAL DEFAULT 45.0", []);
        let _ = conn.execute("ALTER TABLE cabinet_settings ADD COLUMN cnam_ticket_generaliste REAL DEFAULT 9.0", []);
        let _ = conn.execute("ALTER TABLE cabinet_settings ADD COLUMN cnam_ticket_specialiste REAL DEFAULT 13.5", []);

        // 2. Reconstruire la table patient avec le nouveau CHECK constraint
        //    + migrer cnam_private → cnam_famille
        conn.execute_batch("
            PRAGMA foreign_keys = OFF;

            DROP TRIGGER IF EXISTS patient_fts_insert;
            DROP TRIGGER IF EXISTS patient_fts_update;
            DROP TRIGGER IF EXISTS patient_fts_delete;
            DROP TABLE IF EXISTS patient_fts;

            CREATE TABLE patient_v2 (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                ref_number TEXT NOT NULL UNIQUE,
                cin TEXT UNIQUE,
                first_name TEXT NOT NULL,
                last_name TEXT NOT NULL,
                first_name_ar TEXT,
                last_name_ar TEXT,
                birth_date TEXT,
                gender TEXT CHECK(gender IN ('M', 'F')),
                phone TEXT,
                email TEXT,
                address TEXT,
                blood_type TEXT,
                insurance_type TEXT DEFAULT 'private' CHECK(insurance_type IN ('private', 'cnam_public', 'cnam_famille', 'cnam_remboursement')),
                cnam_number TEXT,
                created_at TEXT NOT NULL DEFAULT (datetime('now')),
                updated_at TEXT NOT NULL DEFAULT (datetime('now')),
                deleted_at TEXT
            );

            INSERT INTO patient_v2
                SELECT id, ref_number, cin, first_name, last_name, first_name_ar, last_name_ar,
                       birth_date, gender, phone, email, address, blood_type,
                       CASE WHEN insurance_type = 'cnam_private' THEN 'cnam_famille' ELSE insurance_type END AS insurance_type,
                       cnam_number, created_at, updated_at, deleted_at
                FROM patient;

            DROP TABLE patient;
            ALTER TABLE patient_v2 RENAME TO patient;

            CREATE VIRTUAL TABLE patient_fts USING fts5(
                first_name, last_name, first_name_ar, last_name_ar, phone, ref_number, cin,
                content='patient', content_rowid='id', tokenize='unicode61'
            );

            INSERT INTO patient_fts(rowid, first_name, last_name, first_name_ar, last_name_ar, phone, ref_number, cin)
            SELECT id, first_name, last_name, first_name_ar, last_name_ar, phone, ref_number, cin FROM patient;

            CREATE TRIGGER patient_fts_insert AFTER INSERT ON patient BEGIN
                INSERT INTO patient_fts(rowid, first_name, last_name, first_name_ar, last_name_ar, phone, ref_number, cin)
                VALUES (NEW.id, NEW.first_name, NEW.last_name, NEW.first_name_ar, NEW.last_name_ar, NEW.phone, NEW.ref_number, NEW.cin);
            END;

            CREATE TRIGGER patient_fts_update AFTER UPDATE ON patient BEGIN
                INSERT INTO patient_fts(patient_fts, rowid, first_name, last_name, first_name_ar, last_name_ar, phone, ref_number, cin)
                VALUES ('delete', OLD.id, OLD.first_name, OLD.last_name, OLD.first_name_ar, OLD.last_name_ar, OLD.phone, OLD.ref_number, OLD.cin);
                INSERT INTO patient_fts(rowid, first_name, last_name, first_name_ar, last_name_ar, phone, ref_number, cin)
                VALUES (NEW.id, NEW.first_name, NEW.last_name, NEW.first_name_ar, NEW.last_name_ar, NEW.phone, NEW.ref_number, NEW.cin);
            END;

            CREATE TRIGGER patient_fts_delete AFTER DELETE ON patient BEGIN
                INSERT INTO patient_fts(patient_fts, rowid, first_name, last_name, first_name_ar, last_name_ar, phone, ref_number, cin)
                VALUES ('delete', OLD.id, OLD.first_name, OLD.last_name, OLD.first_name_ar, OLD.last_name_ar, OLD.phone, OLD.ref_number, OLD.cin);
            END;

            PRAGMA foreign_keys = ON;
        ").expect("CNAM migration v0.3 failed");
    }

    // v0.5 : motif de consultation + salle d'attente + plages horaires
    let _ = conn.execute("ALTER TABLE appointment ADD COLUMN reason TEXT", []);
    let _ = conn.execute("ALTER TABLE appointment ADD COLUMN arrived_at TEXT", []);

    // Rebuild appointment table to update CHECK constraint (add arrived/in_progress statuses)
    let needs_apt_rebuild: bool = conn
        .query_row(
            "SELECT sql FROM sqlite_master WHERE type='table' AND name='appointment'",
            [],
            |row| row.get::<_, String>(0),
        )
        .map(|sql| !sql.contains("'arrived'"))
        .unwrap_or(false);

    if needs_apt_rebuild {
        conn.execute_batch("
            PRAGMA foreign_keys = OFF;

            CREATE TABLE appointment_v2 (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                patient_id INTEGER NOT NULL REFERENCES patient(id),
                doctor_id INTEGER NOT NULL REFERENCES user(id),
                date TEXT NOT NULL,
                start_time TEXT NOT NULL,
                end_time TEXT NOT NULL,
                type TEXT NOT NULL DEFAULT 'consultation' CHECK(type IN ('consultation', 'control', 'follow_up', 'emergency')),
                status TEXT NOT NULL DEFAULT 'pending' CHECK(status IN ('pending', 'confirmed', 'arrived', 'in_progress', 'cancelled', 'completed', 'no_show')),
                fee REAL DEFAULT 0.0,
                reason TEXT,
                notes TEXT,
                arrived_at TEXT,
                created_at TEXT NOT NULL DEFAULT (datetime('now')),
                updated_at TEXT NOT NULL DEFAULT (datetime('now')),
                deleted_at TEXT
            );

            INSERT INTO appointment_v2
                SELECT id, patient_id, doctor_id, date, start_time, end_time, type, status,
                       fee, reason, notes, arrived_at, created_at, updated_at, deleted_at
                FROM appointment;

            DROP TABLE appointment;
            ALTER TABLE appointment_v2 RENAME TO appointment;

            CREATE UNIQUE INDEX IF NOT EXISTS idx_appointment_conflict
                ON appointment(doctor_id, date, start_time)
                WHERE deleted_at IS NULL AND status != 'cancelled';

            PRAGMA foreign_keys = ON;
        ").expect("Appointment status migration v0.5 failed");
    }

    // Table des motifs prédéfinis
    conn.execute_batch("
        CREATE TABLE IF NOT EXISTS appointment_reason (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            label TEXT NOT NULL UNIQUE,
            sort_order INTEGER NOT NULL DEFAULT 0
        );

        -- Seed default reasons if table is empty
        INSERT OR IGNORE INTO appointment_reason (label, sort_order) VALUES
            ('Première consultation', 1),
            ('Consultation de suivi', 2),
            ('Contrôle', 3),
            ('Renouvellement ordonnance', 4),
            ('Certificat médical', 5),
            ('Urgence', 6);
    ").expect("Failed to create appointment_reason table");

    // Table des plages horaires par médecin
    conn.execute_batch("
        CREATE TABLE IF NOT EXISTS doctor_schedule (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            doctor_id INTEGER NOT NULL REFERENCES user(id),
            day_of_week INTEGER NOT NULL CHECK(day_of_week BETWEEN 0 AND 6),
            start_time TEXT NOT NULL,
            end_time TEXT NOT NULL,
            is_working INTEGER NOT NULL DEFAULT 1,
            UNIQUE(doctor_id, day_of_week)
        );

        CREATE TABLE IF NOT EXISTS doctor_absence (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            doctor_id INTEGER NOT NULL REFERENCES user(id),
            date_from TEXT NOT NULL,
            date_to TEXT NOT NULL,
            reason TEXT
        );
    ").expect("Failed to create doctor_schedule tables");

    // v0.6 : ajout statut 'refunded' aux paiements (remboursement patient)
    let needs_payment_rebuild: bool = conn
        .query_row(
            "SELECT sql FROM sqlite_master WHERE type='table' AND name='payment'",
            [],
            |row| row.get::<_, String>(0),
        )
        .map(|sql| !sql.contains("'refunded'"))
        .unwrap_or(false);

    if needs_payment_rebuild {
        conn.execute_batch("
            PRAGMA foreign_keys = OFF;

            DROP TABLE IF EXISTS payment_v2;

            CREATE TABLE payment_v2 (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                patient_id INTEGER NOT NULL REFERENCES patient(id),
                consultation_id INTEGER REFERENCES consultation(id),
                appointment_id INTEGER REFERENCES appointment(id),
                amount REAL NOT NULL,
                method TEXT NOT NULL DEFAULT 'cash' CHECK(method IN ('cash', 'card', 'check', 'transfer')),
                is_cnam INTEGER NOT NULL DEFAULT 0,
                cnam_amount REAL DEFAULT 0,
                status TEXT NOT NULL DEFAULT 'paid' CHECK(status IN ('paid', 'pending', 'cancelled', 'refunded')),
                notes TEXT,
                paid_at TEXT NOT NULL DEFAULT (datetime('now')),
                created_at TEXT NOT NULL DEFAULT (datetime('now')),
                cnam_paid_at TEXT
            );

            INSERT INTO payment_v2
                SELECT id, patient_id, consultation_id, appointment_id, amount, method, is_cnam, cnam_amount, status, notes, paid_at, created_at, cnam_paid_at
                FROM payment;

            DROP TABLE payment;
            ALTER TABLE payment_v2 RENAME TO payment;

            CREATE INDEX IF NOT EXISTS idx_payment_paid_at ON payment(paid_at);

            PRAGMA foreign_keys = ON;
        ").expect("Payment status migration v0.6 failed");
    }

    // v0.7 : double séance (matin/après-midi) dans doctor_schedule
    let has_is_afternoon: bool = conn
        .query_row(
            "SELECT COUNT(*) FROM pragma_table_info('doctor_schedule') WHERE name='is_afternoon'",
            [],
            |row| row.get::<_, i64>(0),
        )
        .unwrap_or(0)
        > 0;
    if !has_is_afternoon {
        conn.execute_batch("
            ALTER TABLE doctor_schedule ADD COLUMN is_afternoon INTEGER NOT NULL DEFAULT 0;
            ALTER TABLE doctor_schedule ADD COLUMN start_time2 TEXT;
            ALTER TABLE doctor_schedule ADD COLUMN end_time2 TEXT;
        ").expect("Double session migration v0.7 failed");
    }

    // v0.7a : durées configurables par type de RDV dans cabinet_settings
    let has_duration_col: bool = conn
        .query_row(
            "SELECT COUNT(*) FROM pragma_table_info('cabinet_settings') WHERE name='duration_consultation'",
            [],
            |row| row.get::<_, i64>(0),
        )
        .unwrap_or(0)
        > 0;
    if !has_duration_col {
        conn.execute_batch("
            ALTER TABLE cabinet_settings ADD COLUMN duration_consultation INTEGER NOT NULL DEFAULT 30;
            ALTER TABLE cabinet_settings ADD COLUMN duration_control INTEGER NOT NULL DEFAULT 15;
            ALTER TABLE cabinet_settings ADD COLUMN duration_follow_up INTEGER NOT NULL DEFAULT 20;
            ALTER TABLE cabinet_settings ADD COLUMN duration_emergency INTEGER NOT NULL DEFAULT 30;
        ").expect("Duration migration v0.7a failed");
    }

    // v0.9 : code de nomenclature validé par le médecin sur la consultation
    let _ = conn.execute("ALTER TABLE consultation ADD COLUMN code_diagnostic TEXT", []);

    // v0.8 : peupler l'index FTS5 des consultations pour les bases existantes.
    // 'rebuild' reconstruit l'index depuis la table de contenu ; sur une base neuve
    // (consultation vide) c'est un no-op.
    if consultation_fts_missing {
        conn.execute_batch("INSERT INTO consultation_fts(consultation_fts) VALUES('rebuild');")
            .expect("Consultation FTS5 rebuild v0.8 failed");
    }

    // ── Performance indexes ──────────────────────────────────────────────────────
    conn.execute_batch("
        CREATE INDEX IF NOT EXISTS idx_patient_deleted_at ON patient(deleted_at);
        CREATE INDEX IF NOT EXISTS idx_appointment_date_doctor ON appointment(date, doctor_id);
        CREATE INDEX IF NOT EXISTS idx_appointment_patient_id ON appointment(patient_id);
        CREATE INDEX IF NOT EXISTS idx_payment_paid_at ON payment(paid_at);
        CREATE INDEX IF NOT EXISTS idx_consultation_doctor_id ON consultation(doctor_id);
        CREATE INDEX IF NOT EXISTS idx_consultation_patient_id ON consultation(patient_id);
        CREATE INDEX IF NOT EXISTS idx_document_created_by ON document(created_by);
        CREATE INDEX IF NOT EXISTS idx_document_patient_id ON document(patient_id);
    ").expect("Failed to create indexes");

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
            hash("CareDesk2026!", 12).expect("Failed to hash default password");

        #[cfg(feature = "pro")]
        conn.execute(
            "INSERT INTO user (username, password_hash, full_name, role, is_active) VALUES (?1, ?2, ?3, ?4, 1)",
            rusqlite::params!["admin", password_hash, "Administrateur", "admin"],
        )
        .expect("Failed to seed admin user");

        #[cfg(not(feature = "pro"))]
        {
            conn.execute(
                "INSERT INTO user (username, password_hash, full_name, role, is_active) VALUES (?1, ?2, ?3, ?4, 1)",
                rusqlite::params!["admin", password_hash, "Administrateur", "admin"],
            )
            .expect("Failed to seed admin user");

            conn.execute(
                "INSERT INTO user (username, password_hash, full_name, role, is_active) VALUES (?1, ?2, ?3, ?4, 1)",
                rusqlite::params!["secretaire", password_hash, "Secrétaire", "secretary"],
            )
            .expect("Failed to seed secretary user");

            conn.execute(
                "INSERT INTO user (username, password_hash, full_name, role, is_active) VALUES (?1, ?2, ?3, ?4, 1)",
                rusqlite::params!["docteur", password_hash, "Médecin", "doctor"],
            )
            .expect("Failed to seed doctor user");
        }
    }

    // Ensure at least one doctor exists in Lite mode (handles existing databases)
    #[cfg(not(feature = "pro"))]
    {
        let doctor_count: i64 = conn
            .query_row("SELECT COUNT(*) FROM user WHERE role = 'doctor'", [], |row| row.get(0))
            .unwrap_or(0);

        if doctor_count == 0 {
            let password_hash =
                hash("CareDesk2026!", 12).expect("Failed to hash default password");
            conn.execute(
                "INSERT INTO user (username, password_hash, full_name, role, is_active) VALUES (?1, ?2, ?3, ?4, 1)",
                rusqlite::params!["docteur", password_hash, "Médecin", "doctor"],
            )
            .expect("Failed to seed doctor user");
        }
    }
}
