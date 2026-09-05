-- CareDesk - Migration initiale
-- Gestion de cabinet médical (Tunisie)

PRAGMA journal_mode = WAL;
PRAGMA foreign_keys = ON;

-- Utilisateurs (admin, secrétaire, médecin)
CREATE TABLE IF NOT EXISTS user (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    username TEXT NOT NULL UNIQUE,
    password_hash TEXT NOT NULL,
    full_name TEXT NOT NULL,
    role TEXT NOT NULL CHECK(role IN ('admin', 'secretary', 'doctor')),
    is_active INTEGER NOT NULL DEFAULT 1,
    created_at TEXT NOT NULL DEFAULT (datetime('now')),
    updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

-- Patients
CREATE TABLE IF NOT EXISTS patient (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    ref_number TEXT NOT NULL UNIQUE,
    cin TEXT UNIQUE,
    first_name TEXT NOT NULL,
    last_name TEXT NOT NULL,
    first_name_ar TEXT,
    last_name_ar TEXT,
    birth_date TEXT,
    gender TEXT CHECK(gender IN ('M', 'F')),
    phone TEXT,
    email TEXT,
    address TEXT,
    blood_type TEXT,
    insurance_type TEXT DEFAULT 'private' CHECK(insurance_type IN ('private', 'cnam_public', 'cnam_famille', 'cnam_remboursement')),
    cnam_number TEXT,
    created_at TEXT NOT NULL DEFAULT (datetime('now')),
    updated_at TEXT NOT NULL DEFAULT (datetime('now')),
    deleted_at TEXT
);

-- Allergies patients
CREATE TABLE IF NOT EXISTS patient_allergy (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    patient_id INTEGER NOT NULL REFERENCES patient(id),
    allergy TEXT NOT NULL,
    severity TEXT CHECK(severity IN ('low', 'medium', 'high')),
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

-- Antécédents médicaux
CREATE TABLE IF NOT EXISTS patient_history (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    patient_id INTEGER NOT NULL REFERENCES patient(id),
    condition TEXT NOT NULL,
    diagnosed_date TEXT,
    notes TEXT,
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

-- Rendez-vous
CREATE TABLE IF NOT EXISTS appointment (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    patient_id INTEGER NOT NULL REFERENCES patient(id),
    doctor_id INTEGER NOT NULL REFERENCES user(id),
    date TEXT NOT NULL,
    start_time TEXT NOT NULL,
    end_time TEXT NOT NULL,
    type TEXT NOT NULL DEFAULT 'consultation' CHECK(type IN ('consultation', 'control', 'follow_up', 'emergency')),
    status TEXT NOT NULL DEFAULT 'pending' CHECK(status IN ('pending', 'confirmed', 'arrived', 'in_progress', 'cancelled', 'completed', 'no_show')),
    fee REAL DEFAULT 0.0,
    reason TEXT,
    notes TEXT,
    arrived_at TEXT,
    created_at TEXT NOT NULL DEFAULT (datetime('now')),
    updated_at TEXT NOT NULL DEFAULT (datetime('now')),
    deleted_at TEXT
);

-- Index unique pour empêcher les conflits horaires
CREATE UNIQUE INDEX IF NOT EXISTS idx_appointment_conflict
    ON appointment(doctor_id, date, start_time)
    WHERE deleted_at IS NULL AND status != 'cancelled';

-- Consultations
CREATE TABLE IF NOT EXISTS consultation (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    patient_id INTEGER NOT NULL REFERENCES patient(id),
    doctor_id INTEGER NOT NULL REFERENCES user(id),
    appointment_id INTEGER REFERENCES appointment(id),
    diagnosis TEXT,
    -- Code de nomenclature validé par le médecin. Nullable et le restera : un
    -- diagnostic n'a pas à être codé pour être valable, et coder de force
    -- produirait des données fausses plutôt qu'absentes.
    code_diagnostic TEXT,
    prescription TEXT,
    notes TEXT,
    created_at TEXT NOT NULL DEFAULT (datetime('now')),
    updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

-- Documents (ordonnances, certificats, etc.)
CREATE TABLE IF NOT EXISTS document (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    patient_id INTEGER NOT NULL REFERENCES patient(id),
    consultation_id INTEGER REFERENCES consultation(id),
    type TEXT NOT NULL CHECK(type IN ('prescription', 'certificate', 'lab_result', 'report', 'other')),
    file_name TEXT NOT NULL,
    file_path TEXT NOT NULL,
    created_by INTEGER NOT NULL REFERENCES user(id),
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

-- Paiements (montants en TND - 3 décimales)
CREATE TABLE IF NOT EXISTS payment (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    patient_id INTEGER NOT NULL REFERENCES patient(id),
    consultation_id INTEGER REFERENCES consultation(id),
    appointment_id INTEGER REFERENCES appointment(id),
    amount REAL NOT NULL,
    method TEXT NOT NULL DEFAULT 'cash' CHECK(method IN ('cash', 'card', 'check', 'transfer')),
    is_cnam INTEGER NOT NULL DEFAULT 0,
    cnam_amount REAL DEFAULT 0,
    status TEXT NOT NULL DEFAULT 'paid' CHECK(status IN ('paid', 'pending', 'cancelled')),
    notes TEXT,
    paid_at TEXT NOT NULL DEFAULT (datetime('now')),
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

-- Journal d'audit
CREATE TABLE IF NOT EXISTS audit_log (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id INTEGER REFERENCES user(id),
    action TEXT NOT NULL,
    table_name TEXT NOT NULL,
    record_id INTEGER,
    details TEXT,
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

-- Paramètres du cabinet (singleton)
CREATE TABLE IF NOT EXISTS cabinet_settings (
    id INTEGER PRIMARY KEY DEFAULT 1 CHECK(id = 1),
    cabinet_name TEXT NOT NULL DEFAULT 'Cabinet Médical',
    address TEXT,
    phone TEXT,
    doctor_name TEXT,
    doctor_specialty TEXT,
    doctor_order_number TEXT,
    logo_path TEXT,
    consultation_fee REAL DEFAULT 25.000,
    -- Tarifs CNAM officiels (source : CNAM Tunisie, tarifs conventionnels 2025)
    cnam_generaliste_fee REAL DEFAULT 30.000,
    cnam_specialiste_fee REAL DEFAULT 45.000,
    cnam_ticket_generaliste REAL DEFAULT 9.000,
    cnam_ticket_specialiste REAL DEFAULT 13.500,
    created_at TEXT NOT NULL DEFAULT (datetime('now')),
    updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

-- Insérer les paramètres par défaut
INSERT OR IGNORE INTO cabinet_settings (id) VALUES (1);

-- FTS5 pour recherche full-text patients (arabe + français)
CREATE VIRTUAL TABLE IF NOT EXISTS patient_fts USING fts5(
    first_name,
    last_name,
    first_name_ar,
    last_name_ar,
    phone,
    ref_number,
    cin,
    content='patient',
    content_rowid='id',
    tokenize='unicode61'
);

-- Triggers pour maintenir l'index FTS5 synchronisé
CREATE TRIGGER IF NOT EXISTS patient_fts_insert AFTER INSERT ON patient BEGIN
    INSERT INTO patient_fts(rowid, first_name, last_name, first_name_ar, last_name_ar, phone, ref_number, cin)
    VALUES (NEW.id, NEW.first_name, NEW.last_name, NEW.first_name_ar, NEW.last_name_ar, NEW.phone, NEW.ref_number, NEW.cin);
END;

CREATE TRIGGER IF NOT EXISTS patient_fts_update AFTER UPDATE ON patient BEGIN
    INSERT INTO patient_fts(patient_fts, rowid, first_name, last_name, first_name_ar, last_name_ar, phone, ref_number, cin)
    VALUES ('delete', OLD.id, OLD.first_name, OLD.last_name, OLD.first_name_ar, OLD.last_name_ar, OLD.phone, OLD.ref_number, OLD.cin);
    INSERT INTO patient_fts(rowid, first_name, last_name, first_name_ar, last_name_ar, phone, ref_number, cin)
    VALUES (NEW.id, NEW.first_name, NEW.last_name, NEW.first_name_ar, NEW.last_name_ar, NEW.phone, NEW.ref_number, NEW.cin);
END;

CREATE TRIGGER IF NOT EXISTS patient_fts_delete AFTER DELETE ON patient BEGIN
    INSERT INTO patient_fts(patient_fts, rowid, first_name, last_name, first_name_ar, last_name_ar, phone, ref_number, cin)
    VALUES ('delete', OLD.id, OLD.first_name, OLD.last_name, OLD.first_name_ar, OLD.last_name_ar, OLD.phone, OLD.ref_number, OLD.cin);
END;

-- FTS5 pour recherche full-text dans l'historique des consultations.
-- diagnosis et notes sont les deux seuls champs en texte libre de la table.
CREATE VIRTUAL TABLE IF NOT EXISTS consultation_fts USING fts5(
    diagnosis,
    notes,
    content='consultation',
    content_rowid='id',
    tokenize='unicode61'
);

CREATE TRIGGER IF NOT EXISTS consultation_fts_insert AFTER INSERT ON consultation BEGIN
    INSERT INTO consultation_fts(rowid, diagnosis, notes)
    VALUES (NEW.id, NEW.diagnosis, NEW.notes);
END;

CREATE TRIGGER IF NOT EXISTS consultation_fts_update AFTER UPDATE ON consultation BEGIN
    INSERT INTO consultation_fts(consultation_fts, rowid, diagnosis, notes)
    VALUES ('delete', OLD.id, OLD.diagnosis, OLD.notes);
    INSERT INTO consultation_fts(rowid, diagnosis, notes)
    VALUES (NEW.id, NEW.diagnosis, NEW.notes);
END;

CREATE TRIGGER IF NOT EXISTS consultation_fts_delete AFTER DELETE ON consultation BEGIN
    INSERT INTO consultation_fts(consultation_fts, rowid, diagnosis, notes)
    VALUES ('delete', OLD.id, OLD.diagnosis, OLD.notes);
END;

-- ── Nomenclature de diagnostic ──────────────────────────────────────────────
-- Table VOLONTAIREMENT NEUTRE : elle ne présuppose aucune classification.
--
-- Le produit retient la CISP-2 — Classification Internationale des Soins
-- Primaires, licence LOv2 — parce qu'elle est écrite dans le vocabulaire de la
-- consultation et non dans celui de la facturation hospitalière : elle a une
-- rubrique « Angine aiguë » là où la CIM-10 dit « amygdalite » et la CIM-11
-- « angine de poitrine ». Mais rien ici ne l'impose : la colonne `nomenclature`
-- permet à un cabinet d'en charger une autre.
--
-- La table est livrée VIDE. Aucun code médical n'est écrit en dur dans le
-- schéma : une nomenclature saisie à la main serait une source d'erreurs dans
-- des dossiers patients.
CREATE TABLE IF NOT EXISTS diagnostic_code (
    code        TEXT PRIMARY KEY,
    -- Nomenclature d'origine, p. ex. « CISP-2 ». Sans elle, deux imports
    -- successifs produiraient un mélange indétectable.
    nomenclature TEXT NOT NULL DEFAULT '',
    -- Code CIM-10 correspondant, quand la nomenclature fournit l'alignement.
    -- La CISP-2 en donne 9 918, ce qui permet de produire un code CIM-10 sans
    -- jamais dépendre d'une classification sous licence restrictive.
    code_cim10  TEXT,
    libelle     TEXT NOT NULL,
    -- Forme normalisée du libellé : c'est ELLE qui est indexée.
    -- `remove_diacritics` du tokenizer traite les accents, mais pas les
    -- ligatures : « œsophagite » resterait introuvable pour qui tape
    -- « oesophagite ». La normalisation est faite en Rust, des deux côtés —
    -- à l'insertion et à la requête — pour que l'index et la recherche
    -- parlent la même langue.
    libelle_norm TEXT NOT NULL,
    chapitre    TEXT
);

-- Provenance de la classification chargée, sur le modèle de medications_meta.
-- Sans cette trace, personne ne peut dire quelle version d'une nomenclature
-- médicale a produit un codage archivé.
CREATE TABLE IF NOT EXISTS nomenclature_meta (
    key   TEXT PRIMARY KEY,
    value TEXT NOT NULL
);

-- Index plein texte sur les libellés.
--
-- `remove_diacritics 2` est un choix délibéré, différent de patient_fts : les
-- libellés médicaux français sont saturés d'accents — « aiguë », « œsophagite »,
-- « diphtérique » — et un médecin qui tape « aigue » ou « oesophagite » entre
-- deux patients doit trouver. Le niveau 2 traite aussi les caractères hors
-- latin-1, contrairement au niveau 1.
CREATE VIRTUAL TABLE IF NOT EXISTS diagnostic_code_fts USING fts5(
    code,
    libelle_norm,
    content='diagnostic_code',
    content_rowid='rowid',
    tokenize='unicode61 remove_diacritics 2'
);

CREATE TRIGGER IF NOT EXISTS diagnostic_code_fts_insert AFTER INSERT ON diagnostic_code BEGIN
    INSERT INTO diagnostic_code_fts(rowid, code, libelle_norm) VALUES (NEW.rowid, NEW.code, NEW.libelle_norm);
END;

CREATE TRIGGER IF NOT EXISTS diagnostic_code_fts_update AFTER UPDATE ON diagnostic_code BEGIN
    INSERT INTO diagnostic_code_fts(diagnostic_code_fts, rowid, code, libelle_norm) VALUES ('delete', OLD.rowid, OLD.code, OLD.libelle_norm);
    INSERT INTO diagnostic_code_fts(rowid, code, libelle_norm) VALUES (NEW.rowid, NEW.code, NEW.libelle_norm);
END;

CREATE TRIGGER IF NOT EXISTS diagnostic_code_fts_delete AFTER DELETE ON diagnostic_code BEGIN
    INSERT INTO diagnostic_code_fts(diagnostic_code_fts, rowid, code, libelle_norm) VALUES ('delete', OLD.rowid, OLD.code, OLD.libelle_norm);
END;

-- Modèles de prescription
CREATE TABLE IF NOT EXISTS prescription_template (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT NOT NULL,
    content TEXT NOT NULL,
    doctor_id INTEGER NOT NULL REFERENCES user(id),
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

-- Motifs de consultation prédéfinis
CREATE TABLE IF NOT EXISTS appointment_reason (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    label TEXT NOT NULL UNIQUE,
    sort_order INTEGER NOT NULL DEFAULT 0
);

INSERT OR IGNORE INTO appointment_reason (label, sort_order) VALUES
    ('Première consultation', 1),
    ('Consultation de suivi', 2),
    ('Contrôle', 3),
    ('Renouvellement ordonnance', 4),
    ('Certificat médical', 5),
    ('Urgence', 6);

-- Plages horaires par médecin
CREATE TABLE IF NOT EXISTS doctor_schedule (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    doctor_id INTEGER NOT NULL REFERENCES user(id),
    day_of_week INTEGER NOT NULL CHECK(day_of_week BETWEEN 0 AND 6),
    start_time TEXT NOT NULL,
    end_time TEXT NOT NULL,
    is_working INTEGER NOT NULL DEFAULT 1,
    UNIQUE(doctor_id, day_of_week)
);

-- Absences / congés médecin
CREATE TABLE IF NOT EXISTS doctor_absence (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    doctor_id INTEGER NOT NULL REFERENCES user(id),
    date_from TEXT NOT NULL,
    date_to TEXT NOT NULL,
    reason TEXT
);
