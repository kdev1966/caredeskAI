use crate::db::DbState;
use crate::models::cabinet::*;
use tauri::State;

#[tauri::command]
pub fn get_cabinet_settings(state: State<DbState>) -> Result<CabinetSettings, String> {
    let db = state.db.lock().map_err(|e| e.to_string())?;
    db.query_row(
        "SELECT id, cabinet_name, address, phone, doctor_name, doctor_specialty, doctor_order_number, logo_path, consultation_fee, cnam_consultation_fee, created_at, updated_at FROM cabinet_settings WHERE id = 1",
        [],
        |row| {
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
                cnam_consultation_fee: row.get(9)?,
                created_at: row.get(10)?,
                updated_at: row.get(11)?,
            })
        },
    )
    .map_err(|e| e.to_string())
}

#[tauri::command]
pub fn update_cabinet_settings(state: State<DbState>, data: UpdateCabinetSettings) -> Result<CabinetSettings, String> {
    let db = state.db.lock().map_err(|e| e.to_string())?;
    let current = get_settings_internal(&db)?;

    db.execute(
        "UPDATE cabinet_settings SET cabinet_name = ?1, address = ?2, phone = ?3, doctor_name = ?4, doctor_specialty = ?5, doctor_order_number = ?6, logo_path = ?7, consultation_fee = ?8, cnam_consultation_fee = ?9, updated_at = datetime('now') WHERE id = 1",
        rusqlite::params![
            data.cabinet_name.unwrap_or(current.cabinet_name),
            data.address.or(current.address),
            data.phone.or(current.phone),
            data.doctor_name.or(current.doctor_name),
            data.doctor_specialty.or(current.doctor_specialty),
            data.doctor_order_number.or(current.doctor_order_number),
            data.logo_path.or(current.logo_path),
            data.consultation_fee.unwrap_or(current.consultation_fee),
            data.cnam_consultation_fee.unwrap_or(current.cnam_consultation_fee),
        ],
    )
    .map_err(|e| e.to_string())?;

    get_settings_internal(&db)
}

fn get_settings_internal(db: &rusqlite::Connection) -> Result<CabinetSettings, String> {
    db.query_row(
        "SELECT id, cabinet_name, address, phone, doctor_name, doctor_specialty, doctor_order_number, logo_path, consultation_fee, cnam_consultation_fee, created_at, updated_at FROM cabinet_settings WHERE id = 1",
        [],
        |row| {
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
                cnam_consultation_fee: row.get(9)?,
                created_at: row.get(10)?,
                updated_at: row.get(11)?,
            })
        },
    )
    .map_err(|e| e.to_string())
}
