use crate::commands::auth::require_role;
use crate::db::DbState;
use crate::models::auth::SessionStore;
use crate::models::cabinet::*;
use tauri::{AppHandle, Manager, State};

const SELECT_CABINET: &str =
    "SELECT id, cabinet_name, address, phone, doctor_name, doctor_specialty, doctor_order_number, logo_path, consultation_fee, cnam_generaliste_fee, cnam_specialiste_fee, cnam_ticket_generaliste, cnam_ticket_specialiste, duration_consultation, duration_control, duration_follow_up, duration_emergency, created_at, updated_at, insurance_options FROM cabinet_settings WHERE id = 1";

fn row_to_settings(row: &rusqlite::Row) -> rusqlite::Result<CabinetSettings> {
    Ok(CabinetSettings {
        id: row.get(0)?,
        cabinet_name: row.get(1)?,
        address: row.get(2)?,
        phone: row.get(3)?,
        doctor_name: row.get(4)?,
        doctor_specialty: row.get(5)?,
        doctor_order_number: row.get(6)?,
        logo_path: row.get(7)?,
        consultation_fee: row.get(8)?,
        cnam_generaliste_fee: row.get(9)?,
        cnam_specialiste_fee: row.get(10)?,
        cnam_ticket_generaliste: row.get(11)?,
        cnam_ticket_specialiste: row.get(12)?,
        duration_consultation: row.get(13)?,
        duration_control: row.get(14)?,
        duration_follow_up: row.get(15)?,
        duration_emergency: row.get(16)?,
        created_at: row.get(17)?,
        updated_at: row.get(18)?,
        insurance_options: row.get::<_, Option<String>>(19)?.unwrap_or_else(|| "[\"private\",\"cnam_general\",\"cnam_public\",\"cnam_famille\",\"cnam_remboursement\"]".to_string()),
    })
}

#[tauri::command]
pub fn get_cabinet_settings(state: State<DbState>) -> Result<CabinetSettings, String> {
    let db = state.db.lock().map_err(|e| e.to_string())?;
    db.query_row(SELECT_CABINET, [], row_to_settings)
        .map_err(|e| e.to_string())
}

#[tauri::command]
pub fn get_db_size(app: AppHandle) -> Result<u64, String> {
    let db_path = app
        .path()
        .app_data_dir()
        .map_err(|e| e.to_string())?
        .join("caredesk.db");
    std::fs::metadata(&db_path)
        .map(|m| m.len())
        .map_err(|e| e.to_string())
}

#[tauri::command]
pub fn update_cabinet_settings(
    state: State<DbState>,
    session_store: State<SessionStore>,
    token: String,
    data: UpdateCabinetSettings,
) -> Result<CabinetSettings, String> {
    require_role(&session_store, &token, &["admin"])?;
    let db = state.db.lock().map_err(|e| e.to_string())?;
    let current = db.query_row(SELECT_CABINET, [], row_to_settings).map_err(|e| e.to_string())?;

    db.execute(
        "UPDATE cabinet_settings SET
            cabinet_name = ?1, address = ?2, phone = ?3, doctor_name = ?4,
            doctor_specialty = ?5, doctor_order_number = ?6, logo_path = ?7,
            consultation_fee = ?8,
            cnam_generaliste_fee = ?9, cnam_specialiste_fee = ?10,
            cnam_ticket_generaliste = ?11, cnam_ticket_specialiste = ?12,
            duration_consultation = ?13, duration_control = ?14,
            duration_follow_up = ?15, duration_emergency = ?16,
            insurance_options = ?17,
            updated_at = datetime('now')
         WHERE id = 1",
        rusqlite::params![
            data.cabinet_name.unwrap_or(current.cabinet_name),
            data.address.or(current.address),
            data.phone.or(current.phone),
            data.doctor_name.or(current.doctor_name),
            data.doctor_specialty.or(current.doctor_specialty),
            data.doctor_order_number.or(current.doctor_order_number),
            data.logo_path.or(current.logo_path),
            data.consultation_fee.unwrap_or(current.consultation_fee),
            data.cnam_generaliste_fee.unwrap_or(current.cnam_generaliste_fee),
            data.cnam_specialiste_fee.unwrap_or(current.cnam_specialiste_fee),
            data.cnam_ticket_generaliste.unwrap_or(current.cnam_ticket_generaliste),
            data.cnam_ticket_specialiste.unwrap_or(current.cnam_ticket_specialiste),
            data.duration_consultation.unwrap_or(current.duration_consultation),
            data.duration_control.unwrap_or(current.duration_control),
            data.duration_follow_up.unwrap_or(current.duration_follow_up),
            data.duration_emergency.unwrap_or(current.duration_emergency),
            data.insurance_options.unwrap_or(current.insurance_options),
        ],
    )
    .map_err(|e| e.to_string())?;

    db.query_row(SELECT_CABINET, [], row_to_settings)
        .map_err(|e| e.to_string())
}
