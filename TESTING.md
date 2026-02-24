# CareDesk — Guide de Tests

## Stack

| Couche | Outil | Commande |
|--------|-------|---------|
| Backend Rust | `cargo test` (SQLite in-memory) | `cargo test` |
| Frontend React | Vitest + React Testing Library | `npm run test` |
| Couverture frontend | `@vitest/coverage-v8` | `npm run test:coverage` |

---

## Lancer les tests

### Backend Rust

```bash
cd src-tauri
cargo test
```

Résultat attendu : **39 tests** — 0 échec.

```
running 39 tests
test commands::appointment::tests::... ok
...
test result: ok. 39 passed; 0 failed; 0 ignored
```

Pour un module spécifique :

```bash
cargo test commands::auth
cargo test commands::patient
cargo test commands::appointment
cargo test commands::consultation
cargo test commands::backup
cargo test commands::audit
```

### Frontend React

```bash
# Lancer une fois (CI)
npm run test

# Mode watch (développement)
npm run test:watch

# Rapport de couverture HTML
npm run test:coverage
# → Ouvrir coverage/index.html dans un navigateur
```

Résultat attendu : **27 tests** dans 6 fichiers — 0 échec.

---

## Architecture des tests

### Tests Rust (39 tests)

Les tests sont écrits en modules `#[cfg(test)]` inline dans chaque fichier de commande. Ils utilisent une base SQLite in-memory initialisée avec les migrations réelles.

Helper partagé : `src-tauri/src/db.rs` → `pub(crate) fn make_test_db()`

| Module | Fichier | Tests |
|--------|---------|-------|
| Auth | `commands/auth.rs` | `test_hash_password`, `test_validate_password_*`, `test_login_*`, `test_session_expiry`, `test_change_password_validation` |
| Patients | `commands/patient.rs` | `test_generate_ref_number`, `test_soft_delete_patient`, `test_restore_patient`, `test_search_fts5`, `test_search_pagination`, `test_duplicate_detection_*`, `test_patient_allergies_crud`, `test_patient_history_crud`, `test_fts5_integrity` |
| Rendez-vous | `commands/appointment.rs` | `test_create_appointment`, `test_conflict_detection`, `test_overlap_detection`, `test_no_overlap_adjacent_times`, `test_cancel_appointment`, `test_status_transitions`, `test_daily_appointments`, `test_filter_by_status`, `test_filter_by_date_range` |
| Consultations | `commands/consultation.rs` | `test_create_consultation`, `test_consultation_updates_appointment`, `test_patient_consultation_history` |
| Backup | `commands/backup.rs` | `test_create_backup`, `test_backup_rotation`, `test_restore_backup_integrity` |
| Audit | `commands/audit.rs` | `test_audit_log_creation`, `test_audit_log_filters_by_action`, `test_audit_log_filters_by_table`, `test_audit_log_null_filter_returns_all` |

### Tests Frontend (27 tests)

Les tests utilisent Vitest + React Testing Library avec jsdom. L'API Tauri (`@tauri-apps/api/core`) est mockée globalement dans `src/test/setup.ts`.

| Fichier de test | Composant testé | Tests |
|----------------|-----------------|-------|
| `Login.test.tsx` | Page de connexion | Rendu, soumission, erreur, état chargement, champs vides |
| `AuthContext.test.tsx` | Context d'authentification | État initial, login, mustChangePassword, logout |
| `Pagination.test.tsx` | Composant Pagination | Cas page unique, indicateur, désactivation prev/next, callbacks |
| `StatusBadge.test.tsx` | Composant StatusBadge | Labels pour chaque statut, statut inconnu |
| `DoctorDashboard.test.tsx` | Tableau de bord médecin | Titre, liste vide, cartes de stats |
| `SecretaryDashboard.test.tsx` | Tableau de bord secrétaire | Titre, liste vide, cartes de stats |

---

## Vérification de l'intégrité FTS5

Le test `test_fts5_integrity` dans `commands/patient.rs` vérifie que l'index FTS5 est intact :

```rust
conn.execute("INSERT INTO patient_fts(patient_fts) VALUES('integrity-check')", [])
```

En cas d'erreur, cela indique une corruption de l'index. Régénérer avec :

```sql
INSERT INTO patient_fts(patient_fts) VALUES('rebuild');
```

---

## Environnement CI

Variables d'environnement nécessaires : aucune (base SQLite in-memory pour les tests Rust, jsdom pour le frontend).

```bash
# Commande CI complète
cd src-tauri && cargo test && cd .. && npm run test
```
