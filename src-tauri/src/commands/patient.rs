use crate::commands::auth::validate_session_token;
use crate::db::DbState;
use crate::models::auth::SessionStore;
use crate::models::patient::*;
use tauri::State;

fn log_audit(db: &rusqlite::Connection, user_id: i64, action: &str, record_id: i64, details: &str) {
    let _ = db.execute(
        "INSERT INTO audit_log (user_id, action, table_name, record_id, details) VALUES (?1, ?2, 'patient', ?3, ?4)",
        rusqlite::params![user_id, action, record_id, details],
    );
}

fn generate_ref_number(db: &rusqlite::Connection) -> Result<String, String> {
    let year = chrono::Utc::now().format("%Y").to_string();
    let count: i64 = db
        .query_row(
            "SELECT COUNT(*) FROM patient WHERE ref_number LIKE ?1",
            rusqlite::params![format!("PAT-{}-%", year)],
            |row| row.get(0),
        )
        .map_err(|e| e.to_string())?;
    Ok(format!("PAT-{}-{:04}", year, count + 1))
}

fn get_patient_by_id(db: &rusqlite::Connection, id: i64) -> Result<Patient, String> {
    db.query_row(
        "SELECT id, ref_number, cin, first_name, last_name, first_name_ar, last_name_ar, birth_date, gender, phone, email, address, blood_type, insurance_type, cnam_number, created_at, updated_at, deleted_at, file_number FROM patient WHERE id = ?1 AND deleted_at IS NULL",
        rusqlite::params![id],
        |row| {
            Ok(Patient {
                id: row.get(0)?,
                ref_number: row.get(1)?,
                cin: row.get(2)?,
                first_name: row.get(3)?,
                last_name: row.get(4)?,
                first_name_ar: row.get(5)?,
                last_name_ar: row.get(6)?,
                birth_date: row.get(7)?,
                gender: row.get(8)?,
                phone: row.get(9)?,
                email: row.get(10)?,
                address: row.get(11)?,
                blood_type: row.get(12)?,
                insurance_type: row.get(13)?,
                cnam_number: row.get(14)?,
                created_at: row.get(15)?,
                updated_at: row.get(16)?,
                deleted_at: row.get(17)?,
                file_number: row.get(18)?,
            })
        },
    )
    .map_err(|e| e.to_string())
}

fn get_allergies(db: &rusqlite::Connection, patient_id: i64) -> Result<Vec<PatientAllergy>, String> {
    let mut stmt = db
        .prepare("SELECT id, patient_id, allergy, severity, created_at FROM patient_allergy WHERE patient_id = ?1 ORDER BY created_at DESC")
        .map_err(|e| e.to_string())?;
    let result = stmt
        .query_map(rusqlite::params![patient_id], |row| {
            Ok(PatientAllergy {
                id: row.get(0)?,
                patient_id: row.get(1)?,
                allergy: row.get(2)?,
                severity: row.get(3)?,
                created_at: row.get(4)?,
            })
        })
        .map_err(|e| e.to_string())?
        .collect::<Result<Vec<_>, _>>()
        .map_err(|e| e.to_string())?;
    Ok(result)
}

fn get_history(db: &rusqlite::Connection, patient_id: i64) -> Result<Vec<PatientHistory>, String> {
    let mut stmt = db
        .prepare("SELECT id, patient_id, condition, diagnosed_date, notes, created_at FROM patient_history WHERE patient_id = ?1 ORDER BY diagnosed_date DESC, created_at DESC")
        .map_err(|e| e.to_string())?;
    let result = stmt
        .query_map(rusqlite::params![patient_id], |row| {
            Ok(PatientHistory {
                id: row.get(0)?,
                patient_id: row.get(1)?,
                condition: row.get(2)?,
                diagnosed_date: row.get(3)?,
                notes: row.get(4)?,
                created_at: row.get(5)?,
            })
        })
        .map_err(|e| e.to_string())?
        .collect::<Result<Vec<_>, _>>()
        .map_err(|e| e.to_string())?;
    Ok(result)
}

