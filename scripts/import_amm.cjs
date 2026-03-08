#!/usr/bin/env node
/**
 * Script one-shot : importe liste_amm.xls → src-tauri/assets/medications.db
 * Usage : node scripts/import_amm.js [chemin_vers_fichier.xls]
 *
 * Dépendances : xlsx, better-sqlite3
 * npm install --no-save xlsx better-sqlite3
 */

const path = require("path");
const fs = require("fs");

// Résolution des dépendances (cherche dans node_modules parent si besoin)
function requireFrom(mod, dirs) {
  for (const dir of dirs) {
    try {
      return require(path.join(dir, "node_modules", mod));
    } catch {}
  }
  try {
    return require(mod);
  } catch {
    console.error(`❌ Module "${mod}" introuvable. Lancez :`);
    console.error(`   npm install --no-save xlsx better-sqlite3`);
    process.exit(1);
  }
}

const searchDirs = [
  path.join(__dirname, ".."),
  path.join(__dirname, "..", ".."),
  "C:/Users/SERVEUR/Desktop/Tauri_Projects",
];

const XLSX = requireFrom("xlsx", searchDirs);
const Database = requireFrom("better-sqlite3", searchDirs);

// Chemins
const xlsPath =
  process.argv[2] ||
  path.join(__dirname, "..", "..", "liste_amm.xls");
const outPath = path.join(__dirname, "..", "src-tauri", "assets", "medications.db");

if (!fs.existsSync(xlsPath)) {
  console.error(`❌ Fichier introuvable : ${xlsPath}`);
  console.error(`   Usage : node scripts/import_amm.js [chemin.xls]`);
  process.exit(1);
}

console.log(`📂 Lecture : ${xlsPath}`);
const wb = XLSX.readFile(xlsPath);
const ws = wb.Sheets[wb.SheetNames[0]];
const rows = XLSX.utils.sheet_to_json(ws, { defval: "" });
console.log(`   → ${rows.length} entrées trouvées`);

// Supprimer l'ancienne DB si elle existe
if (fs.existsSync(outPath)) fs.unlinkSync(outPath);

console.log(`💾 Création : ${outPath}`);
const db = new Database(outPath);

db.exec(`
  PRAGMA journal_mode = WAL;
  PRAGMA foreign_keys = ON;

  CREATE TABLE IF NOT EXISTS medication (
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
    veic               TEXT,
    imported_at        TEXT NOT NULL DEFAULT (datetime('now'))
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
  );
`);

const insert = db.prepare(`
  INSERT INTO medication (nom, dci, dosage, forme, presentation, classe, sous_classe, laboratoire,
    amm, conditionnement, duree_conservation, tableau, indications, is_generique, veic)
  VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
`);

const str = (r, key) => (r[key] || "").toString().trim() || null;
const num = (r, key) => { const v = parseInt(r[key], 10); return isNaN(v) ? null : v; };

const insertMany = db.transaction((rows) => {
  let count = 0;
  let skipped = 0;
  for (const r of rows) {
    const nom = (r["Nom"] || "").toString().trim();
    if (!nom) { skipped++; continue; }

    const gpb = (r["G/P/B"] || "").toString().trim().toLowerCase();
    const isGenerique = gpb === "générique" || gpb === "generique" ? 1 : 0;

    // Nettoyer les indications (retours chariot \r → espaces)
    const indications = str(r, "Indications");
    const indicationsClean = indications ? indications.replace(/\r\n?/g, " ").replace(/\s+/g, " ").trim() : null;

    insert.run(
      nom,
      str(r, "DCI"),
      str(r, "Dosage"),
      str(r, "Forme"),
      str(r, "Présentation"),
      str(r, "Classe"),
      str(r, "Sous Classe"),
      str(r, "Laboratoire"),
      str(r, "AMM"),
      str(r, "Conditionnement primaire"),
      num(r, "Durée de conservation"),
      str(r, "tableau"),
      indicationsClean,
      isGenerique,
      str(r, "VEIC")
    );
    count++;
  }
  return { count, skipped };
});

console.log(`⚙️  Import en cours...`);
const { count, skipped } = insertMany(rows);

// Peupler le FTS
console.log(`🔍 Construction de l'index FTS5...`);
db.exec(`
  INSERT INTO medication_fts(rowid, nom, dci)
  SELECT id, nom, COALESCE(dci, '') FROM medication;
`);

// Métadonnées
const now = new Date().toISOString().slice(0, 10);
db.prepare(`INSERT OR REPLACE INTO medications_meta (key, value) VALUES (?, ?)`).run("imported_at", now);
db.prepare(`INSERT OR REPLACE INTO medications_meta (key, value) VALUES (?, ?)`).run("count", count.toString());
db.prepare(`INSERT OR REPLACE INTO medications_meta (key, value) VALUES (?, ?)`).run("source", path.basename(xlsPath));

db.close();

console.log(`✅ Terminé : ${count} médicaments importés (${skipped} lignes ignorées)`);
console.log(`   Fichier : ${outPath}`);
