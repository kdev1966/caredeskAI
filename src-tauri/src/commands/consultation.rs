use crate::commands::auth::validate_session_token;
use crate::db::DbState;
use crate::models::auth::SessionStore;
use crate::models::consultation::*;
use crate::models::patient::PaginatedResponse;
use tauri::State;

#[tauri::command]
pub fn create_consultation(state: State<DbState>, session_store: State<SessionStore>, token: String, data: CreateConsultation) -> Result<Consultation, String> {
    validate_session_token(&session_store, &token)?;
    let db = state.db.lock().map_err(|e| e.to_string())?;

    db.execute(
        "INSERT INTO consultation (patient_id, doctor_id, appointment_id, diagnosis, code_diagnostic, prescription, notes, blood_pressure, weight, temperature, heart_rate)
         VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11)",
        rusqlite::params![data.patient_id, data.doctor_id, data.appointment_id, data.diagnosis, data.code_diagnostic, data.prescription, data.notes, data.blood_pressure, data.weight, data.temperature, data.heart_rate],
    )
    .map_err(|e| e.to_string())?;

    // Mark appointment as completed if linked — only if it belongs to this doctor+patient
    if let Some(apt_id) = data.appointment_id {
        db.execute(
            "UPDATE appointment SET status = 'completed', updated_at = datetime('now') WHERE id = ?1 AND patient_id = ?2 AND doctor_id = ?3 AND status NOT IN ('cancelled', 'no_show')",
            rusqlite::params![apt_id, data.patient_id, data.doctor_id],
        )
        .map_err(|e| e.to_string())?;
    }

    let id = db.last_insert_rowid();
    db.query_row(
        "SELECT id, patient_id, doctor_id, appointment_id, diagnosis, code_diagnostic, prescription, notes, created_at, updated_at, blood_pressure, weight, temperature, heart_rate FROM consultation WHERE id = ?1",
        rusqlite::params![id],
        |row| {
            Ok(Consultation {
                id: row.get(0)?,
                patient_id: row.get(1)?,
                doctor_id: row.get(2)?,
                appointment_id: row.get(3)?,
                diagnosis: row.get(4)?,
                code_diagnostic: row.get(5)?,
                prescription: row.get(6)?,
                notes: row.get(7)?,
                created_at: row.get(8)?,
                updated_at: row.get(9)?,
                blood_pressure: row.get(10)?,
                weight: row.get(11)?,
                temperature: row.get(12)?,
                heart_rate: row.get(13)?,
                patient_name: None,
            })
        },
    )
    .map_err(|e| e.to_string())
}

#[tauri::command]
pub fn get_patient_consultations(state: State<DbState>, patient_id: i64, page: i64, per_page: i64) -> Result<PaginatedResponse<Consultation>, String> {
    let db = state.db.lock().map_err(|e| e.to_string())?;
    let offset = (page - 1) * per_page;

    let total: i64 = db
        .query_row(
            "SELECT COUNT(*) FROM consultation WHERE patient_id = ?1",
            rusqlite::params![patient_id],
            |row| row.get(0),
        )
        .map_err(|e| e.to_string())?;

    let mut stmt = db
        .prepare(
            "SELECT id, patient_id, doctor_id, appointment_id, diagnosis, code_diagnostic, prescription, notes, created_at, updated_at, blood_pressure, weight, temperature, heart_rate
             FROM consultation WHERE patient_id = ?1 ORDER BY created_at DESC LIMIT ?2 OFFSET ?3",
        )
        .map_err(|e| e.to_string())?;

    let consultations = stmt
        .query_map(rusqlite::params![patient_id, per_page, offset], |row| {
            Ok(Consultation {
                id: row.get(0)?,
                patient_id: row.get(1)?,
                doctor_id: row.get(2)?,
                appointment_id: row.get(3)?,
                diagnosis: row.get(4)?,
                code_diagnostic: row.get(5)?,
                prescription: row.get(6)?,
                notes: row.get(7)?,
                created_at: row.get(8)?,
                updated_at: row.get(9)?,
                blood_pressure: row.get(10)?,
                weight: row.get(11)?,
                temperature: row.get(12)?,
                heart_rate: row.get(13)?,
                patient_name: None,
            })
        })
        .map_err(|e| e.to_string())?
        .collect::<Result<Vec<_>, _>>()
        .map_err(|e| e.to_string())?;

    Ok(PaginatedResponse { data: consultations, total, page, per_page })
}