#[tauri::command]
pub fn create_patient(state: State<DbState>, session_store: State<SessionStore>, token: String, data: CreatePatient) -> Result<Patient, String> {
    let session = validate_session_token(&session_store, &token)?;
    let db = state.db.lock().map_err(|e| e.to_string())?;
    let ref_number = generate_ref_number(&db)?;
    let insurance = data.insurance_type.as_deref().unwrap_or("private");

    db.execute(
        "INSERT INTO patient (ref_number, cin, first_name, last_name, first_name_ar, last_name_ar, birth_date, gender, phone, email, address, blood_type, insurance_type, cnam_number, file_number)
         VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?13, ?14, ?15)",
        rusqlite::params![
            ref_number, data.cin, data.first_name, data.last_name,
            data.first_name_ar, data.last_name_ar, data.birth_date, data.gender,
            data.phone, data.email, data.address, data.blood_type,
            insurance, data.cnam_number, data.file_number
        ],
    )
    .map_err(|e| e.to_string())?;

    let id = db.last_insert_rowid();
    log_audit(&db, session.user_id, "create", id, &format!("Patient créé: {} {}", data.first_name, data.last_name));
    get_patient_by_id(&db, id)
}

#[tauri::command]
pub fn get_patient(state: State<DbState>, id: i64) -> Result<PatientWithDetails, String> {
    let db = state.db.lock().map_err(|e| e.to_string())?;
    let patient = get_patient_by_id(&db, id)?;
    let allergies = get_allergies(&db, id)?;
    let history = get_history(&db, id)?;
    Ok(PatientWithDetails { patient, allergies, history })
}

#[tauri::command]
pub fn update_patient(state: State<DbState>, session_store: State<SessionStore>, token: String, id: i64, data: UpdatePatient) -> Result<Patient, String> {
    let session = validate_session_token(&session_store, &token)?;
    let db = state.db.lock().map_err(|e| e.to_string())?;

    let current = get_patient_by_id(&db, id)?;
    db.execute(
        "UPDATE patient SET cin = ?1, first_name = ?2, last_name = ?3, first_name_ar = ?4, last_name_ar = ?5, birth_date = ?6, gender = ?7, phone = ?8, email = ?9, address = ?10, blood_type = ?11, insurance_type = ?12, cnam_number = ?13, file_number = ?14, updated_at = datetime('now') WHERE id = ?15",
        rusqlite::params![
            data.cin.or(current.cin),
            data.first_name.unwrap_or(current.first_name),
            data.last_name.unwrap_or(current.last_name),
            data.first_name_ar.or(current.first_name_ar),
            data.last_name_ar.or(current.last_name_ar),
            data.birth_date.or(current.birth_date),
            data.gender.or(current.gender),
            data.phone.or(current.phone),
            data.email.or(current.email),
            data.address.or(current.address),
            data.blood_type.or(current.blood_type),
            data.insurance_type.unwrap_or(current.insurance_type),
            data.cnam_number.or(current.cnam_number),
            data.file_number.or(current.file_number),
            id
        ],
    )
    .map_err(|e| e.to_string())?;

    log_audit(&db, session.user_id, "update", id, "Patient modifié");
    get_patient_by_id(&db, id)
}

#[tauri::command]
pub fn delete_patient(state: State<DbState>, session_store: State<SessionStore>, token: String, id: i64) -> Result<(), String> {
    let session = validate_session_token(&session_store, &token)?;
    let db = state.db.lock().map_err(|e| e.to_string())?;
    db.execute(
        "UPDATE patient SET deleted_at = datetime('now') WHERE id = ?1",
        rusqlite::params![id],
    )
    .map_err(|e| e.to_string())?;
    log_audit(&db, session.user_id, "delete", id, "Patient supprimé (soft)");
    Ok(())
}

#[tauri::command]
pub fn restore_patient(state: State<DbState>, session_store: State<SessionStore>, token: String, id: i64) -> Result<Patient, String> {
    let session = validate_session_token(&session_store, &token)?;
    let db = state.db.lock().map_err(|e| e.to_string())?;
    db.execute(
        "UPDATE patient SET deleted_at = NULL, updated_at = datetime('now') WHERE id = ?1",
        rusqlite::params![id],
    )
    .map_err(|e| e.to_string())?;
    log_audit(&db, session.user_id, "restore", id, "Patient restauré");
    get_patient_by_id(&db, id)
}

