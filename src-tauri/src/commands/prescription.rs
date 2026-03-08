use crate::commands::auth::validate_session_token;
use crate::db::DbState;
use crate::models::auth::SessionStore;
use crate::models::prescription_template::*;
use chrono::Local;
use std::fs::File;
use std::io::BufWriter;
use tauri::State;

// ─── Helpers ─────────────────────────────────────────────────────────────────

fn wrap_text(text: &str, max_chars: usize) -> Vec<String> {
    let mut lines = Vec::new();
    for paragraph in text.split('\n') {
        if paragraph.trim().is_empty() {
            lines.push(String::new());
            continue;
        }
        let words: Vec<&str> = paragraph.split_whitespace().collect();
        let mut current = String::new();
        for word in words {
            if current.is_empty() {
                current.push_str(word);
            } else if current.len() + 1 + word.len() <= max_chars {
                current.push(' ');
                current.push_str(word);
            } else {
                lines.push(std::mem::take(&mut current));
                current.push_str(word);
            }
        }
        if !current.is_empty() {
            lines.push(current);
        }
    }
    lines
}

fn calc_age(birth_date: &str) -> Option<i32> {
    use chrono::Datelike;
    use chrono::NaiveDate;
    let birth = NaiveDate::parse_from_str(birth_date, "%Y-%m-%d").ok()?;
    let today = Local::now().date_naive();
    let y = today.year() - birth.year();
    let adj = if (today.month(), today.day()) < (birth.month(), birth.day()) {
        1
    } else {
        0
    };
    Some(y - adj)
}

// ─── Commands ────────────────────────────────────────────────────────────────

#[tauri::command]
pub fn list_prescription_templates(
    state: State<DbState>,
    doctor_id: i64,
) -> Result<Vec<PrescriptionTemplate>, String> {
    let db = state.db.lock().map_err(|e| e.to_string())?;
    let mut stmt = db
        .prepare(
            "SELECT id, name, content, doctor_id, created_at FROM prescription_template
             WHERE doctor_id = ?1 ORDER BY name ASC",
        )
        .map_err(|e| e.to_string())?;

    let result = stmt
        .query_map(rusqlite::params![doctor_id], |row| {
            Ok(PrescriptionTemplate {
                id: row.get(0)?,
                name: row.get(1)?,
                content: row.get(2)?,
                doctor_id: row.get(3)?,
                created_at: row.get(4)?,
            })
        })
        .map_err(|e| e.to_string())?
        .collect::<Result<Vec<_>, _>>()
        .map_err(|e| e.to_string())?;

    Ok(result)
}

#[tauri::command]
pub fn save_prescription_template(
    state: State<DbState>,
    data: CreatePrescriptionTemplate,
) -> Result<PrescriptionTemplate, String> {
    let db = state.db.lock().map_err(|e| e.to_string())?;

    db.execute(
        "INSERT INTO prescription_template (name, content, doctor_id) VALUES (?1, ?2, ?3)",
        rusqlite::params![data.name, data.content, data.doctor_id],
    )
    .map_err(|e| e.to_string())?;

    let id = db.last_insert_rowid();
    db.query_row(
        "SELECT id, name, content, doctor_id, created_at FROM prescription_template WHERE id = ?1",
        rusqlite::params![id],
        |row| {
            Ok(PrescriptionTemplate {
                id: row.get(0)?,
                name: row.get(1)?,
                content: row.get(2)?,
                doctor_id: row.get(3)?,
                created_at: row.get(4)?,
            })
        },
    )
    .map_err(|e| e.to_string())
}

#[tauri::command]
pub fn delete_prescription_template(state: State<DbState>, id: i64) -> Result<(), String> {
    let db = state.db.lock().map_err(|e| e.to_string())?;
    db.execute(
        "DELETE FROM prescription_template WHERE id = ?1",
        rusqlite::params![id],
    )
    .map_err(|e| e.to_string())?;
    Ok(())
}

