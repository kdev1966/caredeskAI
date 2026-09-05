/// CareDesk LAN HTTP Server (Actix-web)
///
/// Allows a client PC (doctor) to connect over LAN to the secretary PC's
/// database via a REST API protected by Bearer token (same session system).
use actix_cors::Cors;
use actix_web::{web, App, HttpRequest, HttpResponse, HttpServer};
use chrono::Utc;
use rusqlite::Connection;
use serde::Deserialize;
use std::collections::HashMap;
use std::path::PathBuf;
use std::sync::{Arc, Mutex};
use uuid::Uuid;

use crate::models::auth::{Session, SESSION_TIMEOUT_SECS};

/// Convert a rusqlite error (or any Display error) into an HTTP 500 response.
macro_rules! try_db {
    ($expr:expr) => {
        match $expr {
            Ok(v) => v,
            Err(e) => return HttpResponse::InternalServerError().body(e.to_string()),
        }
    };
}

// ─── Shared app data ──────────────────────────────────────────────────────────

#[derive(Clone)]
pub struct LanAppData {
    pub db_path: PathBuf,
    pub sessions: Arc<Mutex<HashMap<String, Session>>>,
}

// ─── Server lifecycle state (managed by Tauri) ────────────────────────────────

pub struct LanServerState {
    pub handle: Mutex<Option<actix_web::dev::ServerHandle>>,
    pub address: Mutex<Option<String>>,
}

impl LanServerState {
    pub fn new() -> Self {
        LanServerState {
            handle: Mutex::new(None),
            address: Mutex::new(None),
        }
    }
}

// ─── Auth helpers ─────────────────────────────────────────────────────────────

fn require_auth(
    req: &HttpRequest,
    data: &LanAppData,
) -> Result<(String, Session), HttpResponse> {
    let token = req
        .headers()
        .get("Authorization")
        .and_then(|v| v.to_str().ok())
        .and_then(|s| s.strip_prefix("Bearer "))
        .map(|s| s.to_string())
        .ok_or_else(|| HttpResponse::Unauthorized().body("Authorization requise"))?;

    let sessions = data
        .sessions
        .lock()
        .map_err(|_| HttpResponse::InternalServerError().body("Server error"))?;

    let session = sessions
        .get(&token)
        .ok_or_else(|| HttpResponse::Unauthorized().body("Session invalide ou expirée"))?;

    let now = Utc::now().timestamp();
    if now - session.last_activity > SESSION_TIMEOUT_SECS {
        return Err(HttpResponse::Unauthorized().body("Session expirée"));
    }

    Ok((token, session.clone()))
}

fn touch(token: &str, data: &LanAppData) {
    if let Ok(mut s) = data.sessions.lock() {
        if let Some(sess) = s.get_mut(token) {
            sess.last_activity = Utc::now().timestamp();
        }
    }
}

fn open_db(db_path: &PathBuf) -> Result<Connection, HttpResponse> {
    Connection::open(db_path)
        .map_err(|e| HttpResponse::InternalServerError().body(e.to_string()))
}

// ─── Health ───────────────────────────────────────────────────────────────────

async fn get_health() -> HttpResponse {
    HttpResponse::Ok().json(serde_json::json!({
        "status": "ok",
        "app": "CareDesk",
        "version": "1.0"
    }))
}

// ─── Auth endpoints ───────────────────────────────────────────────────────────

#[derive(Deserialize)]
struct LoginBody {
    username: String,
    password: String,
}

