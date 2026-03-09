use serde::Serialize;
use tauri::Manager;

// ─── Types ───────────────────────────────────────────────────────────────────

#[derive(Debug, Serialize, Clone)]
pub struct MedicationSuggestion {
    pub id: i64,
    pub nom: String,
    pub dci: Option<String>,
    pub dosage: Option<String>,
    pub forme: Option<String>,
    pub is_generique: bool,
    pub veic: Option<String>,
}

#[derive(Debug, Serialize, Clone)]
pub struct MedicationsInfo {
    pub count: i64,
    pub imported_at: Option<String>,
    pub source: Option<String>,
}

#[cfg(feature = "pro")]
#[derive(Debug, Serialize, Clone)]
pub struct ImportResult {
    pub count: i64,
    pub imported_at: String,
}

#[derive(Debug, Serialize, Clone)]
pub struct MedicationDetail {
    pub id: i64,
    pub nom: String,
    pub dci: Option<String>,
    pub dosage: Option<String>,
    pub forme: Option<String>,
    pub presentation: Option<String>,
    pub classe: Option<String>,
    pub sous_classe: Option<String>,
    pub laboratoire: Option<String>,
    pub amm: Option<String>,
    pub conditionnement: Option<String>,
    pub duree_conservation: Option<i64>,
    pub tableau: Option<String>,
    pub indications: Option<String>,
    pub is_generique: bool,
    pub veic: Option<String>,
}

// ─── Internal helpers ────────────────────────────────────────────────────────

fn medications_db_path(app: &tauri::AppHandle) -> Result<std::path::PathBuf, String> {
    let app_dir = app
        .path()
        .app_data_dir()
        .map_err(|e| e.to_string())?;
    Ok(app_dir.join("medications.db"))
}

fn open_medications_db(path: &std::path::Path) -> Result<rusqlite::Connection, String> {
    if !path.exists() {
        return Err("Base médicaments introuvable. Veuillez l'importer via les paramètres admin.".to_string());
    }
    rusqlite::Connection::open(path).map_err(|e| e.to_string())
}

// ─── Commands ────────────────────────────────────────────────────────────────

/// Recherche FTS5 dans la base médicaments (utilisé par le médecin en cours de prescription)
#[tauri::command]
pub fn search_medications(
    app: tauri::AppHandle,
    query: String,
) -> Result<Vec<MedicationSuggestion>, String> {
    if query.trim().is_empty() {
        return Ok(vec![]);
    }

    let path = medications_db_path(&app)?;
    let conn = open_medications_db(&path)?;

    // FTS5 MATCH avec wildcard sur le dernier token
    // CTE : top 50 par rank puis dédupliquer par (nom, dosage, forme) → pas de doublons visuels
    let fts_query = format!("{}*", query.trim().replace('"', ""));

    let mut stmt = conn
        .prepare(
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
             LIMIT 10",
        )
        .map_err(|e| e.to_string())?;

    let results: Result<Vec<_>, _> = stmt
        .query_map([&fts_query], |row| {
            Ok(MedicationSuggestion {
                id: row.get(0)?,
                nom: row.get(1)?,
                dci: row.get(2)?,
                dosage: row.get(3)?,
                forme: row.get(4)?,
                is_generique: row.get::<_, i32>(5)? != 0,
                veic: row.get(6)?,
            })
        })
        .map_err(|e| e.to_string())?
        .collect();

    results.map_err(|e| e.to_string())
}

/// Informations sur la base médicaments (version, date, nombre)
#[tauri::command]
pub fn get_medications_info(app: tauri::AppHandle) -> Result<MedicationsInfo, String> {
    let path = medications_db_path(&app)?;
    if !path.exists() {
        return Ok(MedicationsInfo {
            count: 0,
            imported_at: None,
            source: None,
        });
    }

    let conn = open_medications_db(&path)?;

    let count: i64 = conn
        .query_row("SELECT COUNT(*) FROM medication", [], |row| row.get(0))
        .unwrap_or(0);

    let imported_at: Option<String> = conn
        .query_row(
            "SELECT value FROM medications_meta WHERE key = 'imported_at'",
            [],
            |row| row.get(0),
        )
        .ok();

    let source: Option<String> = conn
        .query_row(
            "SELECT value FROM medications_meta WHERE key = 'source'",
            [],
            |row| row.get(0),
        )
        .ok();

    Ok(MedicationsInfo {
        count,
        imported_at,
        source,
    })
}

