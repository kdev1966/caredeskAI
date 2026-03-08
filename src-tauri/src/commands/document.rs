use crate::commands::auth::validate_session_token;
use crate::db::DbState;
use crate::models::auth::SessionStore;
use crate::models::document::*;
use tauri::State;

/// Open a file with the default OS application.
#[tauri::command]
pub fn open_file(path: String) -> Result<(), String> {
    #[cfg(target_os = "windows")]
    {
        std::process::Command::new("cmd")
            .args(["/C", "start", "", &path])
            .spawn()
            .map_err(|e| e.to_string())?;
    }
    #[cfg(target_os = "macos")]
    {
        std::process::Command::new("open")
            .arg(&path)
            .spawn()
            .map_err(|e| e.to_string())?;
    }
    #[cfg(target_os = "linux")]
    {
        std::process::Command::new("xdg-open")
            .arg(&path)
            .spawn()
            .map_err(|e| e.to_string())?;
    }
    Ok(())
}

#[tauri::command]
pub fn create_document(state: State<DbState>, session_store: State<SessionStore>, token: String, data: CreateDocument) -> Result<Document, String> {
    validate_session_token(&session_store, &token)?;
    let db = state.db.lock().map_err(|e| e.to_string())?;

    db.execute(
        "INSERT INTO document (patient_id, consultation_id, type, file_name, file_path, created_by)
         VALUES (?1, ?2, ?3, ?4, ?5, ?6)",
        rusqlite::params![data.patient_id, data.consultation_id, data.doc_type, data.file_name, data.file_path, data.created_by],
    )
    .map_err(|e| e.to_string())?;

    let id = db.last_insert_rowid();
    db.query_row(
        "SELECT id, patient_id, consultation_id, type, file_name, file_path, created_by, created_at FROM document WHERE id = ?1",
        rusqlite::params![id],
        |row| {
            Ok(Document {
                id: row.get(0)?,
                patient_id: row.get(1)?,
                consultation_id: row.get(2)?,
                doc_type: row.get(3)?,
                file_name: row.get(4)?,
                file_path: row.get(5)?,
                created_by: row.get(6)?,
                created_at: row.get(7)?,
                patient_name: None,
            })
        },
    )
    .map_err(|e| e.to_string())
}

#[tauri::command]
pub fn list_patient_documents(state: State<DbState>, patient_id: i64) -> Result<Vec<Document>, String> {
    let db = state.db.lock().map_err(|e| e.to_string())?;
    let mut stmt = db
        .prepare("SELECT id, patient_id, consultation_id, type, file_name, file_path, created_by, created_at FROM document WHERE patient_id = ?1 ORDER BY created_at DESC")
        .map_err(|e| e.to_string())?;

    let docs = stmt
        .query_map(rusqlite::params![patient_id], |row| {
            Ok(Document {
                id: row.get(0)?,
                patient_id: row.get(1)?,
                consultation_id: row.get(2)?,
                doc_type: row.get(3)?,
                file_name: row.get(4)?,
                file_path: row.get(5)?,
                created_by: row.get(6)?,
                created_at: row.get(7)?,
                patient_name: None,
            })
        })
        .map_err(|e| e.to_string())?
        .collect::<Result<Vec<_>, _>>()
        .map_err(|e| e.to_string())?;

    Ok(docs)
}

#[tauri::command]
pub fn list_doctor_documents(
    state: State<DbState>,
    created_by: i64,
) -> Result<Vec<Document>, String> {
    let db = state.db.lock().map_err(|e| e.to_string())?;
    let mut stmt = db
        .prepare(
            "SELECT d.id, d.patient_id, d.consultation_id, d.type, d.file_name, d.file_path, d.created_by, d.created_at,
                    p.last_name || ' ' || p.first_name AS patient_name
             FROM document d LEFT JOIN patient p ON p.id = d.patient_id
             WHERE d.created_by = ?1 ORDER BY d.created_at DESC",
        )
        .map_err(|e| e.to_string())?;

    let docs = stmt
        .query_map(rusqlite::params![created_by], |row| {
            Ok(Document {
                id: row.get(0)?,
                patient_id: row.get(1)?,
                consultation_id: row.get(2)?,
                doc_type: row.get(3)?,
                file_name: row.get(4)?,
                file_path: row.get(5)?,
                created_by: row.get(6)?,
                created_at: row.get(7)?,
                patient_name: row.get(8)?,
            })
        })
        .map_err(|e| e.to_string())?
        .collect::<Result<Vec<_>, _>>()
        .map_err(|e| e.to_string())?;

    Ok(docs)
}
