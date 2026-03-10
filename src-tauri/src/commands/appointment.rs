use crate::commands::auth::{validate_session_token, require_role};
use crate::db::DbState;
use crate::models::appointment::*;
use crate::models::auth::SessionStore;
use crate::models::patient::PaginatedResponse;
use tauri::State;

fn log_audit(db: &rusqlite::Connection, user_id: i64, action: &str, record_id: i64, details: &str) {
    let _ = db.execute(
        "INSERT INTO audit_log (user_id, action, table_name, record_id, details) VALUES (?1, ?2, 'appointment', ?3, ?4)",
        rusqlite::params![user_id, action, record_id, details],
    );
}

fn row_to_appointment(row: &rusqlite::Row) -> rusqlite::Result<Appointment> {
    Ok(Appointment {
        id: row.get(0)?,
        patient_id: row.get(1)?,
        doctor_id: row.get(2)?,
        date: row.get(3)?,
        start_time: row.get(4)?,
        end_time: row.get(5)?,
        appointment_type: row.get(6)?,
        status: row.get(7)?,
        fee: row.get(8)?,
        reason: row.get(9)?,
        notes: row.get(10)?,
        arrived_at: row.get(11)?,
        created_at: row.get(12)?,
        updated_at: row.get(13)?,
        deleted_at: row.get(14)?,
        patient_name: row.get(15)?,
        insurance_type: row.get(16)?,
    })
}

const SELECT_APPOINTMENT: &str =
    "SELECT a.id, a.patient_id, a.doctor_id, a.date, a.start_time, a.end_time, a.type, a.status, a.fee, a.reason, a.notes, a.arrived_at, a.created_at, a.updated_at, a.deleted_at, p.last_name || ' ' || p.first_name AS patient_name, p.insurance_type FROM appointment a LEFT JOIN patient p ON p.id = a.patient_id";

fn check_conflict(
    db: &rusqlite::Connection,
    doctor_id: i64,
    date: &str,
    start_time: &str,
    end_time: &str,
    exclude_id: Option<i64>,
) -> Result<(), String> {
    let exclude = exclude_id.unwrap_or(-1);
    let count: i64 = db
        .query_row(
            "SELECT COUNT(*) FROM appointment
             WHERE doctor_id = ?1 AND date = ?2 AND deleted_at IS NULL
             AND status != 'cancelled' AND id != ?5
             AND (start_time < ?4 AND end_time > ?3)",
            rusqlite::params![doctor_id, date, start_time, end_time, exclude],
            |row| row.get(0),
        )
        .map_err(|e| e.to_string())?;

    if count > 0 {
        return Err("Conflit horaire : un rendez-vous existe déjà sur ce créneau.".into());
    }
    Ok(())
}

fn get_suggested_fee(db: &rusqlite::Connection, _patient_id: i64) -> f64 {
    // Honoraire RDV = tarif réel du médecin (consultation_fee) pour TOUS les patients.
    // Le split CNAM (part patient / part CNAM) est géré au moment du paiement :
    // CNAM rembourse un montant fixe (cnam_fee - ticket), le patient paie
    // le ticket modérateur + éventuel dépassement d'honoraires.
    db.query_row(
        "SELECT consultation_fee FROM cabinet_settings WHERE id = 1",
        [],
        |row| row.get(0),
    )
    .unwrap_or(25.0)
}

#[tauri::command]
pub fn create_appointment(
    state: State<DbState>,
    session_store: State<SessionStore>,
    token: String,
    data: CreateAppointment,
) -> Result<Appointment, String> {
    let session = validate_session_token(&session_store, &token)?;
    let user_id = session.user_id;
    let db = state.db.lock().map_err(|e| e.to_string())?;
    let apt_type = data.appointment_type.as_deref().unwrap_or("consultation");

    if data.start_time >= data.end_time {
        return Err("L'heure de début doit être avant l'heure de fin.".into());
    }

    check_conflict(&db, data.doctor_id, &data.date, &data.start_time, &data.end_time, None)?;

    let fee = data.fee.unwrap_or_else(|| get_suggested_fee(&db, data.patient_id));

    db.execute(
        "INSERT INTO appointment (patient_id, doctor_id, date, start_time, end_time, type, fee, reason, notes)
         VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9)",
        rusqlite::params![
            data.patient_id, data.doctor_id, data.date,
            data.start_time, data.end_time, apt_type, fee, data.reason, data.notes
        ],
    )
    .map_err(|e| e.to_string())?;

    let id = db.last_insert_rowid();
    log_audit(&db, user_id, "create", id, &format!("RDV créé le {} à {}", data.date, data.start_time));

    db.query_row(
        &format!("{} WHERE a.id = ?1", SELECT_APPOINTMENT),
        rusqlite::params![id],
        row_to_appointment,
    )
    .map_err(|e| e.to_string())
}