/// Fiche complète d'un médicament par ID (utilisé par le Vidal)
#[tauri::command]
pub fn get_medication_detail(
    app: tauri::AppHandle,
    id: i64,
) -> Result<MedicationDetail, String> {
    let path = medications_db_path(&app)?;
    let conn = open_medications_db(&path)?;

    conn.query_row(
        "SELECT id, nom, dci, dosage, forme, presentation, classe, sous_classe, laboratoire,
                amm, conditionnement, duree_conservation, tableau, indications, is_generique, veic
         FROM medication WHERE id = ?1",
        rusqlite::params![id],
        |row| {
            Ok(MedicationDetail {
                id: row.get(0)?,
                nom: row.get(1)?,
                dci: row.get(2)?,
                dosage: row.get(3)?,
                forme: row.get(4)?,
                presentation: row.get(5)?,
                classe: row.get(6)?,
                sous_classe: row.get(7)?,
                laboratoire: row.get(8)?,
                amm: row.get(9)?,
                conditionnement: row.get(10)?,
                duree_conservation: row.get(11)?,
                tableau: row.get(12)?,
                indications: row.get(13)?,
                is_generique: row.get::<_, i32>(14)? != 0,
                veic: row.get(15)?,
            })
        },
    )
    .map_err(|e| e.to_string())
}