#[tauri::command]
pub fn list_patients(state: State<DbState>, page: i64, per_page: i64, include_deleted: Option<bool>) -> Result<PaginatedResponse<Patient>, String> {
    let db = state.db.lock().map_err(|e| e.to_string())?;
    let offset = (page - 1) * per_page;
    let include_del = include_deleted.unwrap_or(false);

    let where_clause = if include_del { "" } else { "WHERE deleted_at IS NULL" };

    let total: i64 = db
        .query_row(&format!("SELECT COUNT(*) FROM patient {}", where_clause), [], |row| row.get(0))
        .map_err(|e| e.to_string())?;

    let mut stmt = db
        .prepare(&format!(
            "SELECT id, ref_number, cin, first_name, last_name, first_name_ar, last_name_ar, birth_date, gender, phone, email, address, blood_type, insurance_type, cnam_number, created_at, updated_at, deleted_at, file_number FROM patient {} ORDER BY last_name, first_name LIMIT ?1 OFFSET ?2",
            where_clause
        ))
        .map_err(|e| e.to_string())?;

    let patients = stmt
        .query_map(rusqlite::params![per_page, offset], |row| {
            Ok(Patient {
                id: row.get(0)?, ref_number: row.get(1)?, cin: row.get(2)?,
                first_name: row.get(3)?, last_name: row.get(4)?,
                first_name_ar: row.get(5)?, last_name_ar: row.get(6)?,
                birth_date: row.get(7)?, gender: row.get(8)?, phone: row.get(9)?,
                email: row.get(10)?, address: row.get(11)?, blood_type: row.get(12)?,
                insurance_type: row.get(13)?, cnam_number: row.get(14)?,
                created_at: row.get(15)?, updated_at: row.get(16)?, deleted_at: row.get(17)?,
                file_number: row.get(18)?,
            })
        })
        .map_err(|e| e.to_string())?
        .collect::<Result<Vec<_>, _>>()
        .map_err(|e| e.to_string())?;

    Ok(PaginatedResponse { data: patients, total, page, per_page })
}

/// Détecte si la requête est une date et retourne un pattern LIKE pour birth_date (YYYY-MM-DD).
/// - "1980"         → "1980-%"       (année)
/// - "25/12/1980"   → "1980-12-25"   (date exacte, LIKE sans wildcard = égalité)
/// - "25/12"        → "%-12-25"      (jour/mois toutes années)
fn date_like_pattern(query: &str) -> Option<String> {
    let q = query.trim();
    let parts: Vec<&str> = q.split('/').collect();
    match parts.len() {
        1 => {
            // Année seule : 4 chiffres
            if q.len() == 4 && q.chars().all(|c| c.is_ascii_digit()) {
                Some(format!("{}-%", q))
            } else {
                None
            }
        }
        2 => {
            // JJ/MM
            let d = parts[0].parse::<u32>().ok()?;
            let m = parts[1].parse::<u32>().ok()?;
            if d >= 1 && d <= 31 && m >= 1 && m <= 12 {
                Some(format!("%-{:02}-{:02}", m, d))
            } else {
                None
            }
        }
        3 => {
            // JJ/MM/AAAA
            let d = parts[0].parse::<u32>().ok()?;
            let m = parts[1].parse::<u32>().ok()?;
            let y = parts[2].parse::<u32>().ok()?;
            if d >= 1 && d <= 31 && m >= 1 && m <= 12 && y >= 1900 && y <= 2100 {
                Some(format!("{:04}-{:02}-{:02}", y, m, d))
            } else {
                None
            }
        }
        _ => None,
    }
}