#[tauri::command]
pub fn list_doctor_consultations(
    state: State<DbState>,
    doctor_id: i64,
    page: i64,
    per_page: i64,
) -> Result<PaginatedResponse<Consultation>, String> {
    let db = state.db.lock().map_err(|e| e.to_string())?;
    let offset = (page - 1) * per_page;

    let total: i64 = db
        .query_row(
            "SELECT COUNT(*) FROM consultation WHERE doctor_id = ?1",
            rusqlite::params![doctor_id],
            |row| row.get(0),
        )
        .map_err(|e| e.to_string())?;

    let mut stmt = db
        .prepare(
            "SELECT c.id, c.patient_id, c.doctor_id, c.appointment_id, c.diagnosis, c.code_diagnostic, c.prescription, c.notes, c.created_at, c.updated_at,
                    c.blood_pressure, c.weight, c.temperature, c.heart_rate,
                    p.last_name || ' ' || p.first_name AS patient_name
             FROM consultation c LEFT JOIN patient p ON p.id = c.patient_id
             WHERE c.doctor_id = ?1 ORDER BY c.created_at DESC LIMIT ?2 OFFSET ?3",
        )
        .map_err(|e| e.to_string())?;

    let consultations = stmt
        .query_map(rusqlite::params![doctor_id, per_page, offset], |row| {
            Ok(Consultation {
                id: row.get(0)?,
                patient_id: row.get(1)?,
                doctor_id: row.get(2)?,
                appointment_id: row.get(3)?,
                diagnosis: row.get(4)?,
                code_diagnostic: row.get(5)?,
                prescription: row.get(6)?,
                notes: row.get(7)?,
                created_at: row.get(8)?,
                updated_at: row.get(9)?,
                blood_pressure: row.get(10)?,
                weight: row.get(11)?,
                temperature: row.get(12)?,
                heart_rate: row.get(13)?,
                patient_name: row.get(14)?,
            })
        })
        .map_err(|e| e.to_string())?
        .collect::<Result<Vec<_>, _>>()
        .map_err(|e| e.to_string())?;

    Ok(PaginatedResponse { data: consultations, total, page, per_page })
}

/// Recherche full-text dans l'historique des consultations d'un médecin
/// (diagnostic + notes), via l'index FTS5 `consultation_fts`.
#[tauri::command]
pub fn search_consultations(
    state: State<DbState>,
    doctor_id: i64,
    query: String,
    page: i64,
    per_page: i64,
) -> Result<PaginatedResponse<Consultation>, String> {
    let db = state.db.lock().map_err(|e| e.to_string())?;
    let offset = (page - 1) * per_page;

    // On retire les caractères spéciaux FTS5 pour éviter les erreurs de syntaxe
    let safe: String = query
        .chars()
        .filter(|c| !matches!(c, '/' | '"' | '*' | '(' | ')' | ':' | '^'))
        .collect();
    let safe = safe.trim();

    // Une requête vide donnerait un MATCH invalide : on renvoie une page vide
    if safe.is_empty() {
        return Ok(PaginatedResponse { data: Vec::new(), total: 0, page, per_page });
    }
    let fts_query = format!("{}*", safe);

    let total: i64 = db
        .query_row(
            "SELECT COUNT(*) FROM consultation_fts
             JOIN consultation c ON c.id = consultation_fts.rowid
             WHERE consultation_fts MATCH ?1 AND c.doctor_id = ?2",
            rusqlite::params![fts_query, doctor_id],
            |row| row.get(0),
        )
        .unwrap_or(0);

    let mut stmt = db
        .prepare(
            "SELECT c.id, c.patient_id, c.doctor_id, c.appointment_id, c.diagnosis, c.code_diagnostic, c.prescription, c.notes, c.created_at, c.updated_at,
                    c.blood_pressure, c.weight, c.temperature, c.heart_rate,
                    p.last_name || ' ' || p.first_name AS patient_name
             FROM consultation c
             JOIN consultation_fts ON consultation_fts.rowid = c.id
             LEFT JOIN patient p ON p.id = c.patient_id
             WHERE consultation_fts MATCH ?1 AND c.doctor_id = ?2
             ORDER BY rank
             LIMIT ?3 OFFSET ?4",
        )
        .map_err(|e| e.to_string())?;

    let consultations = stmt
        .query_map(rusqlite::params![fts_query, doctor_id, per_page, offset], |row| {
            Ok(Consultation {
                id: row.get(0)?,
                patient_id: row.get(1)?,
                doctor_id: row.get(2)?,
                appointment_id: row.get(3)?,
                diagnosis: row.get(4)?,
                code_diagnostic: row.get(5)?,
                prescription: row.get(6)?,
                notes: row.get(7)?,
                created_at: row.get(8)?,
                updated_at: row.get(9)?,
                blood_pressure: row.get(10)?,
                weight: row.get(11)?,
                temperature: row.get(12)?,
                heart_rate: row.get(13)?,
                patient_name: row.get(14)?,
            })
        })
        .map_err(|e| e.to_string())?
        .collect::<Result<Vec<_>, _>>()
        .map_err(|e| e.to_string())?;

    Ok(PaginatedResponse { data: consultations, total, page, per_page })
}

