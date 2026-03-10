use crate::commands::auth::validate_session_token;
use crate::db::DbState;
use crate::models::auth::SessionStore;
use crate::models::payment::*;
use crate::models::patient::PaginatedResponse;
use tauri::State;

#[tauri::command]
pub fn get_monthly_report(state: State<DbState>, month: String) -> Result<Vec<MonthlyReportLine>, String> {
    let db = state.db.lock().map_err(|e| e.to_string())?;
    let mut stmt = db.prepare(
        "SELECT COALESCE(a.date, strftime('%Y-%m-%d', pay.paid_at)) AS date,
                p.last_name || ' ' || p.first_name AS patient_name,
                pay.amount, pay.method, pay.is_cnam, pay.cnam_amount,
                CASE WHEN pay.is_cnam = 1 THEN pay.amount - pay.cnam_amount ELSE pay.amount END AS patient_share,
                pay.status, pay.notes
         FROM payment pay
         LEFT JOIN patient p ON p.id = pay.patient_id
         LEFT JOIN appointment a ON a.id = pay.appointment_id
         WHERE strftime('%Y-%m', COALESCE(pay.paid_at, pay.created_at)) = ?1
         ORDER BY date ASC, pay.created_at ASC",
    ).map_err(|e| e.to_string())?;

    let rows = stmt.query_map(rusqlite::params![month], |row| {
        Ok(MonthlyReportLine {
            date: row.get(0)?,
            patient_name: row.get(1)?,
            amount: row.get(2)?,
            method: row.get(3)?,
            is_cnam: row.get(4)?,
            cnam_amount: row.get(5)?,
            patient_share: row.get(6)?,
            status: row.get(7)?,
            notes: row.get(8)?,
        })
    }).map_err(|e| e.to_string())?
    .collect::<Result<Vec<_>, _>>()
    .map_err(|e| e.to_string())?;

    Ok(rows)
}

#[tauri::command]
pub fn get_cnam_report(state: State<DbState>, month: String) -> Result<Vec<CnamReportLine>, String> {
    let db = state.db.lock().map_err(|e| e.to_string())?;
    let mut stmt = db.prepare(
        "SELECT COALESCE(a.date, strftime('%Y-%m-%d', pay.paid_at)) AS date,
                p.last_name || ' ' || p.first_name AS patient_name,
                pay.amount, pay.cnam_amount,
                (pay.amount - pay.cnam_amount) AS patient_share,
                pay.status, pay.method
         FROM payment pay
         LEFT JOIN patient p ON p.id = pay.patient_id
         LEFT JOIN appointment a ON a.id = pay.appointment_id
         WHERE pay.is_cnam = 1
           AND strftime('%Y-%m', COALESCE(pay.paid_at, pay.created_at)) = ?1
           AND pay.status NOT IN ('cancelled', 'refunded')
         ORDER BY date ASC",
    ).map_err(|e| e.to_string())?;

    let rows = stmt.query_map(rusqlite::params![month], |row| {
        Ok(CnamReportLine {
            date: row.get(0)?,
            patient_name: row.get(1)?,
            amount: row.get(2)?,
            cnam_amount: row.get(3)?,
            patient_share: row.get(4)?,
            status: row.get(5)?,
            method: row.get(6)?,
        })
    }).map_err(|e| e.to_string())?
    .collect::<Result<Vec<_>, _>>()
    .map_err(|e| e.to_string())?;

    Ok(rows)
}

const SELECT_PAYMENT: &str =
    "SELECT py.id, py.patient_id, py.consultation_id, py.amount, py.method, py.is_cnam, py.cnam_amount, py.status, py.notes, py.paid_at, py.created_at, py.appointment_id, p.last_name || ' ' || p.first_name AS patient_name, py.cnam_paid_at FROM payment py LEFT JOIN patient p ON p.id = py.patient_id";

fn row_to_payment(row: &rusqlite::Row) -> rusqlite::Result<Payment> {
    Ok(Payment {
        id: row.get(0)?,
        patient_id: row.get(1)?,
        consultation_id: row.get(2)?,
        amount: row.get(3)?,
        method: row.get(4)?,
        is_cnam: row.get(5)?,
        cnam_amount: row.get(6)?,
        status: row.get(7)?,
        notes: row.get(8)?,
        paid_at: row.get(9)?,
        created_at: row.get(10)?,
        appointment_id: row.get(11)?,
        patient_name: row.get(12)?,
        cnam_paid_at: row.get(13)?,
    })
}