#[tauri::command]
pub fn search_patients(state: State<DbState>, query: String, page: i64, per_page: i64) -> Result<PaginatedResponse<Patient>, String> {
    let db = state.db.lock().map_err(|e| e.to_string())?;
    let offset = (page - 1) * per_page;

    // Détermine le mode de recherche
    let date_pattern = date_like_pattern(&query);
    let has_slash = query.contains('/');

    let (sql_where, like_val, use_fts) = if let Some(ref pattern) = date_pattern {
        // Date de naissance (1980 / 25/12 / 25/12/1980)
        (Some("birth_date"), Some(pattern.as_str()), false)
    } else if has_slash {
        // N° Fiche (ex: 01479/2024) — le slash invalide FTS5
        (Some("file_number"), Some(query.trim()), false)
    } else {
        (None, None, true)
    };

    let patient_row = |row: &rusqlite::Row| -> rusqlite::Result<Patient> {
        Ok(Patient {
            id: row.get(0)?, ref_number: row.get(1)?, cin: row.get(2)?,
            first_name: row.get(3)?, last_name: row.get(4)?,
            first_name_ar: row.get(5)?, last_name_ar: row.get(6)?,
            birth_date: row.get(7)?, gender: row.get(8)?, phone: row.get(9)?,
            email: row.get(10)?, address: row.get(11)?, blood_type: row.get(12)?,
            insurance_type: row.get(13)?, cnam_number: row.get(14)?,
            created_at: row.get(15)?, updated_at: row.get(16)?, deleted_at: row.get(17)?,
            file_number: row.get(18)?,
        })
    };

    let (total, patients) = if !use_fts {
        let col = sql_where.unwrap();
        // file_number: recherche exacte ou LIKE avec wildcards selon le champ
        let pattern = if col == "file_number" {
            format!("%{}%", like_val.unwrap())
        } else {
            like_val.unwrap().to_string()
        };

        let total: i64 = db
            .query_row(
                &format!("SELECT COUNT(*) FROM patient WHERE {} LIKE ?1 AND deleted_at IS NULL", col),
                rusqlite::params![pattern],
                |row| row.get(0),
            )
            .unwrap_or(0);

        let mut stmt = db
            .prepare(&format!(
                "SELECT id, ref_number, cin, first_name, last_name, first_name_ar, last_name_ar, birth_date, gender, phone, email, address, blood_type, insurance_type, cnam_number, created_at, updated_at, deleted_at, file_number
                 FROM patient WHERE {} LIKE ?1 AND deleted_at IS NULL
                 ORDER BY last_name, first_name LIMIT ?2 OFFSET ?3",
                col
            ))
            .map_err(|e| e.to_string())?;

        let patients = stmt
            .query_map(rusqlite::params![pattern, per_page, offset], patient_row)
            .map_err(|e| e.to_string())?
            .collect::<Result<Vec<_>, _>>()
            .map_err(|e| e.to_string())?;

        (total, patients)
    } else {
        // FTS5 — on supprime les caractères spéciaux FTS5 pour éviter les erreurs de syntaxe
        let safe: String = query.chars()
            .filter(|c| !matches!(c, '/' | '"' | '*' | '(' | ')' | ':' | '^'))
            .collect();
        let fts_query = format!("{}*", safe.trim());

        let total: i64 = db
            .query_row(
                "SELECT COUNT(*) FROM patient_fts f JOIN patient p ON p.id = f.rowid WHERE patient_fts MATCH ?1 AND p.deleted_at IS NULL",
                rusqlite::params![fts_query],
                |row| row.get(0),
            )
            .unwrap_or(0);

        let mut stmt = db
            .prepare(
                "SELECT p.id, p.ref_number, p.cin, p.first_name, p.last_name, p.first_name_ar, p.last_name_ar, p.birth_date, p.gender, p.phone, p.email, p.address, p.blood_type, p.insurance_type, p.cnam_number, p.created_at, p.updated_at, p.deleted_at, p.file_number
                 FROM patient p
                 JOIN patient_fts ON patient_fts.rowid = p.id
                 WHERE patient_fts MATCH ?1 AND p.deleted_at IS NULL
                 ORDER BY rank
                 LIMIT ?2 OFFSET ?3"
            )
            .map_err(|e| e.to_string())?;

        let patients = stmt
            .query_map(rusqlite::params![fts_query, per_page, offset], patient_row)
            .map_err(|e| e.to_string())?
            .collect::<Result<Vec<_>, _>>()
            .map_err(|e| e.to_string())?;

        (total, patients)
    };

    Ok(PaginatedResponse { data: patients, total, page, per_page })
}

