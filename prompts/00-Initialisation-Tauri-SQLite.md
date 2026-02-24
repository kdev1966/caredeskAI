# 00-Initialisation-Tauri-SQLite

Génère un projet Tauri v2 avec frontend React (TypeScript) et backend Rust pour une application de gestion de cabinet médical nommée **CareDesk**.

## Contexte
- Application destinée aux **cabinets médicaux en Tunisie**.
- Langue de l'interface : **français**.
- Monnaie : **Dinar Tunisien (TND)** — 3 décimales (ex: 35.000 TND).
- Support des noms en **arabe et français** (UTF-8, direction LTR par défaut).
- Système d'assurance : **CNAM** (Caisse Nationale d'Assurance Maladie) pour les patients affiliés.

## Stack technique
- **Backend** : Rust + Tauri v2 + SQLite (via `rusqlite` avec WAL mode activé)
- **Frontend** : React 18 + TypeScript + Tailwind CSS + Shadcn/ui
- **Build** : Vite

## Schéma de base de données SQLite

Configure une base SQLite locale avec les tables suivantes :

### Table `user`
| Colonne | Type | Contraintes |
|---------|------|-------------|
| id | INTEGER | PRIMARY KEY AUTOINCREMENT |
| username | TEXT | NOT NULL UNIQUE |
| password_hash | TEXT | NOT NULL |
| full_name | TEXT | NOT NULL |
| role | TEXT | NOT NULL CHECK(role IN ('admin','secretary','doctor')) |
| is_active | INTEGER | NOT NULL DEFAULT 1 |
| created_at | TEXT | NOT NULL DEFAULT (datetime('now')) |
| updated_at | TEXT | NOT NULL DEFAULT (datetime('now')) |

### Table `patient`
| Colonne | Type | Contraintes |
|---------|------|-------------|
| id | INTEGER | PRIMARY KEY AUTOINCREMENT |
| ref_number | TEXT | NOT NULL UNIQUE — format PAT-YYYY-NNNN auto-généré |
| cin | TEXT | UNIQUE — Carte d'Identité Nationale (8 chiffres), optionnel (enfants/étrangers) |
| first_name | TEXT | NOT NULL |
| last_name | TEXT | NOT NULL |
| first_name_ar | TEXT | — Prénom en arabe (optionnel) |
| last_name_ar | TEXT | — Nom en arabe (optionnel) |
| birth_date | TEXT | |
| gender | TEXT | CHECK(gender IN ('M','F')) |
| phone | TEXT | |
| email | TEXT | |
| address | TEXT | |
| blood_type | TEXT | |
| insurance_type | TEXT | DEFAULT 'private' CHECK(insurance_type IN ('private','cnam_public','cnam_private')) |
| cnam_number | TEXT | — Numéro d'affilié CNAM (si applicable) |
| created_at | TEXT | NOT NULL DEFAULT (datetime('now')) |
| updated_at | TEXT | NOT NULL DEFAULT (datetime('now')) |
| deleted_at | TEXT | NULL — soft delete |

### Table `patient_allergy`
| Colonne | Type | Contraintes |
|---------|------|-------------|
| id | INTEGER | PRIMARY KEY AUTOINCREMENT |
| patient_id | INTEGER | NOT NULL REFERENCES patient(id) |
| allergy | TEXT | NOT NULL |
| severity | TEXT | CHECK(severity IN ('low','medium','high')) |
| created_at | TEXT | NOT NULL DEFAULT (datetime('now')) |

### Table `patient_history`
| Colonne | Type | Contraintes |
|---------|------|-------------|
| id | INTEGER | PRIMARY KEY AUTOINCREMENT |
| patient_id | INTEGER | NOT NULL REFERENCES patient(id) |
| condition | TEXT | NOT NULL |
| diagnosed_date | TEXT | |
| notes | TEXT | |
| created_at | TEXT | NOT NULL DEFAULT (datetime('now')) |

### Table `appointment`
| Colonne | Type | Contraintes |
|---------|------|-------------|
| id | INTEGER | PRIMARY KEY AUTOINCREMENT |
| patient_id | INTEGER | NOT NULL REFERENCES patient(id) |
| doctor_id | INTEGER | NOT NULL REFERENCES user(id) |
| date | TEXT | NOT NULL |
| start_time | TEXT | NOT NULL |
| end_time | TEXT | NOT NULL |
| type | TEXT | NOT NULL DEFAULT 'consultation' CHECK(type IN ('consultation','control','follow_up','emergency')) |
| status | TEXT | NOT NULL DEFAULT 'pending' CHECK(status IN ('pending','confirmed','cancelled','completed','no_show')) |
| notes | TEXT | |
| created_at | TEXT | NOT NULL DEFAULT (datetime('now')) |
| updated_at | TEXT | NOT NULL DEFAULT (datetime('now')) |
| deleted_at | TEXT | NULL — soft delete |