#[tauri::command]
pub fn update_appointment(
    state: State<DbState>,
    session_store: State<SessionStore>,
    token: String,
    id: i64,
    data: UpdateAppointment,
) -> Result<Appointment, String> {
    let session = validate_session_token(&session_store, &token)?;
    let user_id = session.user_id;
    let db = state.db.lock().map_err(|e| e.to_string())?;

    let current = db
        .query_row(
            &format!("{} WHERE a.id = ?1", SELECT_APPOINTMENT),
            rusqlite::params![id],
            row_to_appointment,
        )
        .map_err(|e| e.to_string())?;

    let doctor_id = data.doctor_id.unwrap_or(current.doctor_id);
    let date = data.date.as_deref().unwrap_or(&current.date);
    let start_time = data.start_time.as_deref().unwrap_or(&current.start_time);
    let end_time = data.end_time.as_deref().unwrap_or(&current.end_time);

    if start_time >= end_time {
        return Err("L'heure de début doit être avant l'heure de fin.".into());
    }

    check_conflict(&db, doctor_id, date, start_time, end_time, Some(id))?;

    db.execute(
        "UPDATE appointment SET patient_id = ?1, doctor_id = ?2, date = ?3, start_time = ?4, end_time = ?5, type = ?6, status = ?7, fee = ?8, reason = ?9, notes = ?10, updated_at = datetime('now') WHERE id = ?11",
        rusqlite::params![
            data.patient_id.unwrap_or(current.patient_id),
            doctor_id, date, start_time, end_time,
            data.appointment_type.as_deref().unwrap_or(&current.appointment_type),
            data.status.as_deref().unwrap_or(&current.status),
            data.fee.unwrap_or(current.fee),
            data.reason.as_deref().or(current.reason.as_deref()),
            data.notes.as_deref().or(current.notes.as_deref()),
            id
        ],
    )
    .map_err(|e| e.to_string())?;

    log_audit(&db, user_id, "update", id, "RDV modifié");

    db.query_row(
        &format!("{} WHERE a.id = ?1", SELECT_APPOINTMENT),
        rusqlite::params![id],
        row_to_appointment,
    )
    .map_err(|e| e.to_string())
}

#[tauri::command]
pub fn cancel_appointment(state: State<DbState>, session_store: State<SessionStore>, token: String, id: i64) -> Result<(), String> {
    let session = validate_session_token(&session_store, &token)?;
    let user_id = session.user_id;
    let db = state.db.lock().map_err(|e| e.to_string())?;
    db.execute(
        "UPDATE appointment SET status = 'cancelled', deleted_at = datetime('now'), updated_at = datetime('now') WHERE id = ?1",
        rusqlite::params![id],
    )
    .map_err(|e| e.to_string())?;
    log_audit(&db, user_id, "cancel", id, "RDV annulé");
    Ok(())
}

#[tauri::command]
pub fn update_appointment_status(
    state: State<DbState>,
    session_store: State<SessionStore>,
    token: String,
    id: i64,
    status: String,
) -> Result<Appointment, String> {
    let session = validate_session_token(&session_store, &token)?;
    let user_id = session.user_id;
    let valid = ["pending", "confirmed", "arrived", "in_progress", "cancelled", "completed", "no_show"];
    if !valid.contains(&status.as_str()) {
        return Err(format!("Statut invalide : {}", status));
    }

    let db = state.db.lock().map_err(|e| e.to_string())?;

    if status == "arrived" {
        db.execute(
            "UPDATE appointment SET status = ?1, arrived_at = datetime('now', 'localtime'), updated_at = datetime('now') WHERE id = ?2",
            rusqlite::params![status, id],
        )
        .map_err(|e| e.to_string())?;
    } else {
        db.execute(
            "UPDATE appointment SET status = ?1, updated_at = datetime('now') WHERE id = ?2",
            rusqlite::params![status, id],
        )
        .map_err(|e| e.to_string())?;
    }

    log_audit(&db, user_id, "status_change", id, &format!("Statut → {}", status));

    db.query_row(
        &format!("{} WHERE a.id = ?1", SELECT_APPOINTMENT),
        rusqlite::params![id],
        row_to_appointment,
    )
    .map_err(|e| e.to_string())
}