#[tauri::command]
pub fn check_duplicate(state: State<DbState>, first_name: String, last_name: String, birth_date: Option<String>, cin: Option<String>) -> Result<Vec<Patient>, String> {
    let db = state.db.lock().map_err(|e| e.to_string())?;
    let mut results = Vec::new();

    if let Some(ref cin_val) = cin {
        if !cin_val.is_empty() {
            let mut stmt = db
                .prepare("SELECT id, ref_number, cin, first_name, last_name, first_name_ar, last_name_ar, birth_date, gender, phone, email, address, blood_type, insurance_type, cnam_number, created_at, updated_at, deleted_at, file_number FROM patient WHERE cin = ?1 AND deleted_at IS NULL")
                .map_err(|e| e.to_string())?;
            let patients = stmt
                .query_map(rusqlite::params![cin_val], |row| {
                    Ok(Patient {
                        id: row.get(0)?, ref_number: row.get(1)?, cin: row.get(2)?,
                        first_name: row.get(3)?, last_name: row.get(4)?,
                        first_name_ar: row.get(5)?, last_name_ar: row.get(6)?,
                        birth_date: row.get(7)?, gender: row.get(8)?, phone: row.get(9)?,
                        email: row.get(10)?, address: row.get(11)?, blood_type: row.get(12)?,
                        insurance_type: row.get(13)?, cnam_number: row.get(14)?,
                        created_at: row.get(15)?, updated_at: row.get(16)?, deleted_at: row.get(17)?,
                        file_number: row.get(18)?,
                    })
                })
                .map_err(|e| e.to_string())?
                .collect::<Result<Vec<_>, _>>()
                .map_err(|e| e.to_string())?;
            results.extend(patients);
        }
    }

    let mut stmt = db
        .prepare("SELECT id, ref_number, cin, first_name, last_name, first_name_ar, last_name_ar, birth_date, gender, phone, email, address, blood_type, insurance_type, cnam_number, created_at, updated_at, deleted_at, file_number FROM patient WHERE first_name = ?1 AND last_name = ?2 AND (?3 IS NULL OR birth_date = ?3) AND deleted_at IS NULL")
        .map_err(|e| e.to_string())?;
    let patients = stmt
        .query_map(rusqlite::params![first_name, last_name, birth_date], |row| {
            Ok(Patient {
                id: row.get(0)?, ref_number: row.get(1)?, cin: row.get(2)?,
                first_name: row.get(3)?, last_name: row.get(4)?,
                first_name_ar: row.get(5)?, last_name_ar: row.get(6)?,
                birth_date: row.get(7)?, gender: row.get(8)?, phone: row.get(9)?,
                email: row.get(10)?, address: row.get(11)?, blood_type: row.get(12)?,
                insurance_type: row.get(13)?, cnam_number: row.get(14)?,
                created_at: row.get(15)?, updated_at: row.get(16)?, deleted_at: row.get(17)?,
                file_number: row.get(18)?,
            })
        })
        .map_err(|e| e.to_string())?
        .collect::<Result<Vec<_>, _>>()
        .map_err(|e| e.to_string())?;
    results.extend(patients);

    results.sort_by_key(|p| p.id);
    results.dedup_by_key(|p| p.id);

    Ok(results)
}

// Allergy commands
#[tauri::command]
pub fn add_allergy(state: State<DbState>, data: CreateAllergy) -> Result<PatientAllergy, String> {
    let db = state.db.lock().map_err(|e| e.to_string())?;
    db.execute(
        "INSERT INTO patient_allergy (patient_id, allergy, severity) VALUES (?1, ?2, ?3)",
        rusqlite::params![data.patient_id, data.allergy, data.severity],
    )
    .map_err(|e| e.to_string())?;

    let id = db.last_insert_rowid();
    db.query_row(
        "SELECT id, patient_id, allergy, severity, created_at FROM patient_allergy WHERE id = ?1",
        rusqlite::params![id],
        |row| Ok(PatientAllergy { id: row.get(0)?, patient_id: row.get(1)?, allergy: row.get(2)?, severity: row.get(3)?, created_at: row.get(4)? }),
    )
    .map_err(|e| e.to_string())
}