#[tauri::command]
pub fn create_payment(state: State<DbState>, session_store: State<SessionStore>, token: String, data: CreatePayment) -> Result<Payment, String> {
    validate_session_token(&session_store, &token)?;
    let db = state.db.lock().map_err(|e| e.to_string())?;
    let method = data.method.as_deref().unwrap_or("cash");
    let status = data.status.as_deref().unwrap_or("paid");
    let is_cnam = data.is_cnam.unwrap_or(false);
    let cnam_amount = data.cnam_amount.unwrap_or(0.0);

    db.execute(
        "INSERT INTO payment (patient_id, consultation_id, amount, method, status, is_cnam, cnam_amount, notes, appointment_id)
         VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9)",
        rusqlite::params![data.patient_id, data.consultation_id, data.amount, method, status, is_cnam, cnam_amount, data.notes, data.appointment_id],
    )
    .map_err(|e| e.to_string())?;

    let id = db.last_insert_rowid();
    db.query_row(
        &format!("{} WHERE py.id = ?1", SELECT_PAYMENT),
        rusqlite::params![id],
        row_to_payment,
    )
    .map_err(|e| e.to_string())
}

#[tauri::command]
pub fn list_payments(
    state: State<DbState>,
    page: i64,
    per_page: i64,
    filter_date: Option<String>,
    filter_status: Option<String>,
) -> Result<PaginatedResponse<Payment>, String> {
    let db = state.db.lock().map_err(|e| e.to_string())?;
    let offset = (page - 1) * per_page;

    let mut conditions: Vec<String> = vec![];
    let mut where_vals: Vec<rusqlite::types::Value> = vec![];

    if let Some(ref date) = filter_date {
        conditions.push("DATE(py.paid_at) = ?".to_string());
        where_vals.push(rusqlite::types::Value::Text(date.clone()));
    }
    if let Some(ref status) = filter_status {
        conditions.push("py.status = ?".to_string());
        where_vals.push(rusqlite::types::Value::Text(status.clone()));
    }

    let where_sql = if conditions.is_empty() {
        String::new()
    } else {
        format!(" WHERE {}", conditions.join(" AND "))
    };

    let total: i64 = db
        .query_row(
            &format!("SELECT COUNT(*) FROM payment py{}", where_sql),
            rusqlite::params_from_iter(where_vals.iter()),
            |row| row.get(0),
        )
        .map_err(|e| e.to_string())?;

    let mut list_vals = where_vals.clone();
    list_vals.push(rusqlite::types::Value::Integer(per_page));
    list_vals.push(rusqlite::types::Value::Integer(offset));

    let mut stmt = db
        .prepare(&format!(
            "{}{} ORDER BY py.created_at DESC LIMIT ? OFFSET ?",
            SELECT_PAYMENT, where_sql
        ))
        .map_err(|e| e.to_string())?;

    let payments = stmt
        .query_map(rusqlite::params_from_iter(list_vals.iter()), row_to_payment)
        .map_err(|e| e.to_string())?
        .collect::<Result<Vec<_>, _>>()
        .map_err(|e| e.to_string())?;

    Ok(PaginatedResponse { data: payments, total, page, per_page })
}