/// Importe un fichier XLS AMM et remplace la base médicaments (admin only)
#[cfg(feature = "pro")]
#[tauri::command]
pub fn import_medications(
    app: tauri::AppHandle,
    xls_path: String,
) -> Result<ImportResult, String> {
    use calamine::{Reader, open_workbook_auto, Data};
    use chrono::Local;

    let xls = std::path::Path::new(&xls_path);
    if !xls.exists() {
        return Err(format!("Fichier introuvable : {}", xls_path));
    }

    // Lire le classeur XLS/XLSX
    let mut workbook = open_workbook_auto(xls)
        .map_err(|e| format!("Erreur lecture XLS : {}", e))?;

    let sheet_name = workbook
        .sheet_names()
        .first()
        .cloned()
        .ok_or("Classeur vide")?;

    let range = workbook
        .worksheet_range(&sheet_name)
        .map_err(|e| format!("Erreur lecture feuille : {}", e))?;

    let db_path = medications_db_path(&app)?;

    // Supprimer l'ancienne DB et recréer
    if db_path.exists() {
        std::fs::remove_file(&db_path).map_err(|e| e.to_string())?;
    }

    let conn = rusqlite::Connection::open(&db_path).map_err(|e| e.to_string())?;

    conn.execute_batch("PRAGMA journal_mode = WAL;")
        .map_err(|e| e.to_string())?;

    conn.execute_batch(
        "CREATE TABLE IF NOT EXISTS medication (
            id                 INTEGER PRIMARY KEY AUTOINCREMENT,
            nom                TEXT NOT NULL,
            dci                TEXT,
            dosage             TEXT,
            forme              TEXT,
            presentation       TEXT,
            classe             TEXT,
            sous_classe        TEXT,
            laboratoire        TEXT,
            amm                TEXT,
            conditionnement    TEXT,
            duree_conservation INTEGER,
            tableau            TEXT,
            indications        TEXT,
            is_generique       INTEGER NOT NULL DEFAULT 0,
            veic               TEXT
        );
        CREATE VIRTUAL TABLE IF NOT EXISTS medication_fts USING fts5(
            nom,
            dci,
            content='medication',
            content_rowid='id',
            tokenize='unicode61'
        );
        CREATE TABLE IF NOT EXISTS medications_meta (
            key   TEXT PRIMARY KEY,
            value TEXT NOT NULL
        );",
    )
    .map_err(|e| e.to_string())?;

    // Identifier les colonnes depuis la première ligne
    let mut rows = range.rows();
    let header_row = rows.next().ok_or("Fichier XLS vide")?;

    let col_index = |name: &str| -> Option<usize> {
        header_row.iter().position(|c| {
            let s = match c {
                Data::String(s) => s.trim().to_lowercase(),
                _ => return false,
            };
            s == name.to_lowercase()
        })
    };

    let idx_nom             = col_index("Nom").ok_or("Colonne 'Nom' introuvable")?;
    let idx_dci             = col_index("DCI");
    let idx_dosage          = col_index("Dosage");
    let idx_forme           = col_index("Forme");
    let idx_presentation    = col_index("Pr\u{e9}sentation");
    let idx_classe          = col_index("Classe");
    let idx_sous_classe     = col_index("Sous Classe");
    let idx_labo            = col_index("Laboratoire");
    let idx_amm             = col_index("AMM");
    let idx_conditionnement = col_index("Conditionnement primaire");
    let idx_duree_conserv   = col_index("Dur\u{e9}e de conservation");
    let idx_tableau         = col_index("tableau");
    let idx_indications     = col_index("Indications");
    let idx_gpb             = col_index("G/P/B");
    let idx_veic            = col_index("VEIC");

    let get_str = |row: &[Data], idx: Option<usize>| -> Option<String> {
        let i = idx?;
        match row.get(i)? {
            Data::String(s) => {
                let v = s.trim().to_string();
                if v.is_empty() { None } else { Some(v) }
            }
            Data::Float(f) => Some(f.to_string()),
            Data::Int(n) => Some(n.to_string()),
            _ => None,
        }
    };

    let get_num = |row: &[Data], idx: Option<usize>| -> Option<i64> {
        let i = idx?;
        match row.get(i)? {
            Data::Int(n) => Some(*n),
            Data::Float(f) => Some(*f as i64),
            Data::String(s) => s.trim().parse().ok(),
            _ => None,
        }
    };

    // Utiliser une transaction pour la performance
    let mut count = 0i64;
    {
        conn.execute_batch("BEGIN;").map_err(|e| e.to_string())?;

        let mut insert = conn
            .prepare(
                "INSERT INTO medication (nom, dci, dosage, forme, presentation, classe, sous_classe,
                                        laboratoire, amm, conditionnement, duree_conservation,
                                        tableau, indications, is_generique, veic)
                 VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?13, ?14, ?15)",
            )
            .map_err(|e| e.to_string())?;

        for row in rows {
            let nom = match get_str(row, Some(idx_nom)) {
                Some(n) => n,
                None => continue,
            };

            let gpb = get_str(row, idx_gpb).unwrap_or_default().to_lowercase();
            let is_generique: i32 = if gpb.contains("g\u{e9}n\u{e9}rique") || gpb == "g" { 1 } else { 0 };

            // Nettoyer les indications (retours chariot → espaces)
            let indications = get_str(row, idx_indications)
                .map(|s| s.replace("\r\n", " ").replace('\r', " ").split_whitespace().collect::<Vec<_>>().join(" "));

            insert
                .execute(rusqlite::params![
                    nom,
                    get_str(row, idx_dci),
                    get_str(row, idx_dosage),
                    get_str(row, idx_forme),
                    get_str(row, idx_presentation),
                    get_str(row, idx_classe),
                    get_str(row, idx_sous_classe),
                    get_str(row, idx_labo),
                    get_str(row, idx_amm),
                    get_str(row, idx_conditionnement),
                    get_num(row, idx_duree_conserv),
                    get_str(row, idx_tableau),
                    indications,
                    is_generique,
                    get_str(row, idx_veic),
                ])
                .map_err(|e| e.to_string())?;
            count += 1;
        }

        conn.execute_batch("COMMIT;").map_err(|e| e.to_string())?;
    }

    // Peupler le FTS
    conn.execute_batch(
        "INSERT INTO medication_fts(rowid, nom, dci)
         SELECT id, nom, COALESCE(dci, '') FROM medication;",
    )
    .map_err(|e| e.to_string())?;

    // Métadonnées
    let imported_at = Local::now().format("%Y-%m-%d").to_string();
    let source = xls
        .file_name()
        .and_then(|n| n.to_str())
        .unwrap_or("inconnu")
        .to_string();

    conn.execute_batch(&format!(
        "INSERT OR REPLACE INTO medications_meta (key, value) VALUES ('imported_at', '{}');
         INSERT OR REPLACE INTO medications_meta (key, value) VALUES ('count', '{}');
         INSERT OR REPLACE INTO medications_meta (key, value) VALUES ('source', '{}');",
        imported_at, count, source
    ))
    .map_err(|e| e.to_string())?;

    Ok(ImportResult { count, imported_at })
}
