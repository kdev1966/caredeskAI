# 08-Tests-Validation

Crée les tests pour le projet CareDesk.

## Stack de tests
- **Backend Rust** : `cargo test` avec base SQLite en mémoire (`:memory:`).
- **Frontend React** : Vitest + React Testing Library.
- **Couverture cible** : 80% minimum sur le backend, 60% minimum sur le frontend.

## Tests unitaires Rust

### Module Auth
- `test_hash_password` : vérifier que bcrypt hash et vérifie correctement.
- `test_login_success` : login avec credentials valides → retourne token + user.
- `test_login_wrong_password` : login avec mauvais password → erreur.
- `test_login_inactive_user` : login avec user désactivé → erreur.
- `test_session_expiry` : vérifier qu'un token expiré retourne erreur.
- `test_change_password` : changement de mot de passe avec validation.

### Module Patients
- `test_create_patient` : création + vérification ref_number auto-généré.
- `test_update_patient` : modification + vérification updated_at.
- `test_soft_delete_patient` : suppression → deleted_at rempli, patient absent des listes.
- `test_restore_patient` : restauration → deleted_at NULL.
- `test_search_fts5` : recherche full-text sur nom, prénom, téléphone.
- `test_search_pagination` : vérifier la pagination des résultats.
- `test_duplicate_detection` : vérifier la détection de doublons.
- `test_patient_allergies_crud` : ajout, modification, suppression d'allergies.
- `test_patient_history_crud` : ajout, modification, suppression d'antécédents.

### Module Appointments
- `test_create_appointment` : création simple.
- `test_conflict_detection` : création de 2 RDV au même créneau → erreur.
- `test_overlap_detection` : RDV qui chevauche partiellement un autre → erreur.
- `test_cancel_appointment` : annulation + vérification soft delete.
- `test_status_transitions` : vérifier les transitions de statut valides.
- `test_daily_appointments` : récupérer les RDV du jour pour un médecin.
- `test_filter_by_status` : filtrer par statut.
- `test_filter_by_date_range` : filtrer par plage de dates.

### Module Consultations
- `test_create_consultation` : création liée à un RDV.
- `test_consultation_updates_appointment` : vérifier que le RDV passe en `completed`.
- `test_patient_consultation_history` : historique paginé d'un patient.

### Module Backup
- `test_create_backup` : backup → vérifier que le fichier existe.
- `test_backup_rotation` : vérifier que les anciens backups sont supprimés (max 7).
- `test_restore_backup` : restaurer un backup → vérifier l'intégrité.

### Module Audit
- `test_audit_log_creation` : vérifier qu'une action CRUD crée une entrée dans audit_log.
- `test_audit_log_filters` : filtrer les logs par user, action, date.

## Tests frontend React (Vitest + React Testing Library)

### Composants
- `LoginForm` : rendu, soumission, affichage erreur.
- `PatientForm` : rendu, validation des champs requis, soumission.
- `AppointmentForm` : rendu, sélection patient/médecin, affichage erreur conflit.
- `DataTable` : rendu avec données, pagination, tri.
- `SearchInput` : rendu, debounce, appel de callback.

### Pages
- `DashboardSecretary` : rendu, affichage des stats et RDV du jour.
- `DashboardDoctor` : rendu, affichage patients du jour.
- `PatientList` : recherche, pagination, navigation vers fiche.
- `AppointmentCalendar` : switch de vue, affichage des RDV.

### Auth & Navigation
- `AuthGuard` : redirection si non connecté.
- `RoleGuard` : redirection si mauvais rôle.
- `SessionTimeout` : déconnexion après inactivité.

## Vérification d'intégrité FTS5
- Test dédié : `test_fts5_integrity` → `INSERT INTO patients_fts(patients_fts) VALUES('integrity-check')`.
- Commande Tauri `check_fts5_integrity()` pour vérification manuelle.

## Guide de lancement des tests
- Documenter dans un fichier `TESTING.md` à la racine :
  - `cargo test` pour lancer les tests Rust.
  - `npm run test` pour lancer les tests frontend.
  - `npm run test:coverage` pour le rapport de couverture.
  - Procédure de vérification FTS5.