async fn post_login(data: web::Data<LanAppData>, body: web::Json<LoginBody>) -> HttpResponse {
    let conn = match open_db(&data.db_path) {
        Ok(c) => c,
        Err(r) => return r,
    };

    let result = conn.query_row(
        "SELECT id, username, password_hash, full_name, role, is_active \
         FROM user WHERE username = ?1",
        rusqlite::params![body.username],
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

    let (user_id, username, pwd_hash, full_name, role, is_active) = match result {
        Ok(r) => r,
        Err(_) => return HttpResponse::Unauthorized().body("Identifiants incorrects"),
    };

    if !is_active {
        return HttpResponse::Unauthorized().body("Compte désactivé");
    }

    match bcrypt::verify(&body.password, &pwd_hash) {
        Ok(true) => {}
        _ => return HttpResponse::Unauthorized().body("Identifiants incorrects"),
    }

    // must_change_password is not a DB column — computed dynamically (same logic as auth.rs)
    let must_change =
        bcrypt::verify("CareDesk2026!", &pwd_hash).unwrap_or(false) && role == "admin";

    let token = Uuid::new_v4().to_string();
    let session = Session {
        token: token.clone(),
        user_id,
        username: username.clone(),
        full_name: full_name.clone(),
        role: role.clone(),
        must_change_password: must_change,
        last_activity: Utc::now().timestamp(),
    };

    match data.sessions.lock() {
        Ok(mut s) => {
            // Supprimer les sessions précédentes du même utilisateur
            s.retain(|_, sess| sess.user_id != user_id);
            s.insert(token.clone(), session);
        }
        Err(_) => return HttpResponse::InternalServerError().body("Server lock error"),
    }

    HttpResponse::Ok().json(serde_json::json!({
        "token": token,
        "user": { "id": user_id, "username": username, "full_name": full_name, "role": role },
        "must_change_password": must_change
    }))
}

async fn post_logout(req: HttpRequest, data: web::Data<LanAppData>) -> HttpResponse {
    if let Some(auth) = req.headers().get("Authorization") {
        if let Ok(s) = auth.to_str() {
            if let Some(token) = s.strip_prefix("Bearer ") {
                let _ = data.sessions.lock().map(|mut m| m.remove(token));
            }
        }
    }
    HttpResponse::Ok().json(serde_json::json!({"ok": true}))
}

async fn get_verify(req: HttpRequest, data: web::Data<LanAppData>) -> HttpResponse {
    match require_auth(&req, &data) {
        Ok((token, s)) => {
            touch(&token, &data);
            HttpResponse::Ok().json(serde_json::json!({
                "id": s.user_id,
                "username": s.username,
                "full_name": s.full_name,
                "role": s.role
            }))
        }
        Err(r) => r,
    }
}

// ─── Cabinet settings ─────────────────────────────────────────────────────────

async fn get_cabinet_settings(req: HttpRequest, data: web::Data<LanAppData>) -> HttpResponse {
    let (token, _) = match require_auth(&req, &data) {
        Ok(r) => r,
        Err(e) => return e,
    };
    touch(&token, &data);

    let conn = match open_db(&data.db_path) {
        Ok(c) => c,
        Err(r) => return r,
    };

    match conn.query_row(
        "SELECT id, cabinet_name, address, phone, doctor_name, doctor_specialty, \
         doctor_order_number, consultation_fee, \
         cnam_generaliste_fee, cnam_specialiste_fee, cnam_ticket_generaliste, cnam_ticket_specialiste, \
         created_at, updated_at \
         FROM cabinet_settings LIMIT 1",
        [],
        |row| {
            Ok(serde_json::json!({
                "id": row.get::<_, i64>(0)?,
                "cabinet_name": row.get::<_, Option<String>>(1)?,
                "address": row.get::<_, Option<String>>(2)?,
                "phone": row.get::<_, Option<String>>(3)?,
                "doctor_name": row.get::<_, Option<String>>(4)?,
                "doctor_specialty": row.get::<_, Option<String>>(5)?,
                "doctor_order_number": row.get::<_, Option<String>>(6)?,
                "consultation_fee": row.get::<_, f64>(7)?,
                "cnam_generaliste_fee": row.get::<_, f64>(8)?,
                "cnam_specialiste_fee": row.get::<_, f64>(9)?,
                "cnam_ticket_generaliste": row.get::<_, f64>(10)?,
                "cnam_ticket_specialiste": row.get::<_, f64>(11)?,
                "created_at": row.get::<_, String>(12)?,
                "updated_at": row.get::<_, String>(13)?,
            }))
        },
    ) {
        Ok(v) => HttpResponse::Ok().json(v),
        Err(e) => HttpResponse::InternalServerError().body(e.to_string()),
    }
}

// ─── Patients ─────────────────────────────────────────────────────────────────

async fn get_patients(
    req: HttpRequest,
    data: web::Data<LanAppData>,
    query: web::Query<HashMap<String, String>>,
) -> HttpResponse {
    let (token, _) = match require_auth(&req, &data) {
        Ok(r) => r,
        Err(e) => return e,
    };
    touch(&token, &data);

    let page: i64 = query.get("page").and_then(|v| v.parse().ok()).unwrap_or(1);
    let per_page: i64 = query
        .get("per_page")
        .and_then(|v| v.parse().ok())
        .unwrap_or(20);
    let offset = (page - 1) * per_page;

    let conn = match open_db(&data.db_path) {
        Ok(c) => c,
        Err(r) => return r,
    };

    // If search query provided, use FTS5
    if let Some(q) = query.get("q").filter(|q| !q.is_empty()) {
        let search_term = format!("{}*", q.replace(' ', "* "));

        let total: i64 = conn
            .query_row(
                "SELECT COUNT(*) FROM patient_fts WHERE patient_fts MATCH ?1",
                rusqlite::params![search_term],
                |row| row.get(0),
            )
            .unwrap_or(0);

        let mut stmt = match conn.prepare(
            "SELECT p.id, p.ref_number, p.first_name, p.last_name, p.birth_date, \
             p.gender, p.phone, p.insurance_type, p.cin, p.created_at \
             FROM patient p JOIN patient_fts fts ON p.id = fts.rowid \
             WHERE fts.patient_fts MATCH ?1 AND p.deleted_at IS NULL \
             ORDER BY rank LIMIT ?2 OFFSET ?3",
        ) {
            Ok(s) => s,
            Err(e) => return HttpResponse::InternalServerError().body(e.to_string()),
        };

        let items: Vec<serde_json::Value> = try_db!(stmt
            .query_map(rusqlite::params![search_term, per_page, offset], |row| {
                Ok(serde_json::json!({
                    "id": row.get::<_, i64>(0)?,
                    "ref_number": row.get::<_, String>(1)?,
                    "first_name": row.get::<_, String>(2)?,
                    "last_name": row.get::<_, String>(3)?,
                    "birth_date": row.get::<_, Option<String>>(4)?,
                    "gender": row.get::<_, Option<String>>(5)?,
                    "phone": row.get::<_, Option<String>>(6)?,
                    "insurance_type": row.get::<_, String>(7)?,
                    "cin": row.get::<_, Option<String>>(8)?,
                    "created_at": row.get::<_, String>(9)?,
                }))
            }))
            .filter_map(|r| r.ok())
            .collect();

        return HttpResponse::Ok().json(serde_json::json!({
            "data": items, "total": total, "page": page, "per_page": per_page
        }));
    }

    // Regular list
    let total: i64 = conn
        .query_row(
            "SELECT COUNT(*) FROM patient WHERE deleted_at IS NULL",
            [],
            |row| row.get(0),
        )
        .unwrap_or(0);

    let mut stmt = match conn.prepare(
        "SELECT id, ref_number, cin, first_name, last_name, first_name_ar, last_name_ar, \
         birth_date, gender, phone, email, address, blood_type, insurance_type, cnam_number, \
         created_at, updated_at, deleted_at \
         FROM patient WHERE deleted_at IS NULL \
         ORDER BY last_name, first_name LIMIT ?1 OFFSET ?2",
    ) {
        Ok(s) => s,
        Err(e) => return HttpResponse::InternalServerError().body(e.to_string()),
    };

    let items: Vec<serde_json::Value> = try_db!(stmt
        .query_map(rusqlite::params![per_page, offset], |row| {
            Ok(serde_json::json!({
                "id": row.get::<_, i64>(0)?,
                "ref_number": row.get::<_, String>(1)?,
                "cin": row.get::<_, Option<String>>(2)?,
                "first_name": row.get::<_, String>(3)?,
                "last_name": row.get::<_, String>(4)?,
                "first_name_ar": row.get::<_, Option<String>>(5)?,
                "last_name_ar": row.get::<_, Option<String>>(6)?,
                "birth_date": row.get::<_, Option<String>>(7)?,
                "gender": row.get::<_, Option<String>>(8)?,
                "phone": row.get::<_, Option<String>>(9)?,
                "email": row.get::<_, Option<String>>(10)?,
                "address": row.get::<_, Option<String>>(11)?,
                "blood_type": row.get::<_, Option<String>>(12)?,
                "insurance_type": row.get::<_, String>(13)?,
                "cnam_number": row.get::<_, Option<String>>(14)?,
                "created_at": row.get::<_, String>(15)?,
                "updated_at": row.get::<_, String>(16)?,
                "deleted_at": row.get::<_, Option<String>>(17)?,
            }))
        }))
        .filter_map(|r| r.ok())
        .collect();

    HttpResponse::Ok().json(serde_json::json!({
        "data": items, "total": total, "page": page, "per_page": per_page
    }))
}

async fn get_patient_by_id(
    req: HttpRequest,
    data: web::Data<LanAppData>,
    path: web::Path<i64>,
) -> HttpResponse {
    let (token, _) = match require_auth(&req, &data) {
        Ok(r) => r,
        Err(e) => return e,
    };
    touch(&token, &data);

    let patient_id = path.into_inner();
    let conn = match open_db(&data.db_path) {
        Ok(c) => c,
        Err(r) => return r,
    };

    let patient = conn.query_row(
        "SELECT id, ref_number, cin, first_name, last_name, first_name_ar, last_name_ar, \
         birth_date, gender, phone, email, address, blood_type, insurance_type, cnam_number, \
         created_at, updated_at, deleted_at \
         FROM patient WHERE id = ?1 AND deleted_at IS NULL",
        rusqlite::params![patient_id],
        |row| {
            Ok(serde_json::json!({
                "id": row.get::<_, i64>(0)?,
                "ref_number": row.get::<_, String>(1)?,
                "cin": row.get::<_, Option<String>>(2)?,
                "first_name": row.get::<_, String>(3)?,
                "last_name": row.get::<_, String>(4)?,
                "first_name_ar": row.get::<_, Option<String>>(5)?,
                "last_name_ar": row.get::<_, Option<String>>(6)?,
                "birth_date": row.get::<_, Option<String>>(7)?,
                "gender": row.get::<_, Option<String>>(8)?,
                "phone": row.get::<_, Option<String>>(9)?,
                "email": row.get::<_, Option<String>>(10)?,
                "address": row.get::<_, Option<String>>(11)?,
                "blood_type": row.get::<_, Option<String>>(12)?,
                "insurance_type": row.get::<_, String>(13)?,
                "cnam_number": row.get::<_, Option<String>>(14)?,
                "created_at": row.get::<_, String>(15)?,
                "updated_at": row.get::<_, String>(16)?,
                "deleted_at": row.get::<_, Option<String>>(17)?,
            }))
        },
    );

    match patient {
        Ok(p) => {
            let mut allergy_stmt = try_db!(conn
                .prepare(
                    "SELECT id, allergy, severity, created_at \
                     FROM patient_allergy WHERE patient_id = ?1",
                ));
            let allergies: Vec<serde_json::Value> = try_db!(allergy_stmt
                .query_map(rusqlite::params![patient_id], |row| {
                    Ok(serde_json::json!({
                        "id": row.get::<_, i64>(0)?,
                        "patient_id": patient_id,
                        "allergy": row.get::<_, String>(1)?,
                        "severity": row.get::<_, Option<String>>(2)?,
                        "created_at": row.get::<_, String>(3)?,
                    }))
                }))
                .filter_map(|r| r.ok())
                .collect();

            let mut hist_stmt = try_db!(conn
                .prepare(
                    "SELECT id, condition, diagnosed_date, notes, created_at \
                     FROM patient_history WHERE patient_id = ?1",
                ));
            let history: Vec<serde_json::Value> = try_db!(hist_stmt
                .query_map(rusqlite::params![patient_id], |row| {
                    Ok(serde_json::json!({
                        "id": row.get::<_, i64>(0)?,
                        "patient_id": patient_id,
                        "condition": row.get::<_, String>(1)?,
                        "diagnosed_date": row.get::<_, Option<String>>(2)?,
                        "notes": row.get::<_, Option<String>>(3)?,
                        "created_at": row.get::<_, String>(4)?,
                    }))
                }))
                .filter_map(|r| r.ok())
                .collect();

            HttpResponse::Ok().json(serde_json::json!({
                "patient": p,
                "allergies": allergies,
                "history": history,
            }))
        }
        Err(_) => HttpResponse::NotFound().body("Patient introuvable"),
    }
}

// ─── Appointments ─────────────────────────────────────────────────────────────

async fn get_appointments(
    req: HttpRequest,
    data: web::Data<LanAppData>,
    query: web::Query<HashMap<String, String>>,
) -> HttpResponse {
    let (token, _) = match require_auth(&req, &data) {
        Ok(r) => r,
        Err(e) => return e,
    };
    touch(&token, &data);

    let page: i64 = query.get("page").and_then(|v| v.parse().ok()).unwrap_or(1);
    let per_page: i64 = query
        .get("per_page")
        .and_then(|v| v.parse().ok())
        .unwrap_or(50);
    let offset = (page - 1) * per_page;

    let conn = match open_db(&data.db_path) {
        Ok(c) => c,
        Err(r) => return r,
    };

    let mut conditions = vec!["a.deleted_at IS NULL".to_string()];
    let mut params: Vec<rusqlite::types::Value> = vec![];

    macro_rules! push_filter {
        ($key:expr, $sql:expr) => {
            if let Some(v) = query.get($key) {
                params.push(v.clone().into());
                conditions.push(format!($sql, params.len()));
            }
        };
        ($key:expr, $sql:expr, i64) => {
            if let Some(id) = query.get($key).and_then(|v| v.parse::<i64>().ok()) {
                params.push(id.into());
                conditions.push(format!($sql, params.len()));
            }
        };
    }

    push_filter!("date", "a.date = ?{}");
    push_filter!("date_from", "a.date >= ?{}");
    push_filter!("date_to", "a.date <= ?{}");
    push_filter!("status", "a.status = ?{}");
    push_filter!("doctor_id", "a.doctor_id = ?{}", i64);
    push_filter!("patient_id", "a.patient_id = ?{}", i64);

    let where_clause = conditions.join(" AND ");

    let total: i64 = {
        let count_sql = format!("SELECT COUNT(*) FROM appointment a WHERE {}", where_clause);
        conn.query_row(
            &count_sql,
            rusqlite::params_from_iter(params.iter()),
            |row| row.get(0),
        )
        .unwrap_or(0)
    };

    let select_sql = format!(
        "SELECT a.id, a.patient_id, a.doctor_id, a.date, a.start_time, a.end_time, \
         a.type, a.status, a.fee, a.notes, a.created_at, a.updated_at, a.deleted_at, \
         p.last_name || ' ' || p.first_name AS patient_name, p.insurance_type \
         FROM appointment a LEFT JOIN patient p ON p.id = a.patient_id \
         WHERE {} ORDER BY a.date, a.start_time LIMIT ?{} OFFSET ?{}",
        where_clause,
        params.len() + 1,
        params.len() + 2
    );

    params.push(per_page.into());
    params.push(offset.into());

    let mut stmt = match conn.prepare(&select_sql) {
        Ok(s) => s,
        Err(e) => return HttpResponse::InternalServerError().body(e.to_string()),
    };

    let items: Vec<serde_json::Value> = try_db!(stmt
        .query_map(rusqlite::params_from_iter(params.iter()), |row| {
            Ok(serde_json::json!({
                "id": row.get::<_, i64>(0)?,
                "patient_id": row.get::<_, i64>(1)?,
                "doctor_id": row.get::<_, i64>(2)?,
                "date": row.get::<_, String>(3)?,
                "start_time": row.get::<_, String>(4)?,
                "end_time": row.get::<_, String>(5)?,
                "type": row.get::<_, String>(6)?,
                "status": row.get::<_, String>(7)?,
                "fee": row.get::<_, f64>(8)?,
                "notes": row.get::<_, Option<String>>(9)?,
                "created_at": row.get::<_, String>(10)?,
                "updated_at": row.get::<_, String>(11)?,
                "deleted_at": row.get::<_, Option<String>>(12)?,
                "patient_name": row.get::<_, Option<String>>(13)?,
                "insurance_type": row.get::<_, Option<String>>(14)?,
            }))
        }))
        .filter_map(|r| r.ok())
        .collect();

    HttpResponse::Ok().json(serde_json::json!({
        "data": items, "total": total, "page": page, "per_page": per_page
    }))
}

// ─── Consultations ────────────────────────────────────────────────────────────

#[derive(Deserialize)]
struct CreateConsultationBody {
    patient_id: i64,
    doctor_id: i64,
    appointment_id: Option<i64>,
    diagnosis: Option<String>,
    prescription: Option<String>,
    notes: Option<String>,
}

async fn post_consultation(
    req: HttpRequest,
    data: web::Data<LanAppData>,
    body: web::Json<CreateConsultationBody>,
) -> HttpResponse {
    let (token, _) = match require_auth(&req, &data) {
        Ok(r) => r,
        Err(e) => return e,
    };
    touch(&token, &data);

    let conn = match open_db(&data.db_path) {
        Ok(c) => c,
        Err(r) => return r,
    };

    if let Err(e) = conn.execute(
        "INSERT INTO consultation (patient_id, doctor_id, appointment_id, diagnosis, code_diagnostic, prescription, notes) \
         VALUES (?1, ?2, ?3, ?4, ?5, ?6)",
        rusqlite::params![
            body.patient_id, body.doctor_id, body.appointment_id,
            body.diagnosis, body.prescription, body.notes
        ],
    ) {
        return HttpResponse::InternalServerError().body(e.to_string());
    }

    if let Some(apt_id) = body.appointment_id {
        let _ = conn.execute(
            "UPDATE appointment SET status = 'completed', updated_at = datetime('now') \
             WHERE id = ?1 AND patient_id = ?2 AND doctor_id = ?3 \
             AND status NOT IN ('cancelled', 'no_show')",
            rusqlite::params![apt_id, body.patient_id, body.doctor_id],
        );
    }

    let id = conn.last_insert_rowid();
    match conn.query_row(
        "SELECT id, patient_id, doctor_id, appointment_id, diagnosis, prescription, notes, \
         created_at, updated_at FROM consultation WHERE id = ?1",
        rusqlite::params![id],
        |row| {
            Ok(serde_json::json!({
                "id": row.get::<_, i64>(0)?,
                "patient_id": row.get::<_, i64>(1)?,
                "doctor_id": row.get::<_, i64>(2)?,
                "appointment_id": row.get::<_, Option<i64>>(3)?,
                "diagnosis": row.get::<_, Option<String>>(4)?,
                "prescription": row.get::<_, Option<String>>(5)?,
                "notes": row.get::<_, Option<String>>(6)?,
                "created_at": row.get::<_, String>(7)?,
                "updated_at": row.get::<_, String>(8)?,
                "patient_name": serde_json::Value::Null,
            }))
        },
    ) {
        Ok(c) => HttpResponse::Ok().json(c),
        Err(e) => HttpResponse::InternalServerError().body(e.to_string()),
    }
}

async fn get_consultations_doctor(
    req: HttpRequest,
    data: web::Data<LanAppData>,
    query: web::Query<HashMap<String, String>>,
) -> HttpResponse {
    let (token, _) = match require_auth(&req, &data) {
        Ok(r) => r,
        Err(e) => return e,
    };
    touch(&token, &data);

    let doctor_id: i64 = match query.get("doctor_id").and_then(|v| v.parse().ok()) {
        Some(id) => id,
        None => return HttpResponse::BadRequest().body("doctor_id requis"),
    };
    let page: i64 = query.get("page").and_then(|v| v.parse().ok()).unwrap_or(1);
    let per_page: i64 = query
        .get("per_page")
        .and_then(|v| v.parse().ok())
        .unwrap_or(20);
    let offset = (page - 1) * per_page;

    let conn = match open_db(&data.db_path) {
        Ok(c) => c,
        Err(r) => return r,
    };

    let total: i64 = conn
        .query_row(
            "SELECT COUNT(*) FROM consultation WHERE doctor_id = ?1",
            rusqlite::params![doctor_id],
            |row| row.get(0),
        )
        .unwrap_or(0);

    let mut stmt = try_db!(conn.prepare(
        "SELECT c.id, c.patient_id, c.doctor_id, c.appointment_id, c.diagnosis, c.code_diagnostic, \
         c.prescription, c.notes, c.created_at, c.updated_at, \
         p.last_name || ' ' || p.first_name AS patient_name \
         FROM consultation c LEFT JOIN patient p ON p.id = c.patient_id \
         WHERE c.doctor_id = ?1 ORDER BY c.created_at DESC LIMIT ?2 OFFSET ?3",
    ));

    let items: Vec<serde_json::Value> = try_db!(stmt
        .query_map(rusqlite::params![doctor_id, per_page, offset], |row| {
            Ok(serde_json::json!({
                "id": row.get::<_, i64>(0)?,
                "patient_id": row.get::<_, i64>(1)?,
                "doctor_id": row.get::<_, i64>(2)?,
                "appointment_id": row.get::<_, Option<i64>>(3)?,
                "diagnosis": row.get::<_, Option<String>>(4)?,
                "code_diagnostic": row.get::<_, Option<String>>(5)?,
                "prescription": row.get::<_, Option<String>>(6)?,
                "notes": row.get::<_, Option<String>>(7)?,
                "created_at": row.get::<_, String>(8)?,
                "updated_at": row.get::<_, String>(9)?,
                "patient_name": row.get::<_, Option<String>>(10)?,
            }))
        }))
        .filter_map(|r| r.ok())
        .collect();

    HttpResponse::Ok().json(serde_json::json!({
        "data": items, "total": total, "page": page, "per_page": per_page
    }))
}

/// Recherche full-text (FTS5) dans les diagnostics et notes d'un médecin.
async fn get_consultations_search(
    req: HttpRequest,
    data: web::Data<LanAppData>,
    query: web::Query<HashMap<String, String>>,
) -> HttpResponse {
    let (token, _) = match require_auth(&req, &data) {
        Ok(r) => r,
        Err(e) => return e,
    };
    touch(&token, &data);

    let doctor_id: i64 = match query.get("doctor_id").and_then(|v| v.parse().ok()) {
        Some(id) => id,
        None => return HttpResponse::BadRequest().body("doctor_id requis"),
    };
    let page: i64 = query.get("page").and_then(|v| v.parse().ok()).unwrap_or(1);
    let per_page: i64 = query
        .get("per_page")
        .and_then(|v| v.parse().ok())
        .unwrap_or(20);
    let offset = (page - 1) * per_page;

    // Mêmes garde-fous que la commande locale : on retire les caractères
    // spéciaux FTS5 et on renvoie une page vide si la requête est vide.
    let raw = query.get("q").map(|s| s.as_str()).unwrap_or("");
    let safe: String = raw
        .chars()
        .filter(|c| !matches!(c, '/' | '"' | '*' | '(' | ')' | ':' | '^'))
        .collect();
    let safe = safe.trim();
    if safe.is_empty() {
        return HttpResponse::Ok().json(serde_json::json!({
            "data": [], "total": 0, "page": page, "per_page": per_page
        }));
    }
    let fts_query = format!("{}*", safe);

    let conn = match open_db(&data.db_path) {
        Ok(c) => c,
        Err(r) => return r,
    };

    let total: i64 = conn
        .query_row(
            "SELECT COUNT(*) FROM consultation_fts \
             JOIN consultation c ON c.id = consultation_fts.rowid \
             WHERE consultation_fts MATCH ?1 AND c.doctor_id = ?2",
            rusqlite::params![fts_query, doctor_id],
            |row| row.get(0),
        )
        .unwrap_or(0);

    let mut stmt = try_db!(conn.prepare(
        "SELECT c.id, c.patient_id, c.doctor_id, c.appointment_id, c.diagnosis, c.code_diagnostic, \
         c.prescription, c.notes, c.created_at, c.updated_at, \
         p.last_name || ' ' || p.first_name AS patient_name \
         FROM consultation c \
         JOIN consultation_fts ON consultation_fts.rowid = c.id \
         LEFT JOIN patient p ON p.id = c.patient_id \
         WHERE consultation_fts MATCH ?1 AND c.doctor_id = ?2 \
         ORDER BY rank LIMIT ?3 OFFSET ?4",
    ));

    let items: Vec<serde_json::Value> = try_db!(stmt
        .query_map(
            rusqlite::params![fts_query, doctor_id, per_page, offset],
            |row| {
                Ok(serde_json::json!({
                    "id": row.get::<_, i64>(0)?,
                    "patient_id": row.get::<_, i64>(1)?,
                    "doctor_id": row.get::<_, i64>(2)?,
                    "appointment_id": row.get::<_, Option<i64>>(3)?,
                    "diagnosis": row.get::<_, Option<String>>(4)?,
                    "prescription": row.get::<_, Option<String>>(5)?,
                    "notes": row.get::<_, Option<String>>(6)?,
                    "created_at": row.get::<_, String>(7)?,
                    "updated_at": row.get::<_, String>(8)?,
                    "patient_name": row.get::<_, Option<String>>(9)?,
                }))
            }
        ))
    .filter_map(|r| r.ok())
    .collect();

    HttpResponse::Ok().json(serde_json::json!({
        "data": items, "total": total, "page": page, "per_page": per_page
    }))
}

async fn get_consultations_patient(
    req: HttpRequest,
    data: web::Data<LanAppData>,
    path: web::Path<i64>,
    query: web::Query<HashMap<String, String>>,
) -> HttpResponse {
    let (token, _) = match require_auth(&req, &data) {
        Ok(r) => r,
        Err(e) => return e,
    };
    touch(&token, &data);

    let patient_id = path.into_inner();
    let page: i64 = query.get("page").and_then(|v| v.parse().ok()).unwrap_or(1);
    let per_page: i64 = query
        .get("per_page")
        .and_then(|v| v.parse().ok())
        .unwrap_or(10);
    let offset = (page - 1) * per_page;

    let conn = match open_db(&data.db_path) {
        Ok(c) => c,
        Err(r) => return r,
    };

    let total: i64 = conn
        .query_row(
            "SELECT COUNT(*) FROM consultation WHERE patient_id = ?1",
            rusqlite::params![patient_id],
            |row| row.get(0),
        )
        .unwrap_or(0);

    let mut stmt = try_db!(conn
        .prepare(
            "SELECT id, patient_id, doctor_id, appointment_id, diagnosis, prescription, \
             notes, created_at, updated_at \
             FROM consultation WHERE patient_id = ?1 ORDER BY created_at DESC LIMIT ?2 OFFSET ?3",
        ));

    let items: Vec<serde_json::Value> = try_db!(stmt
        .query_map(rusqlite::params![patient_id, per_page, offset], |row| {
            Ok(serde_json::json!({
                "id": row.get::<_, i64>(0)?,
                "patient_id": row.get::<_, i64>(1)?,
                "doctor_id": row.get::<_, i64>(2)?,
                "appointment_id": row.get::<_, Option<i64>>(3)?,
                "diagnosis": row.get::<_, Option<String>>(4)?,
                "prescription": row.get::<_, Option<String>>(5)?,
                "notes": row.get::<_, Option<String>>(6)?,
                "created_at": row.get::<_, String>(7)?,
                "updated_at": row.get::<_, String>(8)?,
                "patient_name": serde_json::Value::Null,
            }))
        }))
        .filter_map(|r| r.ok())
        .collect();

    HttpResponse::Ok().json(serde_json::json!({
        "data": items, "total": total, "page": page, "per_page": per_page
    }))
}

// ─── Documents ────────────────────────────────────────────────────────────────

async fn get_documents_doctor(
    req: HttpRequest,
    data: web::Data<LanAppData>,
    query: web::Query<HashMap<String, String>>,
) -> HttpResponse {
    let (token, _) = match require_auth(&req, &data) {
        Ok(r) => r,
        Err(e) => return e,
    };
    touch(&token, &data);

    let created_by: i64 = match query.get("created_by").and_then(|v| v.parse().ok()) {
        Some(id) => id,
        None => return HttpResponse::BadRequest().body("created_by requis"),
    };

    let conn = match open_db(&data.db_path) {
        Ok(c) => c,
        Err(r) => return r,
    };

    let mut stmt = try_db!(conn.prepare(
        "SELECT d.id, d.patient_id, d.consultation_id, d.created_by, d.type, d.file_name, d.file_path, \
         d.created_at, p.last_name || ' ' || p.first_name AS patient_name \
         FROM document d LEFT JOIN patient p ON p.id = d.patient_id \
         WHERE d.created_by = ?1 ORDER BY d.created_at DESC",
    ));

    let items: Vec<serde_json::Value> = try_db!(stmt
        .query_map(rusqlite::params![created_by], |row| {
            Ok(serde_json::json!({
                "id": row.get::<_, i64>(0)?,
                "patient_id": row.get::<_, i64>(1)?,
                "consultation_id": row.get::<_, Option<i64>>(2)?,
                "created_by": row.get::<_, i64>(3)?,
                "type": row.get::<_, String>(4)?,
                "file_name": row.get::<_, String>(5)?,
                "file_path": row.get::<_, String>(6)?,
                "created_at": row.get::<_, String>(7)?,
                "patient_name": row.get::<_, Option<String>>(8)?,
            }))
        }))
        .filter_map(|r| r.ok())
        .collect();

    HttpResponse::Ok().json(serde_json::json!({
        "data": items, "total": items.len(), "page": 1, "per_page": items.len()
    }))
}

async fn get_documents_patient(
    req: HttpRequest,
    data: web::Data<LanAppData>,
    path: web::Path<i64>,
) -> HttpResponse {
    let (token, _) = match require_auth(&req, &data) {
        Ok(r) => r,
        Err(e) => return e,
    };
    touch(&token, &data);

    let patient_id = path.into_inner();
    let conn = match open_db(&data.db_path) {
        Ok(c) => c,
        Err(r) => return r,
    };

    let mut stmt = try_db!(conn
        .prepare(
            "SELECT id, patient_id, consultation_id, created_by, type, file_name, file_path, created_at \
             FROM document WHERE patient_id = ?1 ORDER BY created_at DESC",
        ));

    let items: Vec<serde_json::Value> = try_db!(stmt
        .query_map(rusqlite::params![patient_id], |row| {
            Ok(serde_json::json!({
                "id": row.get::<_, i64>(0)?,
                "patient_id": row.get::<_, i64>(1)?,
                "consultation_id": row.get::<_, Option<i64>>(2)?,
                "created_by": row.get::<_, i64>(3)?,
                "type": row.get::<_, String>(4)?,
                "file_name": row.get::<_, String>(5)?,
                "file_path": row.get::<_, String>(6)?,
                "created_at": row.get::<_, String>(7)?,
                "patient_name": serde_json::Value::Null,
            }))
        }))
        .filter_map(|r| r.ok())
        .collect();

    HttpResponse::Ok().json(items)
}

// ─── Payments ─────────────────────────────────────────────────────────────────

async fn get_payments_doctor(
    req: HttpRequest,
    data: web::Data<LanAppData>,
    query: web::Query<HashMap<String, String>>,
) -> HttpResponse {
    let (token, _) = match require_auth(&req, &data) {
        Ok(r) => r,
        Err(e) => return e,
    };
    touch(&token, &data);

    let doctor_id: i64 = match query.get("doctor_id").and_then(|v| v.parse().ok()) {
        Some(id) => id,
        None => return HttpResponse::BadRequest().body("doctor_id requis"),
    };
    let page: i64 = query.get("page").and_then(|v| v.parse().ok()).unwrap_or(1);
    let per_page: i64 = query
        .get("per_page")
        .and_then(|v| v.parse().ok())
        .unwrap_or(20);
    let offset = (page - 1) * per_page;

    let conn = match open_db(&data.db_path) {
        Ok(c) => c,
        Err(r) => return r,
    };

    let mut conditions = vec![
        "py.patient_id IN (\
            SELECT DISTINCT patient_id FROM appointment WHERE doctor_id = ?1 \
            UNION \
            SELECT DISTINCT patient_id FROM consultation WHERE doctor_id = ?1\
        )"
        .to_string(),
    ];
    let mut extra: Vec<rusqlite::types::Value> = vec![];

    if let Some(date) = query.get("filter_date") {
        extra.push(date.clone().into());
        conditions.push(format!("DATE(py.paid_at) = ?{}", 1 + extra.len()));
    }
    if let Some(month) = query.get("filter_month") {
        extra.push(month.clone().into());
        conditions.push(format!("strftime('%Y-%m', py.paid_at) = ?{}", 1 + extra.len()));
    }
    if let Some(status) = query.get("filter_status") {
        extra.push(status.clone().into());
        conditions.push(format!("py.status = ?{}", 1 + extra.len()));
    }

    let where_sql = format!("WHERE {}", conditions.join(" AND "));

    let mut count_vals: Vec<rusqlite::types::Value> =
        vec![rusqlite::types::Value::Integer(doctor_id)];
    count_vals.extend(extra.iter().cloned());

    let total: i64 = conn
        .query_row(
            &format!("SELECT COUNT(*) FROM payment py {}", where_sql),
            rusqlite::params_from_iter(count_vals.iter()),
            |row| row.get(0),
        )
        .unwrap_or(0);

    let next = 1 + extra.len() + 1;
    let list_sql = format!(
        "SELECT py.id, py.patient_id, py.consultation_id, py.appointment_id, py.amount, \
         py.method, py.is_cnam, py.cnam_amount, py.status, py.notes, py.paid_at, py.created_at, \
         p.last_name || ' ' || p.first_name AS patient_name, py.cnam_paid_at \
         FROM payment py LEFT JOIN patient p ON p.id = py.patient_id \
         {} ORDER BY py.paid_at DESC LIMIT ?{} OFFSET ?{}",
        where_sql,
        next,
        next + 1
    );

    let mut list_vals: Vec<rusqlite::types::Value> =
        vec![rusqlite::types::Value::Integer(doctor_id)];
    list_vals.extend(extra);
    list_vals.push(rusqlite::types::Value::Integer(per_page));
    list_vals.push(rusqlite::types::Value::Integer(offset));

    let mut stmt = match conn.prepare(&list_sql) {
        Ok(s) => s,
        Err(e) => return HttpResponse::InternalServerError().body(e.to_string()),
    };

    let items: Vec<serde_json::Value> = try_db!(stmt
        .query_map(rusqlite::params_from_iter(list_vals.iter()), |row| {
            Ok(serde_json::json!({
                "id": row.get::<_, i64>(0)?,
                "patient_id": row.get::<_, i64>(1)?,
                "consultation_id": row.get::<_, Option<i64>>(2)?,
                "appointment_id": row.get::<_, Option<i64>>(3)?,
                "amount": row.get::<_, f64>(4)?,
                "method": row.get::<_, String>(5)?,
                "is_cnam": row.get::<_, bool>(6)?,
                "cnam_amount": row.get::<_, f64>(7)?,
                "status": row.get::<_, String>(8)?,
                "notes": row.get::<_, Option<String>>(9)?,
                "paid_at": row.get::<_, Option<String>>(10)?,
                "created_at": row.get::<_, String>(11)?,
                "patient_name": row.get::<_, Option<String>>(12)?,
                "cnam_paid_at": row.get::<_, Option<String>>(13)?,
            }))
        }))
        .filter_map(|r| r.ok())
        .collect();

    HttpResponse::Ok().json(serde_json::json!({
        "data": items, "total": total, "page": page, "per_page": per_page
    }))
}

// ─── Appointment status update ────────────────────────────────────────────────

#[derive(Deserialize)]
struct UpdateStatusBody {
    status: String,
}

async fn patch_appointment_status(
    req: HttpRequest,
    data: web::Data<LanAppData>,
    path: web::Path<i64>,
    body: web::Json<UpdateStatusBody>,
) -> HttpResponse {
    let (token, _) = match require_auth(&req, &data) {
        Ok(r) => r,
        Err(e) => return e,
    };
    touch(&token, &data);

    let apt_id = path.into_inner();
    let conn = match open_db(&data.db_path) {
        Ok(c) => c,
        Err(r) => return r,
    };

    match conn.execute(
        "UPDATE appointment SET status = ?1, updated_at = datetime('now') \
         WHERE id = ?2 AND deleted_at IS NULL",
        rusqlite::params![body.status, apt_id],
    ) {
        Ok(rows) if rows > 0 => HttpResponse::Ok().json(serde_json::json!({"ok": true})),
        Ok(_) => HttpResponse::NotFound().body("Rendez-vous introuvable"),
        Err(e) => HttpResponse::InternalServerError().body(e.to_string()),
    }
}

// ─── Prescription templates ───────────────────────────────────────────────────

async fn get_prescription_templates(
    req: HttpRequest,
    data: web::Data<LanAppData>,
    query: web::Query<HashMap<String, String>>,
) -> HttpResponse {
    let (token, _) = match require_auth(&req, &data) {
        Ok(r) => r,
        Err(e) => return e,
    };
    touch(&token, &data);

    let doctor_id: i64 = match query.get("doctor_id").and_then(|v| v.parse().ok()) {
        Some(id) => id,
        None => return HttpResponse::BadRequest().body("doctor_id requis"),
    };

    let conn = match open_db(&data.db_path) {
        Ok(c) => c,
        Err(r) => return r,
    };

    let mut stmt = try_db!(conn
        .prepare(
            "SELECT id, name, content, doctor_id, created_at \
             FROM prescription_template WHERE doctor_id = ?1 ORDER BY name",
        ));

    let items: Vec<serde_json::Value> = try_db!(stmt
        .query_map(rusqlite::params![doctor_id], |row| {
            Ok(serde_json::json!({
                "id": row.get::<_, i64>(0)?,
                "name": row.get::<_, String>(1)?,
                "content": row.get::<_, String>(2)?,
                "doctor_id": row.get::<_, i64>(3)?,
                "created_at": row.get::<_, String>(4)?,
            }))
        }))
        .filter_map(|r| r.ok())
        .collect();

    HttpResponse::Ok().json(items)
}

#[derive(Deserialize)]
struct CreateTemplateBody {
    name: String,
    content: String,
    doctor_id: i64,
}

async fn post_prescription_template(
    req: HttpRequest,
    data: web::Data<LanAppData>,
    body: web::Json<CreateTemplateBody>,
) -> HttpResponse {
    let (token, _) = match require_auth(&req, &data) {
        Ok(r) => r,
        Err(e) => return e,
    };
    touch(&token, &data);

    let conn = match open_db(&data.db_path) {
        Ok(c) => c,
        Err(r) => return r,
    };

    if let Err(e) = conn.execute(
        "INSERT INTO prescription_template (name, content, doctor_id) VALUES (?1, ?2, ?3)",
        rusqlite::params![body.name, body.content, body.doctor_id],
    ) {
        return HttpResponse::InternalServerError().body(e.to_string());
    }

    let id = conn.last_insert_rowid();
    match conn.query_row(
        "SELECT id, name, content, doctor_id, created_at \
         FROM prescription_template WHERE id = ?1",
        rusqlite::params![id],
        |row| {
            Ok(serde_json::json!({
                "id": row.get::<_, i64>(0)?,
                "name": row.get::<_, String>(1)?,
                "content": row.get::<_, String>(2)?,
                "doctor_id": row.get::<_, i64>(3)?,
                "created_at": row.get::<_, String>(4)?,
            }))
        },
    ) {
        Ok(t) => HttpResponse::Ok().json(t),
        Err(e) => HttpResponse::InternalServerError().body(e.to_string()),
    }
}

// ─── Medications ─────────────────────────────────────────────────────────────

async fn get_medications_search(
    req: HttpRequest,
    data: web::Data<LanAppData>,
    query: web::Query<HashMap<String, String>>,
) -> HttpResponse {
    let (token, _) = match require_auth(&req, &data) {
        Ok(r) => r,
        Err(e) => return e,
    };
    touch(&token, &data);

    let q = match query.get("q") {
        Some(v) if !v.trim().is_empty() => v.trim().to_string(),
        _ => return HttpResponse::Ok().json(Vec::<serde_json::Value>::new()),
    };

    // medications.db est dans le même répertoire que caredesk.db
    let med_path = match data.db_path.parent() {
        Some(dir) => dir.join("medications.db"),
        None => return HttpResponse::InternalServerError().body("Chemin DB invalide"),
    };

    if !med_path.exists() {
        return HttpResponse::Ok().json(Vec::<serde_json::Value>::new());
    }

    let conn = try_db!(rusqlite::Connection::open(&med_path));
    let fts_query = format!("{}*", q.replace('"', ""));

    let mut stmt = try_db!(conn.prepare(
        "WITH ranked AS (
           SELECT m.id, m.nom, m.dci, m.dosage, m.forme, m.is_generique, m.veic
           FROM medication_fts f
           JOIN medication m ON m.id = f.rowid
           WHERE f.medication_fts MATCH ?1
           ORDER BY rank
           LIMIT 50
         )
         SELECT MIN(id) AS id, nom, MAX(dci) AS dci, dosage, forme,
                MAX(is_generique) AS is_generique, MAX(veic) AS veic
         FROM ranked
         GROUP BY nom, COALESCE(dosage, ''), COALESCE(forme, '')
         LIMIT 10"
    ));

    let items: Vec<serde_json::Value> = stmt
        .query_map(rusqlite::params![fts_query], |row| {
            Ok(serde_json::json!({
                "id": row.get::<_, i64>(0)?,
                "nom": row.get::<_, String>(1)?,
                "dci": row.get::<_, Option<String>>(2)?,
                "dosage": row.get::<_, Option<String>>(3)?,
                "forme": row.get::<_, Option<String>>(4)?,
                "is_generique": row.get::<_, i32>(5)? != 0,
                "veic": row.get::<_, Option<String>>(6)?,
            }))
        })
        .map(|r| r.filter_map(|x| x.ok()).collect())
        .unwrap_or_default();

    HttpResponse::Ok().json(items)
}

