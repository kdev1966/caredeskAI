# 02-Module-Patients

Crée le module Patient pour le projet Tauri CareDesk.

## Fonctionnalités CRUD
- **Ajouter** un patient avec génération automatique du `ref_number` (format `PAT-YYYY-NNNN`).
- Champs spécifiques Tunisie : `cin` (CIN 8 chiffres, optionnel), `first_name_ar`/`last_name_ar` (nom arabe optionnel), `insurance_type` (private/cnam_public/cnam_private), `cnam_number`.
- **Modifier** les informations d'un patient.
- **Supprimer** (soft delete) — marque `deleted_at`, le patient n'apparaît plus dans les listes mais reste en base.
- **Restaurer** un patient supprimé (remettre `deleted_at` à NULL).

## Recherche
- Utiliser **FTS5** avec tokenizer **`unicode61`** pour recherche full-text sur : `first_name`, `last_name`, `first_name_ar`, `last_name_ar`, `phone`, `ref_number`, `cin`.
- La recherche doit supporter l'arabe et le français, et les fautes partielles (préfixe avec `*`).
- **Pagination** : résultats paginés par 20 éléments, avec navigation page précédente/suivante.

## Détection de doublons
- Avant la création, vérifier s'il existe un patient avec les mêmes `first_name` + `last_name` + `birth_date` ou le même `cin` (si renseigné).
- Si doublon potentiel trouvé, retourner un warning au frontend (pas un blocage, juste un avertissement à confirmer).

## Gestion des allergies et antécédents
- Commandes CRUD séparées pour `patient_allergy` et `patient_history`.
- Associées au patient par `patient_id`.

## Commandes Tauri
- `create_patient(data)` → retourne le patient créé avec son `ref_number`.
- `update_patient(id, data)` → retourne le patient mis à jour.
- `delete_patient(id)` → soft delete.
- `restore_patient(id)` → restauration.
- `get_patient(id)` → retourne patient + allergies + antécédents.
- `search_patients(query, page, per_page)` → recherche FTS5 paginée.
- `list_patients(page, per_page, include_deleted?)` → liste paginée.
- `check_duplicate(first_name, last_name, birth_date)` → retourne les doublons potentiels.
- CRUD pour `patient_allergy` : `add_allergy`, `update_allergy`, `remove_allergy`.
- CRUD pour `patient_history` : `add_history`, `update_history`, `remove_history`.

## Types TypeScript
- Générer les interfaces TypeScript correspondantes à chaque struct Rust.
- Fichier `src/types/patient.ts` avec : `Patient`, `PatientAllergy`, `PatientHistory`, `PatientSearchResult`, `PaginatedResponse<T>`.

## Audit
- Chaque création, modification et suppression de patient doit être enregistrée dans `audit_log`.