#[tauri::command]
pub fn get_appointment(state: State<DbState>, id: i64) -> Result<Appointment, String> {
    let db = state.db.lock().map_err(|e| e.to_string())?;
    db.query_row(
        &format!("{} WHERE a.id = ?1", SELECT_APPOINTMENT),
        rusqlite::params![id],
        row_to_appointment,
    )
    .map_err(|e| e.to_string())
}

#[tauri::command]
pub fn list_appointments(
    state: State<DbState>,
    filters: AppointmentFilters,
) -> Result<PaginatedResponse<Appointment>, String> {
    let db = state.db.lock().map_err(|e| e.to_string())?;
    let page = filters.page.unwrap_or(1);
    let per_page = filters.per_page.unwrap_or(20);
    let offset = (page - 1) * per_page;

    let from_clause = "appointment a LEFT JOIN patient p ON p.id = a.patient_id";

    let mut conditions = vec!["a.deleted_at IS NULL".to_string()];
    let mut params: Vec<Box<dyn rusqlite::types::ToSql>> = Vec::new();

    if let Some(ref date) = filters.date {
        params.push(Box::new(date.clone()));
        conditions.push(format!("a.date = ?{}", params.len()));
    }
    if let Some(ref date_from) = filters.date_from {
        params.push(Box::new(date_from.clone()));
        conditions.push(format!("a.date >= ?{}", params.len()));
    }
    if let Some(ref date_to) = filters.date_to {
        params.push(Box::new(date_to.clone()));
        conditions.push(format!("a.date <= ?{}", params.len()));
    }
    if let Some(ref status) = filters.status {
        params.push(Box::new(status.clone()));
        conditions.push(format!("a.status = ?{}", params.len()));
    }
    if let Some(doctor_id) = filters.doctor_id {
        params.push(Box::new(doctor_id));
        conditions.push(format!("a.doctor_id = ?{}", params.len()));
    }
    if let Some(patient_id) = filters.patient_id {
        params.push(Box::new(patient_id));
        conditions.push(format!("a.patient_id = ?{}", params.len()));
    }
    if let Some(ref insurance_type) = filters.insurance_type {
        params.push(Box::new(insurance_type.clone()));
        conditions.push(format!("p.insurance_type = ?{}", params.len()));
    }

    let where_clause = conditions.join(" AND ");
    let count_sql = format!("SELECT COUNT(*) FROM {} WHERE {}", from_clause, where_clause);
    let total: i64 = db
        .query_row(
            &count_sql,
            rusqlite::params_from_iter(params.iter().map(|p| p.as_ref())),
            |row| row.get(0),
        )
        .map_err(|e| e.to_string())?;

    params.push(Box::new(per_page));
    let limit_idx = params.len();
    params.push(Box::new(offset));
    let offset_idx = params.len();

    let sql = format!(
        "SELECT a.id, a.patient_id, a.doctor_id, a.date, a.start_time, a.end_time, a.type, a.status, a.fee, a.reason, a.notes, a.arrived_at, a.created_at, a.updated_at, a.deleted_at, p.last_name || ' ' || p.first_name AS patient_name, p.insurance_type
         FROM {} WHERE {} ORDER BY a.date DESC, a.start_time ASC LIMIT ?{} OFFSET ?{}",
        from_clause, where_clause, limit_idx, offset_idx
    );

    let mut stmt = db.prepare(&sql).map_err(|e| e.to_string())?;
    let appointments = stmt
        .query_map(
            rusqlite::params_from_iter(params.iter().map(|p| p.as_ref())),
            row_to_appointment,
        )
        .map_err(|e| e.to_string())?
        .collect::<Result<Vec<_>, _>>()
        .map_err(|e| e.to_string())?;

    Ok(PaginatedResponse { data: appointments, total, page, per_page })
}

