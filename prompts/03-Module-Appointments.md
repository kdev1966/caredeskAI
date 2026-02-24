# 03-Module-Appointments

Crée le module Rendez-vous pour le projet Tauri CareDesk.

## Fonctionnalités
- **Création** de rendez-vous avec patient, médecin, date, heure de début, heure de fin et type.
- **Modification** d'un rendez-vous existant.
- **Annulation** (soft delete via `deleted_at`).
- **Changement de statut** : pending → confirmed → completed (ou cancelled / no_show).

## Types de rendez-vous
- `consultation` : consultation standard (durée par défaut 30 min).
- `control` : visite de contrôle (durée par défaut 15 min).
- `follow_up` : suivi (durée par défaut 20 min).
- `emergency` : urgence (durée par défaut 30 min).

## Gestion des conflits horaires
- **Vérification obligatoire** avant création/modification : aucun chevauchement pour le même médecin sur le même créneau.
- Vérifier que `start_time < end_time`.
- Vérifier que la date n'est pas dans le passé (sauf pour les admins).
- Retourner une erreur explicite si conflit détecté, avec les détails du RDV existant.

## Tarification
- À la création du RDV, pré-remplir le montant selon le type d'assurance du patient :
  - Patient **privé** : tarif `consultation_fee` depuis `cabinet_settings` (par défaut 25.000 TND).
  - Patient **CNAM** : tarif `cnam_consultation_fee` depuis `cabinet_settings` (par défaut 18.500 TND).
- Le montant reste modifiable manuellement.

## Filtres et requêtes
- Filtrer par **date** (jour précis ou plage de dates).
- Filtrer par **statut** (pending, confirmed, cancelled, completed, no_show).
- Filtrer par **médecin** (`doctor_id`).
- Filtrer par **patient** (`patient_id`).
- Filtrer par **type d'assurance** (private, cnam).
- Récupérer les RDV du jour pour un médecin donné (vue "patients du jour").

## Commandes Tauri
- `create_appointment(data)` → avec vérification de conflit.
- `update_appointment(id, data)` → avec re-vérification de conflit.
- `cancel_appointment(id)` → soft delete + changement statut.
- `update_appointment_status(id, status)` → changement de statut uniquement.
- `get_appointment(id)` → retourne RDV avec infos patient et médecin.
- `list_appointments(filters)` → liste filtrée et paginée.
- `get_daily_appointments(doctor_id, date)` → RDV du jour pour un médecin.
- `get_weekly_appointments(doctor_id, start_date)` → RDV de la semaine.
- `check_availability(doctor_id, date, start_time, end_time)` → vérifie disponibilité.

## Frontend React — Composant calendrier
- **Vue journalière** : grille horaire verticale (8h–18h) avec créneaux de 15 min.
- **Vue hebdomadaire** : 7 colonnes (lundi–dimanche) avec la même grille horaire.
- **Vue mensuelle** : grille classique avec indicateurs de RDV par jour.
- Code couleur par statut : pending (jaune), confirmed (bleu), completed (vert), cancelled (rouge), no_show (gris).
- Clic sur un créneau vide → formulaire de création pré-rempli avec date/heure.
- Clic sur un RDV existant → détail avec options modifier/annuler.

## Types TypeScript
- `Appointment`, `AppointmentFilters`, `AppointmentType`, `AppointmentStatus`.
- Fichier `src/types/appointment.ts`.

## Audit
- Chaque création, modification, annulation et changement de statut doit être enregistré dans `audit_log`.