async fn get_medication_by_id(
    req: HttpRequest,
    data: web::Data<LanAppData>,
    path: web::Path<i64>,
) -> HttpResponse {
    let (token, _) = match require_auth(&req, &data) {
        Ok(r) => r,
        Err(e) => return e,
    };
    touch(&token, &data);

    let id = path.into_inner();
    let med_path = match data.db_path.parent() {
        Some(dir) => dir.join("medications.db"),
        None => return HttpResponse::InternalServerError().body("Chemin DB invalide"),
    };

    if !med_path.exists() {
        return HttpResponse::NotFound().body("Base médicaments introuvable");
    }

    let conn = try_db!(rusqlite::Connection::open(&med_path));

    let result = conn.query_row(
        "SELECT id, nom, dci, dosage, forme, presentation, classe, sous_classe, laboratoire,
                amm, conditionnement, duree_conservation, tableau, indications, is_generique, veic
         FROM medication WHERE id = ?1",
        rusqlite::params![id],
        |row| {
            Ok(serde_json::json!({
                "id": row.get::<_, i64>(0)?,
                "nom": row.get::<_, String>(1)?,
                "dci": row.get::<_, Option<String>>(2)?,
                "dosage": row.get::<_, Option<String>>(3)?,
                "forme": row.get::<_, Option<String>>(4)?,
                "presentation": row.get::<_, Option<String>>(5)?,
                "classe": row.get::<_, Option<String>>(6)?,
                "sous_classe": row.get::<_, Option<String>>(7)?,
                "laboratoire": row.get::<_, Option<String>>(8)?,
                "amm": row.get::<_, Option<String>>(9)?,
                "conditionnement": row.get::<_, Option<String>>(10)?,
                "duree_conservation": row.get::<_, Option<i64>>(11)?,
                "tableau": row.get::<_, Option<String>>(12)?,
                "indications": row.get::<_, Option<String>>(13)?,
                "is_generique": row.get::<_, i32>(14)? != 0,
                "veic": row.get::<_, Option<String>>(15)?,
            }))
        },
    );

    match result {
        Ok(v) => HttpResponse::Ok().json(v),
        Err(rusqlite::Error::QueryReturnedNoRows) => HttpResponse::NotFound().body("Médicament introuvable"),
        Err(e) => HttpResponse::InternalServerError().body(e.to_string()),
    }
}