#[tauri::command]
pub fn get_daily_appointments(
    state: State<DbState>,
    doctor_id: i64,
    date: String,
) -> Result<Vec<Appointment>, String> {
    let db = state.db.lock().map_err(|e| e.to_string())?;
    let mut stmt = db
        .prepare(&format!(
            "{} WHERE a.doctor_id = ?1 AND a.date = ?2 AND a.deleted_at IS NULL ORDER BY a.start_time ASC",
            SELECT_APPOINTMENT
        ))
        .map_err(|e| e.to_string())?;

    let result = stmt
        .query_map(rusqlite::params![doctor_id, date], row_to_appointment)
        .map_err(|e| e.to_string())?
        .collect::<Result<Vec<_>, _>>()
        .map_err(|e| e.to_string())?;

    Ok(result)
}

#[tauri::command]
pub fn get_weekly_appointments(
    state: State<DbState>,
    doctor_id: i64,
    start_date: String,
) -> Result<Vec<Appointment>, String> {
    let db = state.db.lock().map_err(|e| e.to_string())?;
    let mut stmt = db
        .prepare(&format!(
            "{} WHERE a.doctor_id = ?1 AND a.date >= ?2 AND a.date < date(?2, '+7 days') AND a.deleted_at IS NULL ORDER BY a.date ASC, a.start_time ASC",
            SELECT_APPOINTMENT
        ))
        .map_err(|e| e.to_string())?;

    let result = stmt
        .query_map(rusqlite::params![doctor_id, start_date], row_to_appointment)
        .map_err(|e| e.to_string())?
        .collect::<Result<Vec<_>, _>>()
        .map_err(|e| e.to_string())?;

    Ok(result)
}

#[tauri::command]
pub fn check_availability(
    state: State<DbState>,
    doctor_id: i64,
    date: String,
    start_time: String,
    end_time: String,
    exclude_id: Option<i64>,
) -> Result<bool, String> {
    let db = state.db.lock().map_err(|e| e.to_string())?;
    Ok(check_conflict(&db, doctor_id, &date, &start_time, &end_time, exclude_id).is_ok())
}

// ── Appointment reasons ─────────────────────────────────────────────────────

#[tauri::command]
pub fn list_appointment_reasons(state: State<DbState>) -> Result<Vec<AppointmentReason>, String> {
    let db = state.db.lock().map_err(|e| e.to_string())?;
    let mut stmt = db
        .prepare("SELECT id, label, sort_order FROM appointment_reason ORDER BY sort_order ASC, label ASC")
        .map_err(|e| e.to_string())?;
    let result = stmt
        .query_map([], |row| {
            Ok(AppointmentReason {
                id: row.get(0)?,
                label: row.get(1)?,
                sort_order: row.get(2)?,
            })
        })
        .map_err(|e| e.to_string())?
        .collect::<Result<Vec<_>, _>>()
        .map_err(|e| e.to_string())?;
    Ok(result)
}

#[tauri::command]
pub fn save_appointment_reasons(
    state: State<DbState>,
    session_store: State<SessionStore>,
    token: String,
    reasons: Vec<String>,
) -> Result<Vec<AppointmentReason>, String> {
    require_role(&session_store, &token, &["admin"])?;
    let db = state.db.lock().map_err(|e| e.to_string())?;
    db.execute("DELETE FROM appointment_reason", []).map_err(|e| e.to_string())?;
    for (i, label) in reasons.iter().enumerate() {
        let trimmed = label.trim();
        if !trimmed.is_empty() {
            db.execute(
                "INSERT INTO appointment_reason (label, sort_order) VALUES (?1, ?2)",
                rusqlite::params![trimmed, i as i64],
            )
            .map_err(|e| e.to_string())?;
        }
    }
    drop(db);
    list_appointment_reasons(state)
}

// ── Doctor schedule ─────────────────────────────────────────────────────────

#[tauri::command]
pub fn get_doctor_schedule(
    state: State<DbState>,
    doctor_id: i64,
) -> Result<Vec<DoctorSchedule>, String> {
    let db = state.db.lock().map_err(|e| e.to_string())?;
    let mut stmt = db
        .prepare("SELECT id, doctor_id, day_of_week, start_time, end_time, is_working, is_afternoon, start_time2, end_time2 FROM doctor_schedule WHERE doctor_id = ?1 ORDER BY day_of_week")
        .map_err(|e| e.to_string())?;
    let result = stmt
        .query_map(rusqlite::params![doctor_id], |row| {
            Ok(DoctorSchedule {
                id: row.get(0)?,
                doctor_id: row.get(1)?,
                day_of_week: row.get(2)?,
                start_time: row.get(3)?,
                end_time: row.get(4)?,
                is_working: row.get(5)?,
                is_afternoon: row.get(6)?,
                start_time2: row.get(7)?,
                end_time2: row.get(8)?,
            })
        })
        .map_err(|e| e.to_string())?
        .collect::<Result<Vec<_>, _>>()
        .map_err(|e| e.to_string())?;
    Ok(result)
}