#[tauri::command]
pub fn generate_prescription_pdf(
    state: State<DbState>,
    session_store: State<SessionStore>,
    app_handle: tauri::AppHandle,
    token: String,
    consultation_id: i64,
) -> Result<String, String> {
    let session = validate_session_token(&session_store, &token)?;
    let user_id = session.user_id;
    use printpdf::*;
    use tauri::Manager;

    let db = state.db.lock().map_err(|e| e.to_string())?;

    // 1. Consultation
    let (patient_id, prescription_text): (i64, String) = db
        .query_row(
            "SELECT patient_id, COALESCE(prescription, '') FROM consultation WHERE id = ?1",
            rusqlite::params![consultation_id],
            |row| Ok((row.get(0)?, row.get(1)?)),
        )
        .map_err(|_| "Consultation introuvable".to_string())?;

    // 2. Patient
    let (first_name, last_name, birth_date, insurance_type, cnam_number, ref_number): (
        String,
        String,
        Option<String>,
        String,
        Option<String>,
        String,
    ) = db
        .query_row(
            "SELECT first_name, last_name, birth_date, insurance_type, cnam_number, ref_number
             FROM patient WHERE id = ?1",
            rusqlite::params![patient_id],
            |row| {
                Ok((
                    row.get(0)?,
                    row.get(1)?,
                    row.get(2)?,
                    row.get(3)?,
                    row.get(4)?,
                    row.get(5)?,
                ))
            },
        )
        .map_err(|_| "Patient introuvable".to_string())?;

    // 3. Cabinet settings
    let (cabinet_name, address, phone, doctor_name, specialty, order_number): (
        String,
        Option<String>,
        Option<String>,
        Option<String>,
        Option<String>,
        Option<String>,
    ) = db
        .query_row(
            "SELECT cabinet_name, address, phone, doctor_name, doctor_specialty, doctor_order_number
             FROM cabinet_settings WHERE id = 1",
            [],
            |row| {
                Ok((
                    row.get(0)?,
                    row.get(1)?,
                    row.get(2)?,
                    row.get(3)?,
                    row.get(4)?,
                    row.get(5)?,
                ))
            },
        )
        .map_err(|_| "Parametres introuvables".to_string())?;

    // 4. Build PDF (A4 210x297mm, origin bottom-left)
    let (doc, page1, layer1) = PdfDocument::new(
        format!("Ordonnance {}", consultation_id),
        Mm(210.0),
        Mm(297.0),
        "Ordonnance",
    );
    let layer = doc.get_page(page1).get_layer(layer1);

    let regular = doc
        .add_builtin_font(BuiltinFont::Helvetica)
        .map_err(|e| e.to_string())?;
    let bold = doc
        .add_builtin_font(BuiltinFont::HelveticaBold)
        .map_err(|e| e.to_string())?;

    let lm = 20.0_f64;
    let col2 = 120.0_f64;
    let mut y = 282.0_f64;

    // Header: cabinet (left) + doctor (right)
    layer.use_text(cabinet_name.as_str(), 13.0, Mm(lm), Mm(y), &bold);
    let dr = format!("Dr. {}", doctor_name.as_deref().unwrap_or("Medecin"));
    layer.use_text(dr.as_str(), 11.0, Mm(col2), Mm(y), &bold);
    y -= 7.0;

    if let Some(addr) = &address {
        layer.use_text(addr.as_str(), 9.0, Mm(lm), Mm(y), &regular);
    }
    if let Some(sp) = &specialty {
        layer.use_text(sp.as_str(), 9.0, Mm(col2), Mm(y), &regular);
    }
    y -= 6.0;

    if let Some(ph) = &phone {
        let tel = format!("Tel: {}", ph);
        layer.use_text(tel.as_str(), 9.0, Mm(lm), Mm(y), &regular);
    }
    if let Some(ord) = &order_number {
        let n_ord = format!("N. Ordre: {}", ord);
        layer.use_text(n_ord.as_str(), 9.0, Mm(col2), Mm(y), &regular);
    }
    y -= 9.0;

    // Separator line 1
    let sep1 = Line {
        points: vec![
            (Point::new(Mm(lm), Mm(y)), false),
            (Point::new(Mm(190.0), Mm(y)), false),
        ],
        is_closed: false,
        has_fill: false,
        has_stroke: true,
        is_clipping_path: false,
    };
    layer.add_shape(sep1);
    y -= 8.0;

    // Patient info
    let patient_full = format!("{} {}", last_name.to_uppercase(), &first_name);
    let pat_label = format!("Patient: {}", patient_full);
    layer.use_text(pat_label.as_str(), 10.0, Mm(lm), Mm(y), &regular);
    let ref_label = format!("Ref: {}", ref_number);
    layer.use_text(ref_label.as_str(), 10.0, Mm(col2), Mm(y), &regular);
    y -= 6.0;

    if let Some(bd) = &birth_date {
        if let Some(age) = calc_age(bd) {
            let age_label = format!("Age: {} ans", age);
            layer.use_text(age_label.as_str(), 10.0, Mm(lm), Mm(y), &regular);
        }
    }
    if insurance_type.starts_with("cnam") {
        let cn = cnam_number.as_deref().unwrap_or("CNAM");
        let cnam_label = format!("N. CNAM: {}", cn);
        layer.use_text(cnam_label.as_str(), 10.0, Mm(col2), Mm(y), &regular);
    }
    y -= 9.0;

    // Separator line 2
    let sep2 = Line {
        points: vec![
            (Point::new(Mm(lm), Mm(y)), false),
            (Point::new(Mm(190.0), Mm(y)), false),
        ],
        is_closed: false,
        has_fill: false,
        has_stroke: true,
        is_clipping_path: false,
    };
    layer.add_shape(sep2);
    y -= 12.0;

    // Title
    layer.use_text("PRESCRIPTION MEDICALE", 13.0, Mm(62.0), Mm(y), &bold);
    y -= 12.0;

    // Prescription body (word-wrapped)
    let text_lines = wrap_text(&prescription_text, 85);
    for line_text in &text_lines {
        if y < 50.0 {
            break;
        }
        if line_text.is_empty() {
            y -= 4.0;
        } else {
            layer.use_text(line_text.as_str(), 10.0, Mm(lm), Mm(y), &regular);
            y -= 6.0;
        }
    }

    // Footer
    let date_str = Local::now().format("%d/%m/%Y").to_string();
    let tunis_date = format!("Tunis, le {}", date_str);
    layer.use_text(tunis_date.as_str(), 10.0, Mm(lm), Mm(30.0), &regular);
    layer.use_text("Signature et Cachet", 10.0, Mm(130.0), Mm(30.0), &regular);

    // 5. Save PDF to disk
    let app_dir = app_handle
        .path()
        .app_data_dir()
        .map_err(|e| e.to_string())?;
    let docs_dir = app_dir.join("documents");
    std::fs::create_dir_all(&docs_dir).map_err(|e| e.to_string())?;

    let timestamp = Local::now().format("%Y%m%d_%H%M%S").to_string();
    let file_name = format!("ordonnance_{}_{}.pdf", consultation_id, timestamp);
    let file_path = docs_dir.join(&file_name);
    let file_path_str = file_path.to_string_lossy().to_string();

    doc.save(&mut BufWriter::new(
        File::create(&file_path).map_err(|e| e.to_string())?,
    ))
    .map_err(|e| e.to_string())?;

    // 6. Create document record
    db.execute(
        "INSERT INTO document (patient_id, consultation_id, type, file_name, file_path, created_by)
         VALUES (?1, ?2, 'prescription', ?3, ?4, ?5)",
        rusqlite::params![patient_id, consultation_id, file_name, file_path_str, user_id],
    )
    .map_err(|e| e.to_string())?;

    Ok(file_path_str)
}