// ─── Server builder ───────────────────────────────────────────────────────────

pub async fn start_server(
    addr: &str,
    app_data: LanAppData,
) -> Result<actix_web::dev::ServerHandle, std::io::Error> {
    let data = web::Data::new(app_data);

    let server = HttpServer::new(move || {
        // Allow requests from Tauri WebView (tauri://localhost) and any LAN origin
        let cors = Cors::default()
            .allow_any_origin()
            .allow_any_method()
            .allow_any_header()
            .max_age(3600);

        App::new()
            .wrap(cors)
            .app_data(data.clone())
            .app_data(
                web::JsonConfig::default()
                    .error_handler(|err, _| {
                        actix_web::error::InternalError::from_response(
                            err,
                            HttpResponse::BadRequest().body("Invalid JSON"),
                        )
                        .into()
                    }),
            )
            // Health
            .route("/api/health", web::get().to(get_health))
            // Auth
            .route("/api/auth/login", web::post().to(post_login))
            .route("/api/auth/logout", web::post().to(post_logout))
            .route("/api/auth/verify", web::get().to(get_verify))
            // Cabinet
            .route("/api/cabinet_settings", web::get().to(get_cabinet_settings))
            // Patients
            .route("/api/patients", web::get().to(get_patients))
            .route("/api/patients/{id}", web::get().to(get_patient_by_id))
            // Appointments
            .route("/api/appointments", web::get().to(get_appointments))
            .route("/api/appointments/{id}/status", web::patch().to(patch_appointment_status))
            // Consultations
            .route("/api/consultations", web::post().to(post_consultation))
            .route(
                "/api/consultations/doctor",
                web::get().to(get_consultations_doctor),
            )
            .route(
                "/api/consultations/search",
                web::get().to(get_consultations_search),
            )
            .route(
                "/api/consultations/patient/{id}",
                web::get().to(get_consultations_patient),
            )
            // Documents
            .route("/api/documents/doctor", web::get().to(get_documents_doctor))
            .route(
                "/api/documents/patient/{id}",
                web::get().to(get_documents_patient),
            )
            // Payments
            .route("/api/payments/doctor", web::get().to(get_payments_doctor))
            // Prescription templates
            .route("/api/prescription_templates", web::get().to(get_prescription_templates))
            .route("/api/prescription_templates", web::post().to(post_prescription_template))
            // Medications
            .route("/api/medications/search", web::get().to(get_medications_search))
            .route("/api/medications/{id}", web::get().to(get_medication_by_id))
    })
    .bind(addr)?
    .run();

    let handle = server.handle();
    tokio::spawn(server);

    Ok(handle)
}