#[tauri::command]
pub fn save_doctor_schedule(
    state: State<DbState>,
    session_store: State<SessionStore>,
    token: String,
    doctor_id: i64,
    schedule: Vec<SaveDoctorSchedule>,
) -> Result<Vec<DoctorSchedule>, String> {
    require_role(&session_store, &token, &["admin"])?;
    let db = state.db.lock().map_err(|e| e.to_string())?;
    db.execute("DELETE FROM doctor_schedule WHERE doctor_id = ?1", rusqlite::params![doctor_id])
        .map_err(|e| e.to_string())?;
    for s in &schedule {
        db.execute(
            "INSERT INTO doctor_schedule (doctor_id, day_of_week, start_time, end_time, is_working, is_afternoon, start_time2, end_time2) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8)",
            rusqlite::params![doctor_id, s.day_of_week, s.start_time, s.end_time, s.is_working, s.is_afternoon, s.start_time2, s.end_time2],
        )
        .map_err(|e| e.to_string())?;
    }
    drop(db);
    get_doctor_schedule(state, doctor_id)
}

// ── Doctor absences ─────────────────────────────────────────────────────────

#[tauri::command]
pub fn list_doctor_absences(
    state: State<DbState>,
    doctor_id: i64,
) -> Result<Vec<DoctorAbsence>, String> {
    let db = state.db.lock().map_err(|e| e.to_string())?;
    let mut stmt = db
        .prepare("SELECT id, doctor_id, date_from, date_to, reason FROM doctor_absence WHERE doctor_id = ?1 ORDER BY date_from DESC")
        .map_err(|e| e.to_string())?;
    let result = stmt
        .query_map(rusqlite::params![doctor_id], |row| {
            Ok(DoctorAbsence {
                id: row.get(0)?,
                doctor_id: row.get(1)?,
                date_from: row.get(2)?,
                date_to: row.get(3)?,
                reason: row.get(4)?,
            })
        })
        .map_err(|e| e.to_string())?
        .collect::<Result<Vec<_>, _>>()
        .map_err(|e| e.to_string())?;
    Ok(result)
}

#[tauri::command]
pub fn create_doctor_absence(
    state: State<DbState>,
    session_store: State<SessionStore>,
    token: String,
    doctor_id: i64,
    date_from: String,
    date_to: String,
    reason: Option<String>,
) -> Result<DoctorAbsence, String> {
    require_role(&session_store, &token, &["admin"])?;
    let db = state.db.lock().map_err(|e| e.to_string())?;
    db.execute(
        "INSERT INTO doctor_absence (doctor_id, date_from, date_to, reason) VALUES (?1, ?2, ?3, ?4)",
        rusqlite::params![doctor_id, date_from, date_to, reason],
    )
    .map_err(|e| e.to_string())?;
    let id = db.last_insert_rowid();
    Ok(DoctorAbsence { id, doctor_id, date_from, date_to, reason })
}

#[tauri::command]
pub fn delete_doctor_absence(
    state: State<DbState>,
    session_store: State<SessionStore>,
    token: String,
    id: i64,
) -> Result<(), String> {
    require_role(&session_store, &token, &["admin"])?;
    let db = state.db.lock().map_err(|e| e.to_string())?;
    db.execute("DELETE FROM doctor_absence WHERE id = ?1", rusqlite::params![id])
        .map_err(|e| e.to_string())?;
    Ok(())
}

// ── Recurring appointments ──────────────────────────────────────────────────

#[derive(Debug, serde::Serialize)]
pub struct RecurringResult {
    pub created: Vec<Appointment>,
    pub conflicts: Vec<String>,
}