#[tauri::command]
pub fn update_allergy(state: State<DbState>, id: i64, data: UpdateAllergy) -> Result<PatientAllergy, String> {
    let db = state.db.lock().map_err(|e| e.to_string())?;

    let current: PatientAllergy = db
        .query_row(
            "SELECT id, patient_id, allergy, severity, created_at FROM patient_allergy WHERE id = ?1",
            rusqlite::params![id],
            |row| Ok(PatientAllergy { id: row.get(0)?, patient_id: row.get(1)?, allergy: row.get(2)?, severity: row.get(3)?, created_at: row.get(4)? }),
        )
        .map_err(|e| e.to_string())?;

    db.execute(
        "UPDATE patient_allergy SET allergy = ?1, severity = ?2 WHERE id = ?3",
        rusqlite::params![
            data.allergy.unwrap_or(current.allergy),
            data.severity.or(current.severity),
            id
        ],
    )
    .map_err(|e| e.to_string())?;

    db.query_row(
        "SELECT id, patient_id, allergy, severity, created_at FROM patient_allergy WHERE id = ?1",
        rusqlite::params![id],
        |row| Ok(PatientAllergy { id: row.get(0)?, patient_id: row.get(1)?, allergy: row.get(2)?, severity: row.get(3)?, created_at: row.get(4)? }),
    )
    .map_err(|e| e.to_string())
}

#[tauri::command]
pub fn remove_allergy(state: State<DbState>, id: i64) -> Result<(), String> {
    let db = state.db.lock().map_err(|e| e.to_string())?;
    db.execute("DELETE FROM patient_allergy WHERE id = ?1", rusqlite::params![id])
        .map_err(|e| e.to_string())?;
    Ok(())
}

// History commands
#[tauri::command]
pub fn add_history(state: State<DbState>, data: CreateHistory) -> Result<PatientHistory, String> {
    let db = state.db.lock().map_err(|e| e.to_string())?;
    db.execute(
        "INSERT INTO patient_history (patient_id, condition, diagnosed_date, notes) VALUES (?1, ?2, ?3, ?4)",
        rusqlite::params![data.patient_id, data.condition, data.diagnosed_date, data.notes],
    )
    .map_err(|e| e.to_string())?;

    let id = db.last_insert_rowid();
    db.query_row(
        "SELECT id, patient_id, condition, diagnosed_date, notes, created_at FROM patient_history WHERE id = ?1",
        rusqlite::params![id],
        |row| Ok(PatientHistory { id: row.get(0)?, patient_id: row.get(1)?, condition: row.get(2)?, diagnosed_date: row.get(3)?, notes: row.get(4)?, created_at: row.get(5)? }),
    )
    .map_err(|e| e.to_string())
}

#[tauri::command]
pub fn update_history(state: State<DbState>, id: i64, data: UpdateHistory) -> Result<PatientHistory, String> {
    let db = state.db.lock().map_err(|e| e.to_string())?;

    let current: PatientHistory = db
        .query_row(
            "SELECT id, patient_id, condition, diagnosed_date, notes, created_at FROM patient_history WHERE id = ?1",
            rusqlite::params![id],
            |row| Ok(PatientHistory { id: row.get(0)?, patient_id: row.get(1)?, condition: row.get(2)?, diagnosed_date: row.get(3)?, notes: row.get(4)?, created_at: row.get(5)? }),
        )
        .map_err(|e| e.to_string())?;

    db.execute(
        "UPDATE patient_history SET condition = ?1, diagnosed_date = ?2, notes = ?3 WHERE id = ?4",
        rusqlite::params![
            data.condition.unwrap_or(current.condition),
            data.diagnosed_date.or(current.diagnosed_date),
            data.notes.or(current.notes),
            id
        ],
    )
    .map_err(|e| e.to_string())?;

    db.query_row(
        "SELECT id, patient_id, condition, diagnosed_date, notes, created_at FROM patient_history WHERE id = ?1",
        rusqlite::params![id],
        |row| Ok(PatientHistory { id: row.get(0)?, patient_id: row.get(1)?, condition: row.get(2)?, diagnosed_date: row.get(3)?, notes: row.get(4)?, created_at: row.get(5)? }),
    )
    .map_err(|e| e.to_string())
}