#[cfg(feature = "pro")]
#[tauri::command]
pub fn list_doctor_payments(
    state: State<DbState>,
    doctor_id: i64,
    page: i64,
    per_page: i64,
    filter_date: Option<String>,
    filter_month: Option<String>,
    filter_status: Option<String>,
) -> Result<PaginatedResponse<Payment>, String> {
    let db = state.db.lock().map_err(|e| e.to_string())?;
    let offset = (page - 1) * per_page;

    // Base doctor filter: patients of this doctor (include soft-deleted appointments so
    // payments from cancelled/deleted appointments are still attributed to the right doctor)
    let mut conditions: Vec<String> = vec![
        "py.patient_id IN (
            SELECT DISTINCT patient_id FROM appointment WHERE doctor_id = ?1
            UNION
            SELECT DISTINCT patient_id FROM consultation WHERE doctor_id = ?1
        )".to_string(),
    ];
    // ?1 is doctor_id (used in subquery above)
    // additional params start at ?2
    let mut extra_vals: Vec<rusqlite::types::Value> = vec![];

    if let Some(ref date) = filter_date {
        extra_vals.push(rusqlite::types::Value::Text(date.clone()));
        conditions.push(format!("DATE(py.paid_at) = ?{}", 1 + extra_vals.len()));
    }
    if let Some(ref month) = filter_month {
        extra_vals.push(rusqlite::types::Value::Text(month.clone()));
        conditions.push(format!("strftime('%Y-%m', py.paid_at) = ?{}", 1 + extra_vals.len()));
    }
    if let Some(ref status) = filter_status {
        extra_vals.push(rusqlite::types::Value::Text(status.clone()));
        conditions.push(format!("py.status = ?{}", 1 + extra_vals.len()));
    }

    let where_sql = format!("WHERE {}", conditions.join(" AND "));

    // Build count query: bind doctor_id then extra_vals
    let count_sql = format!("SELECT COUNT(*) FROM payment py {}", where_sql);
    let mut count_vals: Vec<rusqlite::types::Value> = vec![rusqlite::types::Value::Integer(doctor_id)];
    count_vals.extend(extra_vals.iter().cloned());

    let total: i64 = db
        .query_row(&count_sql, rusqlite::params_from_iter(count_vals.iter()), |row| row.get(0))
        .map_err(|e| e.to_string())?;

    // Build list query: bind doctor_id, extra_vals, per_page, offset
    let next_idx = 1 + extra_vals.len() + 1; // after doctor_id + extra
    let list_sql = format!(
        "{} {} ORDER BY py.created_at DESC LIMIT ?{} OFFSET ?{}",
        SELECT_PAYMENT, where_sql, next_idx, next_idx + 1
    );
    let mut list_vals: Vec<rusqlite::types::Value> = vec![rusqlite::types::Value::Integer(doctor_id)];
    list_vals.extend(extra_vals);
    list_vals.push(rusqlite::types::Value::Integer(per_page));
    list_vals.push(rusqlite::types::Value::Integer(offset));

    let mut stmt = db.prepare(&list_sql).map_err(|e| e.to_string())?;
    let payments = stmt
        .query_map(rusqlite::params_from_iter(list_vals.iter()), row_to_payment)
        .map_err(|e| e.to_string())?
        .collect::<Result<Vec<_>, _>>()
        .map_err(|e| e.to_string())?;

    Ok(PaginatedResponse { data: payments, total, page, per_page })
}

#[derive(serde::Serialize)]
pub struct SecretaryStats {
    pub collected_today: f64,
    pub collected_month: f64,
    pub cnam_pending_today: f64,
    pub cnam_pending_month: f64,
    pub consultations_month: i64,
}

#[tauri::command]
pub fn get_secretary_stats(
    state: State<DbState>,
    date: String,
    month: String,
) -> Result<SecretaryStats, String> {
    let db = state.db.lock().map_err(|e| e.to_string())?;

    // Encaissé = montant complet si CNAM reçu (cnam_paid_at IS NOT NULL), sinon part patient seulement
    let collected_today: f64 = db
        .query_row(
            "SELECT COALESCE(SUM(CASE WHEN is_cnam = 1 AND cnam_paid_at IS NULL THEN amount - cnam_amount ELSE amount END), 0.0) FROM payment WHERE status = 'paid' AND DATE(paid_at) = ?1",
            rusqlite::params![date],
            |r| r.get(0),
        )
        .map_err(|e| e.to_string())?;

    let collected_month: f64 = db
        .query_row(
            "SELECT COALESCE(SUM(CASE WHEN is_cnam = 1 AND cnam_paid_at IS NULL THEN amount - cnam_amount ELSE amount END), 0.0) FROM payment WHERE status = 'paid' AND strftime('%Y-%m', paid_at) = ?1",
            rusqlite::params![month],
            |r| r.get(0),
        )
        .map_err(|e| e.to_string())?;

    // Part CNAM non encore reçue du remboursement CNAM
    let cnam_pending_today: f64 = db
        .query_row(
            "SELECT COALESCE(SUM(cnam_amount), 0.0) FROM payment WHERE is_cnam = 1 AND cnam_paid_at IS NULL AND status = 'paid' AND DATE(paid_at) = ?1",
            rusqlite::params![date],
            |r| r.get(0),
        )
        .map_err(|e| e.to_string())?;

    let cnam_pending_month: f64 = db
        .query_row(
            "SELECT COALESCE(SUM(cnam_amount), 0.0) FROM payment WHERE is_cnam = 1 AND cnam_paid_at IS NULL AND status = 'paid' AND strftime('%Y-%m', paid_at) = ?1",
            rusqlite::params![month],
            |r| r.get(0),
        )
        .map_err(|e| e.to_string())?;

    let consultations_month: i64 = db
        .query_row(
            "SELECT COUNT(*) FROM consultation WHERE strftime('%Y-%m', created_at) = ?1",
            rusqlite::params![month],
            |r| r.get(0),
        )
        .map_err(|e| e.to_string())?;

    Ok(SecretaryStats { collected_today, collected_month, cnam_pending_today, cnam_pending_month, consultations_month })
}