#[tauri::command]
pub fn create_recurring_appointments(
    state: State<DbState>,
    session_store: State<SessionStore>,
    token: String,
    data: CreateAppointment,
    frequency: String,
    occurrences: i64,
) -> Result<RecurringResult, String> {
    let session = validate_session_token(&session_store, &token)?;
    let user_id = session.user_id;
    let db = state.db.lock().map_err(|e| e.to_string())?;

    let apt_type = data.appointment_type.as_deref().unwrap_or("consultation");
    let fee = data.fee.unwrap_or_else(|| get_suggested_fee(&db, data.patient_id));

    let days_interval: i64 = match frequency.as_str() {
        "weekly" => 7,
        "biweekly" => 14,
        "monthly" => 30,
        _ => return Err("Fréquence invalide. Utilisez : weekly, biweekly, monthly.".into()),
    };

    let mut created = Vec::new();
    let mut conflicts = Vec::new();

    for i in 0..occurrences {
        // Calculate date offset
        let date_sql = format!("SELECT date('{}', '+{} days')", data.date, i * days_interval);
        let apt_date: String = db
            .query_row(&date_sql, [], |row| row.get(0))
            .map_err(|e| e.to_string())?;

        if check_conflict(&db, data.doctor_id, &apt_date, &data.start_time, &data.end_time, None).is_err() {
            conflicts.push(format!("{} à {}", apt_date, data.start_time));
            continue;
        }

        db.execute(
            "INSERT INTO appointment (patient_id, doctor_id, date, start_time, end_time, type, fee, reason, notes)
             VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9)",
            rusqlite::params![
                data.patient_id, data.doctor_id, apt_date,
                data.start_time, data.end_time, apt_type, fee, data.reason, data.notes
            ],
        )
        .map_err(|e| e.to_string())?;

        let id = db.last_insert_rowid();
        log_audit(&db, user_id, "create", id, &format!("RDV récurrent créé le {} à {}", apt_date, data.start_time));

        let apt = db
            .query_row(
                &format!("{} WHERE a.id = ?1", SELECT_APPOINTMENT),
                rusqlite::params![id],
                row_to_appointment,
            )
            .map_err(|e| e.to_string())?;
        created.push(apt);
    }

    Ok(RecurringResult { created, conflicts })
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::db::make_test_db;

    fn seed_doctor_patient(conn: &rusqlite::Connection) -> (i64, i64) {
        let h = bcrypt::hash("Test1234!", 4).unwrap();
        conn.execute("INSERT INTO user (username, password_hash, full_name, role) VALUES ('doc', ?1, 'Dr Test', 'doctor')", rusqlite::params![h]).unwrap();
        let doc_id = conn.last_insert_rowid();
        conn.execute("INSERT INTO patient (ref_number, first_name, last_name, insurance_type) VALUES ('PAT-2026-0001', 'Ahmed', 'Ben Ali', 'private')", []).unwrap();
        let pat_id = conn.last_insert_rowid();
        (doc_id, pat_id)
    }

    fn insert_apt(conn: &rusqlite::Connection, doc: i64, pat: i64, date: &str, start: &str, end: &str) -> i64 {
        conn.execute(
            "INSERT INTO appointment (patient_id, doctor_id, date, start_time, end_time, type) VALUES (?1, ?2, ?3, ?4, ?5, 'consultation')",
            rusqlite::params![pat, doc, date, start, end],
        ).unwrap();
        conn.last_insert_rowid()
    }

    #[test]
    fn test_create_appointment() {
        let conn = make_test_db();
        let (doc, pat) = seed_doctor_patient(&conn);
        let id = insert_apt(&conn, doc, pat, "2026-03-01", "09:00", "09:30");
        assert!(id > 0);
        let status: String = conn.query_row("SELECT status FROM appointment WHERE id = ?1", rusqlite::params![id], |r| r.get(0)).unwrap();
        assert_eq!(status, "pending");
    }

    #[test]
    fn test_conflict_detection() {
        let conn = make_test_db();
        let (doc, pat) = seed_doctor_patient(&conn);
        insert_apt(&conn, doc, pat, "2026-03-01", "09:00", "09:30");
        // Same slot — unique index should reject
        let result = conn.execute(
            "INSERT INTO appointment (patient_id, doctor_id, date, start_time, end_time, type) VALUES (?1, ?2, '2026-03-01', '09:00', '09:30', 'consultation')",
            rusqlite::params![pat, doc],
        );
        assert!(result.is_err(), "Duplicate slot should be rejected by unique index");
    }

    #[test]
    fn test_overlap_detection() {
        let conn = make_test_db();
        let (doc, pat) = seed_doctor_patient(&conn);
        insert_apt(&conn, doc, pat, "2026-03-01", "09:00", "09:30");
        let result = check_conflict(&conn, doc, "2026-03-01", "09:15", "09:45", None);
        assert!(result.is_err(), "Overlapping appointment should fail check_conflict");
    }

    #[test]
    fn test_no_overlap_adjacent_times() {
        let conn = make_test_db();
        let (doc, pat) = seed_doctor_patient(&conn);
        insert_apt(&conn, doc, pat, "2026-03-01", "09:00", "09:30");
        let result = check_conflict(&conn, doc, "2026-03-01", "09:30", "10:00", None);
        assert!(result.is_ok(), "Adjacent (non-overlapping) appointment should be allowed");
    }

    #[test]
    fn test_cancel_appointment() {
        let conn = make_test_db();
        let (doc, pat) = seed_doctor_patient(&conn);
        let id = insert_apt(&conn, doc, pat, "2026-03-01", "10:00", "10:30");
        conn.execute("UPDATE appointment SET status = 'cancelled', deleted_at = datetime('now') WHERE id = ?1", rusqlite::params![id]).unwrap();
        let status: String = conn.query_row("SELECT status FROM appointment WHERE id = ?1", rusqlite::params![id], |r| r.get(0)).unwrap();
        assert_eq!(status, "cancelled");
    }

    #[test]
    fn test_status_transitions() {
        let conn = make_test_db();
        let (doc, pat) = seed_doctor_patient(&conn);
        let id = insert_apt(&conn, doc, pat, "2026-03-01", "11:00", "11:30");
        for status in ["pending", "confirmed", "completed", "no_show"] {
            conn.execute("UPDATE appointment SET status = ?1 WHERE id = ?2", rusqlite::params![status, id]).unwrap();
            let current: String = conn.query_row("SELECT status FROM appointment WHERE id = ?1", rusqlite::params![id], |r| r.get(0)).unwrap();
            assert_eq!(current, status);
        }
    }

    #[test]
    fn test_daily_appointments() {
        let conn = make_test_db();
        let (doc, pat) = seed_doctor_patient(&conn);
        insert_apt(&conn, doc, pat, "2026-03-01", "09:00", "09:30");
        insert_apt(&conn, doc, pat, "2026-03-01", "10:00", "10:30");
        insert_apt(&conn, doc, pat, "2026-03-02", "09:00", "09:30");
        let count: i64 = conn.query_row(
            "SELECT COUNT(*) FROM appointment WHERE doctor_id = ?1 AND date = '2026-03-01' AND deleted_at IS NULL",
            rusqlite::params![doc], |r| r.get(0)
        ).unwrap();
        assert_eq!(count, 2);
    }

    #[test]
    fn test_filter_by_status() {
        let conn = make_test_db();
        let (doc, pat) = seed_doctor_patient(&conn);
        let id1 = insert_apt(&conn, doc, pat, "2026-03-01", "09:00", "09:30");
        insert_apt(&conn, doc, pat, "2026-03-01", "10:00", "10:30");
        conn.execute("UPDATE appointment SET status = 'completed' WHERE id = ?1", rusqlite::params![id1]).unwrap();
        let count: i64 = conn.query_row("SELECT COUNT(*) FROM appointment WHERE status = 'completed' AND deleted_at IS NULL", [], |r| r.get(0)).unwrap();
        assert_eq!(count, 1);
    }

    #[test]
    fn test_filter_by_date_range() {
        let conn = make_test_db();
        let (doc, pat) = seed_doctor_patient(&conn);
        insert_apt(&conn, doc, pat, "2026-03-01", "09:00", "09:30");
        insert_apt(&conn, doc, pat, "2026-03-05", "09:00", "09:30");
        insert_apt(&conn, doc, pat, "2026-03-10", "09:00", "09:30");
        let count: i64 = conn.query_row(
            "SELECT COUNT(*) FROM appointment WHERE date >= '2026-03-01' AND date <= '2026-03-05' AND deleted_at IS NULL",
            [], |r| r.get(0)
        ).unwrap();
        assert_eq!(count, 2);
    }
}