#[tauri::command]
pub fn remove_history(state: State<DbState>, id: i64) -> Result<(), String> {
    let db = state.db.lock().map_err(|e| e.to_string())?;
    db.execute("DELETE FROM patient_history WHERE id = ?1", rusqlite::params![id])
        .map_err(|e| e.to_string())?;
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::db::make_test_db;

    fn insert_patient(conn: &rusqlite::Connection, ref_num: &str, first: &str, last: &str, cin: Option<&str>) -> i64 {
        conn.execute(
            "INSERT INTO patient (ref_number, first_name, last_name, insurance_type, cin) VALUES (?1, ?2, ?3, 'private', ?4)",
            rusqlite::params![ref_num, first, last, cin],
        ).unwrap();
        conn.last_insert_rowid()
    }

    #[test]
    fn test_generate_ref_number() {
        let conn = make_test_db();
        let year = chrono::Utc::now().format("%Y").to_string();
        let ref1 = generate_ref_number(&conn).unwrap();
        assert!(ref1.starts_with(&format!("PAT-{}-", year)));
        assert!(ref1.ends_with("0001"));
        insert_patient(&conn, &ref1, "Ahmed", "Ben Ali", None);
        let ref2 = generate_ref_number(&conn).unwrap();
        assert!(ref2.ends_with("0002"));
    }

    #[test]
    fn test_soft_delete_patient() {
        let conn = make_test_db();
        let pid = insert_patient(&conn, "PAT-2026-0001", "Ahmed", "Ben Salah", None);
        conn.execute("UPDATE patient SET deleted_at = datetime('now') WHERE id = ?1", rusqlite::params![pid]).unwrap();
        let deleted_at: Option<String> = conn
            .query_row("SELECT deleted_at FROM patient WHERE id = ?1", rusqlite::params![pid], |r| r.get(0))
            .unwrap();
        assert!(deleted_at.is_some());
        let active_count: i64 = conn
            .query_row("SELECT COUNT(*) FROM patient WHERE deleted_at IS NULL", [], |r| r.get(0))
            .unwrap();
        assert_eq!(active_count, 0);
    }

    #[test]
    fn test_restore_patient() {
        let conn = make_test_db();
        let pid = insert_patient(&conn, "PAT-2026-0001", "Ahmed", "Ben Salah", None);
        conn.execute("UPDATE patient SET deleted_at = datetime('now') WHERE id = ?1", rusqlite::params![pid]).unwrap();
        conn.execute("UPDATE patient SET deleted_at = NULL WHERE id = ?1", rusqlite::params![pid]).unwrap();
        let deleted_at: Option<String> = conn
            .query_row("SELECT deleted_at FROM patient WHERE id = ?1", rusqlite::params![pid], |r| r.get(0))
            .unwrap();
        assert!(deleted_at.is_none());
    }

    #[test]
    fn test_search_fts5() {
        let conn = make_test_db();
        insert_patient(&conn, "PAT-2026-0001", "Mohamed", "Trabelsi", None);
        insert_patient(&conn, "PAT-2026-0002", "Ali", "Bouzid", None);
        let mut stmt = conn.prepare(
            "SELECT p.last_name FROM patient p
             JOIN patient_fts ON patient_fts.rowid = p.id
             WHERE patient_fts MATCH ?1 AND p.deleted_at IS NULL"
        ).unwrap();
        let results: Vec<String> = stmt
            .query_map(rusqlite::params!["Trab*"], |r| r.get(0))
            .unwrap().filter_map(|r| r.ok()).collect();
        assert_eq!(results.len(), 1);
        assert_eq!(results[0], "Trabelsi");
    }

    #[test]
    fn test_search_pagination() {
        let conn = make_test_db();
        for i in 1..=5i64 {
            insert_patient(&conn, &format!("PAT-2026-{:04}", i), "Test", &format!("Patient{}", i), None);
        }
        let total: i64 = conn.query_row("SELECT COUNT(*) FROM patient WHERE deleted_at IS NULL", [], |r| r.get(0)).unwrap();
        assert_eq!(total, 5);
        let mut stmt = conn.prepare("SELECT id FROM patient WHERE deleted_at IS NULL ORDER BY last_name LIMIT 2 OFFSET 0").unwrap();
        let page1: Vec<i64> = stmt.query_map([], |r| r.get(0)).unwrap().filter_map(|r| r.ok()).collect();
        assert_eq!(page1.len(), 2);
    }

    #[test]
    fn test_duplicate_detection_by_name() {
        let conn = make_test_db();
        insert_patient(&conn, "PAT-2026-0001", "Ahmed", "Ben Ali", None);
        let count: i64 = conn.query_row(
            "SELECT COUNT(*) FROM patient WHERE first_name = 'Ahmed' AND last_name = 'Ben Ali' AND deleted_at IS NULL",
            [], |r| r.get(0)
        ).unwrap();
        assert_eq!(count, 1);
    }

    #[test]
    fn test_duplicate_detection_by_cin() {
        let conn = make_test_db();
        insert_patient(&conn, "PAT-2026-0001", "Ahmed", "Ben Ali", Some("12345678"));
        let count: i64 = conn.query_row(
            "SELECT COUNT(*) FROM patient WHERE cin = '12345678' AND deleted_at IS NULL",
            [], |r| r.get(0)
        ).unwrap();
        assert_eq!(count, 1);
    }

    #[test]
    fn test_patient_allergies_crud() {
        let conn = make_test_db();
        let pid = insert_patient(&conn, "PAT-2026-0001", "Ali", "Hamdi", None);
        conn.execute("INSERT INTO patient_allergy (patient_id, allergy, severity) VALUES (?1, 'Pénicilline', 'high')", rusqlite::params![pid]).unwrap();
        let aid = conn.last_insert_rowid();
        let sev: String = conn.query_row("SELECT severity FROM patient_allergy WHERE id = ?1", rusqlite::params![aid], |r| r.get(0)).unwrap();
        assert_eq!(sev, "high");
        conn.execute("UPDATE patient_allergy SET severity = 'medium' WHERE id = ?1", rusqlite::params![aid]).unwrap();
        let sev2: String = conn.query_row("SELECT severity FROM patient_allergy WHERE id = ?1", rusqlite::params![aid], |r| r.get(0)).unwrap();
        assert_eq!(sev2, "medium");
        conn.execute("DELETE FROM patient_allergy WHERE id = ?1", rusqlite::params![aid]).unwrap();
        let rem: i64 = conn.query_row("SELECT COUNT(*) FROM patient_allergy WHERE patient_id = ?1", rusqlite::params![pid], |r| r.get(0)).unwrap();
        assert_eq!(rem, 0);
    }

    #[test]
    fn test_patient_history_crud() {
        let conn = make_test_db();
        let pid = insert_patient(&conn, "PAT-2026-0001", "Leila", "Karray", None);
        conn.execute("INSERT INTO patient_history (patient_id, condition, diagnosed_date) VALUES (?1, 'Hypertension', '2020-01-15')", rusqlite::params![pid]).unwrap();
        let hid = conn.last_insert_rowid();
        let cond: String = conn.query_row("SELECT condition FROM patient_history WHERE id = ?1", rusqlite::params![hid], |r| r.get(0)).unwrap();
        assert_eq!(cond, "Hypertension");
        conn.execute("UPDATE patient_history SET notes = 'Bien contrôlée' WHERE id = ?1", rusqlite::params![hid]).unwrap();
        let notes: Option<String> = conn.query_row("SELECT notes FROM patient_history WHERE id = ?1", rusqlite::params![hid], |r| r.get(0)).unwrap();
        assert_eq!(notes, Some("Bien contrôlée".to_string()));
        conn.execute("DELETE FROM patient_history WHERE id = ?1", rusqlite::params![hid]).unwrap();
        let rem: i64 = conn.query_row("SELECT COUNT(*) FROM patient_history WHERE patient_id = ?1", rusqlite::params![pid], |r| r.get(0)).unwrap();
        assert_eq!(rem, 0);
    }

    #[test]
    fn test_fts5_integrity() {
        let conn = make_test_db();
        let result = conn.execute("INSERT INTO patient_fts(patient_fts) VALUES('integrity-check')", []);
        assert!(result.is_ok(), "FTS5 integrity-check failed: {:?}", result.err());
    }
}
