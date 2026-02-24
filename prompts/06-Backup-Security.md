# 06-Backup-Security

Ajoute au backend Rust de CareDesk un module de sauvegarde et de sécurité.

## Backup automatique

### Stratégie
- **Backup automatique** de la base SQLite toutes les 24h (au démarrage de l'app si le dernier backup date de > 24h).
- **Backup manuel** déclenché depuis l'UI (bouton dans les paramètres admin).
- Méthode : copie du fichier SQLite via `sqlite3_backup` API (backup online, pas de verrouillage).

### Rétention
- Conserver les **7 derniers backups** (rotation automatique).
- Les backups plus anciens sont supprimés automatiquement.
- Dossier de backup configurable (par défaut : `{app_data}/backups/`).

### Nommage
- Format : `caredesk_backup_YYYY-MM-DD_HHmmss.db`

## Restauration
- Commande Tauri `restore_backup(file_path)` :
  1. Vérifier l'intégrité du fichier (`PRAGMA integrity_check`).
  2. Créer un backup de sécurité de la base actuelle avant restauration.
  3. Remplacer la base active par le backup.
  4. Redémarrer les connexions.
- Interface admin avec liste des backups disponibles et bouton "Restaurer".

## Export / Import
- `export_database(destination_path)` → copie de la base vers un emplacement choisi par l'utilisateur (via dialog Tauri).
- `import_database(source_path)` → importer une base externe (avec vérification d'intégrité).

## Sécurité des données
- **Pas de SQLCipher** pour simplifier la compilation et le déploiement.
- Recommander le chiffrement au niveau OS (BitLocker sur Windows) dans la documentation utilisateur.
- Les mots de passe sont hashés via bcrypt (déjà couvert dans 01-Auth).
- Les tokens de session sont stockés en mémoire uniquement (pas de persistance).

## Audit Log
- Table `audit_log` (déjà définie dans le schéma 00).
- Enregistrer automatiquement les actions suivantes :
  - Connexion / Déconnexion
  - Création / Modification / Suppression de patient
  - Création / Modification / Annulation de rendez-vous
  - Création de consultation
  - Paiement enregistré
  - Backup effectué / Restauration effectuée
- Chaque entrée contient : `user_id`, `action`, `table_name`, `record_id`, `details` (JSON), `created_at`.

### Commandes Tauri
- `create_backup()` → backup manuel, retourne le chemin du fichier.
- `list_backups()` → liste des backups disponibles avec date et taille.
- `restore_backup(file_path)` → restauration avec vérification.
- `export_database(destination)` → export.
- `import_database(source)` → import.
- `get_audit_logs(filters)` → consultation des logs (filtrable par user, action, date).

### UI Admin (page Paramètres)
- Section "Sauvegardes" : liste des backups, boutons backup/restaurer/exporter/importer.
- Section "Journal d'audit" : tableau paginé et filtrable des logs.
- Section "Utilisateurs" : gestion CRUD des comptes (admin seulement).