Ajouter un **index UNIQUE** sur `(doctor_id, date, start_time)` pour empêcher les conflits horaires.

### Table `consultation`
| Colonne | Type | Contraintes |
|---------|------|-------------|
| id | INTEGER | PRIMARY KEY AUTOINCREMENT |
| patient_id | INTEGER | NOT NULL REFERENCES patient(id) |
| doctor_id | INTEGER | NOT NULL REFERENCES user(id) |
| appointment_id | INTEGER | REFERENCES appointment(id) |
| diagnosis | TEXT | |
| prescription | TEXT | |
| notes | TEXT | |
| created_at | TEXT | NOT NULL DEFAULT (datetime('now')) |
| updated_at | TEXT | NOT NULL DEFAULT (datetime('now')) |

### Table `document`
| Colonne | Type | Contraintes |
|---------|------|-------------|
| id | INTEGER | PRIMARY KEY AUTOINCREMENT |
| patient_id | INTEGER | NOT NULL REFERENCES patient(id) |
| consultation_id | INTEGER | REFERENCES consultation(id) |
| type | TEXT | NOT NULL CHECK(type IN ('prescription','certificate','lab_result','report','other')) |
| file_name | TEXT | NOT NULL |
| file_path | TEXT | NOT NULL |
| created_by | INTEGER | NOT NULL REFERENCES user(id) |
| created_at | TEXT | NOT NULL DEFAULT (datetime('now')) |

### Table `payment`
| Colonne | Type | Contraintes |
|---------|------|-------------|
| id | INTEGER | PRIMARY KEY AUTOINCREMENT |
| patient_id | INTEGER | NOT NULL REFERENCES patient(id) |
| consultation_id | INTEGER | REFERENCES consultation(id) |
| amount | REAL | NOT NULL — en TND (3 décimales) |
| method | TEXT | NOT NULL DEFAULT 'cash' CHECK(method IN ('cash','card','check','transfer')) |
| is_cnam | INTEGER | NOT NULL DEFAULT 0 — 1 si prise en charge CNAM |
| cnam_amount | REAL | DEFAULT 0 — part CNAM remboursée |
| status | TEXT | NOT NULL DEFAULT 'paid' CHECK(status IN ('paid','pending','cancelled')) |
| notes | TEXT | |
| paid_at | TEXT | NOT NULL DEFAULT (datetime('now')) |
| created_at | TEXT | NOT NULL DEFAULT (datetime('now')) |

### Table `audit_log`
| Colonne | Type | Contraintes |
|---------|------|-------------|
| id | INTEGER | PRIMARY KEY AUTOINCREMENT |
| user_id | INTEGER | REFERENCES user(id) |
| action | TEXT | NOT NULL |
| table_name | TEXT | NOT NULL |
| record_id | INTEGER | |
| details | TEXT | — JSON des changements |
| created_at | TEXT | NOT NULL DEFAULT (datetime('now')) |

### Table `cabinet_settings`
| Colonne | Type | Contraintes |
|---------|------|-------------|
| id | INTEGER | PRIMARY KEY DEFAULT 1 CHECK(id = 1) — singleton |
| cabinet_name | TEXT | NOT NULL DEFAULT 'Cabinet Médical' |
| address | TEXT | |
| phone | TEXT | |
| doctor_name | TEXT | |
| doctor_specialty | TEXT | |
| doctor_order_number | TEXT | — Numéro d'inscription à l'Ordre des Médecins de Tunisie |
| logo_path | TEXT | |
| consultation_fee | REAL | DEFAULT 25.000 — tarif consultation standard en TND |
| cnam_consultation_fee | REAL | DEFAULT 18.500 — tarif convention CNAM |
| created_at | TEXT | NOT NULL DEFAULT (datetime('now')) |
| updated_at | TEXT | NOT NULL DEFAULT (datetime('now')) |

## Instructions
- Activer le mode WAL pour de meilleures performances en lecture concurrente.
- Activer les foreign keys (`PRAGMA foreign_keys = ON`).
- Configurer FTS5 avec le tokenizer **`unicode61`** pour supporter correctement l'arabe et le français.
- Préparer les modèles Rust (structs + serde) pour chaque table.
- Préparer les commandes Tauri pour CRUD basique sur chaque table.
- Créer un fichier de migration SQL initial (`migrations/001_init.sql`).
- Ne pas générer l'UI à cette étape.