#[tauri::command]
pub fn mark_cnam_paid(state: State<DbState>, session_store: State<SessionStore>, token: String, id: i64) -> Result<Payment, String> {
    validate_session_token(&session_store, &token)?;
    let db = state.db.lock().map_err(|e| e.to_string())?;
    let rows = db
        .execute(
            "UPDATE payment SET cnam_paid_at = datetime('now') WHERE id = ?1 AND is_cnam = 1 AND cnam_paid_at IS NULL",
            rusqlite::params![id],
        )
        .map_err(|e| e.to_string())?;
    if rows == 0 {
        return Err("Paiement CNAM introuvable ou déjà marqué remboursé".to_string());
    }
    db.query_row(
        &format!("{} WHERE py.id = ?1", SELECT_PAYMENT),
        rusqlite::params![id],
        row_to_payment,
    )
    .map_err(|e| e.to_string())
}

#[tauri::command]
pub fn update_payment(state: State<DbState>, session_store: State<SessionStore>, token: String, id: i64, data: UpdatePayment) -> Result<Payment, String> {
    validate_session_token(&session_store, &token)?;
    let db = state.db.lock().map_err(|e| e.to_string())?;

    // Check current status — only 'pending' payments can be edited freely
    let current_status: String = db
        .query_row("SELECT status FROM payment WHERE id = ?1", rusqlite::params![id], |row| row.get(0))
        .map_err(|_| "Paiement introuvable".to_string())?;

    if current_status == "paid" || current_status == "refunded" || current_status == "cancelled" {
        return Err(format!(
            "Ce paiement est verrouillé (statut : {}). Seuls les paiements en attente peuvent être modifiés.",
            match current_status.as_str() {
                "paid" => "payé",
                "refunded" => "remboursé",
                "cancelled" => "annulé",
                _ => &current_status,
            }
        ));
    }

    let rows = db
        .execute(
            "UPDATE payment SET amount = ?1, method = ?2, status = ?3, is_cnam = ?4, cnam_amount = ?5, notes = ?6 WHERE id = ?7",
            rusqlite::params![data.amount, data.method, data.status, data.is_cnam, data.cnam_amount, data.notes, id],
        )
        .map_err(|e| e.to_string())?;

    if rows == 0 {
        return Err("Paiement introuvable".to_string());
    }

    db.query_row(
        &format!("{} WHERE py.id = ?1", SELECT_PAYMENT),
        rusqlite::params![id],
        row_to_payment,
    )
    .map_err(|e| e.to_string())
}

#[tauri::command]
pub fn refund_payment(state: State<DbState>, session_store: State<SessionStore>, token: String, id: i64) -> Result<Payment, String> {
    validate_session_token(&session_store, &token)?;
    let db = state.db.lock().map_err(|e| e.to_string())?;

    // 1. Verify payment exists and is 'paid'
    let (current_status, appointment_id): (String, Option<i64>) = db
        .query_row(
            "SELECT status, appointment_id FROM payment WHERE id = ?1",
            rusqlite::params![id],
            |row| Ok((row.get(0)?, row.get(1)?)),
        )
        .map_err(|_| "Paiement introuvable".to_string())?;

    if current_status != "paid" {
        return Err("Seul un paiement avec le statut « payé » peut être remboursé.".to_string());
    }

    // 2. If linked to an appointment, verify the appointment is NOT completed/in_progress
    if let Some(apt_id) = appointment_id {
        let apt_status: String = db
            .query_row(
                "SELECT status FROM appointment WHERE id = ?1",
                rusqlite::params![apt_id],
                |row| row.get(0),
            )
            .unwrap_or_else(|_| "unknown".to_string());

        if apt_status == "completed" || apt_status == "in_progress" {
            return Err("Impossible de rembourser : la consultation est déjà en cours ou terminée.".to_string());
        }
    }

    // 3. Set status to 'refunded'
    db.execute(
        "UPDATE payment SET status = 'refunded' WHERE id = ?1",
        rusqlite::params![id],
    )
    .map_err(|e| e.to_string())?;

    db.query_row(
        &format!("{} WHERE py.id = ?1", SELECT_PAYMENT),
        rusqlite::params![id],
        row_to_payment,
    )
    .map_err(|e| e.to_string())
}