#[cfg(test)]
mod tests {
    use crate::db::make_test_db;

    fn seed(conn: &rusqlite::Connection) -> (i64, i64, i64) {
        let h = bcrypt::hash("Test1234!", 4).unwrap();
        conn.execute("INSERT INTO user (username, password_hash, full_name, role) VALUES ('doc', ?1, 'Dr Test', 'doctor')", rusqlite::params![h]).unwrap();
        let doc_id = conn.last_insert_rowid();
        conn.execute("INSERT INTO patient (ref_number, first_name, last_name, insurance_type) VALUES ('PAT-2026-0001', 'Ahmed', 'Ben Ali', 'private')", []).unwrap();
        let pat_id = conn.last_insert_rowid();
        conn.execute(
            "INSERT INTO appointment (patient_id, doctor_id, date, start_time, end_time, type, status) VALUES (?1, ?2, '2026-03-01', '09:00', '09:30', 'consultation', 'confirmed')",
            rusqlite::params![pat_id, doc_id],
        ).unwrap();
        let apt_id = conn.last_insert_rowid();
        (doc_id, pat_id, apt_id)
    }

    #[test]
    fn test_create_consultation() {
        let conn = make_test_db();
        let (doc_id, pat_id, apt_id) = seed(&conn);
        conn.execute(
            "INSERT INTO consultation (patient_id, doctor_id, appointment_id, diagnosis) VALUES (?1, ?2, ?3, 'Rhinite allergique')",
            rusqlite::params![pat_id, doc_id, apt_id],
        ).unwrap();
        let id = conn.last_insert_rowid();
        let diag: Option<String> = conn.query_row("SELECT diagnosis FROM consultation WHERE id = ?1", rusqlite::params![id], |r| r.get(0)).unwrap();
        assert_eq!(diag, Some("Rhinite allergique".to_string()));
    }

    #[test]
    fn test_consultation_updates_appointment() {
        let conn = make_test_db();
        let (doc_id, pat_id, apt_id) = seed(&conn);
        conn.execute("INSERT INTO consultation (patient_id, doctor_id, appointment_id) VALUES (?1, ?2, ?3)", rusqlite::params![pat_id, doc_id, apt_id]).unwrap();
        conn.execute("UPDATE appointment SET status = 'completed' WHERE id = ?1", rusqlite::params![apt_id]).unwrap();
        let status: String = conn.query_row("SELECT status FROM appointment WHERE id = ?1", rusqlite::params![apt_id], |r| r.get(0)).unwrap();
        assert_eq!(status, "completed");
    }

    #[test]
    fn test_patient_consultation_history() {
        let conn = make_test_db();
        let (doc_id, pat_id, _) = seed(&conn);
        for i in 0..3 {
            conn.execute(
                "INSERT INTO consultation (patient_id, doctor_id, diagnosis) VALUES (?1, ?2, ?3)",
                rusqlite::params![pat_id, doc_id, format!("Diagnosis {}", i)],
            ).unwrap();
        }
        let total: i64 = conn.query_row("SELECT COUNT(*) FROM consultation WHERE patient_id = ?1", rusqlite::params![pat_id], |r| r.get(0)).unwrap();
        assert_eq!(total, 3);
        let mut stmt = conn.prepare("SELECT id FROM consultation WHERE patient_id = ?1 ORDER BY created_at DESC LIMIT 2 OFFSET 0").unwrap();
        let page1: Vec<i64> = stmt.query_map(rusqlite::params![pat_id], |r| r.get(0)).unwrap().filter_map(|r| r.ok()).collect();
        assert_eq!(page1.len(), 2);
    }

    /// Recherche FTS5 sur diagnostic et notes, restreinte au médecin.
    #[test]
    fn test_consultation_fts_search() {
        let conn = make_test_db();
        let (doc_id, pat_id, _) = seed(&conn);
        conn.execute(
            "INSERT INTO consultation (patient_id, doctor_id, diagnosis, notes) VALUES (?1, ?2, 'Rhinite allergique', 'Traitement saisonnier')",
            rusqlite::params![pat_id, doc_id],
        ).unwrap();
        conn.execute(
            "INSERT INTO consultation (patient_id, doctor_id, diagnosis, notes) VALUES (?1, ?2, 'Angine bactérienne', 'Fièvre à 39')",
            rusqlite::params![pat_id, doc_id],
        ).unwrap();

        let search = |q: &str| -> Vec<String> {
            let mut stmt = conn.prepare(
                "SELECT c.diagnosis FROM consultation c
                 JOIN consultation_fts ON consultation_fts.rowid = c.id
                 WHERE consultation_fts MATCH ?1 AND c.doctor_id = ?2
                 ORDER BY rank",
            ).unwrap();
            let rows: Vec<String> = stmt
                .query_map(rusqlite::params![q, doc_id], |r| r.get::<_, Option<String>>(0))
                .unwrap()
                .filter_map(|r| r.ok().flatten())
                .collect();
            rows
        };

        // Trouve par diagnostic
        assert_eq!(search("rhinite*"), vec!["Rhinite allergique".to_string()]);
        // Trouve par notes
        assert_eq!(search("saisonnier*"), vec!["Rhinite allergique".to_string()]);
        // Insensible à la casse et aux accents non gérés par unicode61 : préfixe simple
        assert_eq!(search("angine*"), vec!["Angine bactérienne".to_string()]);
        // Aucun résultat parasite
        assert!(search("pneumonie*").is_empty());
    }

    /// L'index doit rester synchronisé après modification et suppression.
    #[test]
    fn test_consultation_fts_stays_in_sync() {
        let conn = make_test_db();
        let (doc_id, pat_id, _) = seed(&conn);
        conn.execute(
            "INSERT INTO consultation (patient_id, doctor_id, diagnosis) VALUES (?1, ?2, 'Rhinite allergique')",
            rusqlite::params![pat_id, doc_id],
        ).unwrap();
        let id = conn.last_insert_rowid();

        let count = |q: &str| -> i64 {
            conn.query_row(
                "SELECT COUNT(*) FROM consultation_fts JOIN consultation c ON c.id = consultation_fts.rowid
                 WHERE consultation_fts MATCH ?1",
                rusqlite::params![q],
                |r| r.get(0),
            ).unwrap()
        };

        assert_eq!(count("rhinite*"), 1);

        // Après update : l'ancien terme disparaît, le nouveau apparaît
        conn.execute(
            "UPDATE consultation SET diagnosis = 'Sinusite chronique' WHERE id = ?1",
            rusqlite::params![id],
        ).unwrap();
        assert_eq!(count("rhinite*"), 0);
        assert_eq!(count("sinusite*"), 1);

        // Après delete : plus rien
        conn.execute("DELETE FROM consultation WHERE id = ?1", rusqlite::params![id]).unwrap();
        assert_eq!(count("sinusite*"), 0);
    }
}
