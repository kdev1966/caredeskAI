# 04-UI-Secretary

Crée l'interface React pour l'environnement Secrétaire de CareDesk.

## Stack UI
- **Tailwind CSS** pour le styling.
- **Shadcn/ui** pour les composants (Button, Input, Table, Dialog, Select, Calendar, Toast, etc.).
- **Lucide React** pour les icônes.

## Layout principal
- **Sidebar gauche** (collapsible) avec les éléments de navigation :
  - Dashboard (icône Home)
  - Patients (icône Users)
  - Rendez-vous (icône Calendar)
  - Paiements (icône CreditCard)
- **Header** avec :
  - Nom de l'utilisateur connecté et rôle
  - Bouton de déconnexion
  - Indicateur de timer de session
- **Zone de contenu principale** à droite de la sidebar.
- La sidebar doit être dynamique selon le rôle (les éléments affichés dépendent des permissions).

## Pages

### Dashboard Secrétaire
- **Statistiques du jour** : nombre de RDV du jour, nombre de patients enregistrés, RDV en attente.
- **Liste des RDV du jour** : tableau avec heure, patient, médecin, statut. Clic → détail RDV.
- **Raccourcis rapides** : boutons "Nouveau Patient", "Nouveau RDV".

### Page Patients
- **Barre de recherche FTS5** en haut avec résultats en temps réel (debounce 300ms).
- **Tableau paginé** : ref_number, CIN, nom, prénom, téléphone, date de naissance, assurance, actions (voir, modifier, supprimer).
- **Bouton "Nouveau Patient"** → ouvre un formulaire dans un Dialog/Modal.
- **Formulaire patient** : tous les champs de la table patient + section allergies + section antécédents.
- Affichage d'un warning si doublon détecté à la création.

### Page Rendez-vous
- **Calendrier** avec switch vue journalière / hebdomadaire / mensuelle.
- **Panneau latéral** ou modal pour créer/modifier un RDV.
- **Formulaire RDV** : sélection patient (recherche autocomplete), sélection médecin, date, heure début/fin (pré-calculée selon type), type, notes.
- Affichage d'erreur claire si conflit horaire.

### Page Paiements
- **Tableau paginé** des paiements : date, patient, montant (TND), part CNAM, méthode, statut.
- **Filtres** : par date, par patient, par statut, par type (privé/CNAM).
- **Bouton "Nouveau Paiement"** → formulaire avec sélection patient + consultation. Si patient CNAM, afficher champs part patient / part CNAM.
- **Résumé financier** en haut : total du jour, total CNAM en attente.

## Composants réutilisables
- `SearchInput` : barre de recherche avec debounce et icône.
- `DataTable` : tableau paginé avec tri et actions.
- `PatientForm` : formulaire patient complet.
- `AppointmentForm` : formulaire RDV avec vérification de conflit.
- `PaymentForm` : formulaire de paiement.
- `ConfirmDialog` : dialog de confirmation pour les suppressions.
- `StatusBadge` : badge coloré pour les statuts.

## Responsive
- Optimisé pour écran PC standard (1366px+).
- Sidebar collapsible en icônes seulement sur écrans < 1024px.
- Les tableaux doivent scroller horizontalement si nécessaire sur petits écrans.

## Localisation Tunisie
- **Langue** : interface entièrement en français.
- **Dates** : format **JJ/MM/AAAA** partout (affichage et saisie).
- **Monnaie** : affichage en **TND** avec 3 décimales (ex: `35.000 TND`).
- **Formulaire patient** : champs CIN, nom arabe (optionnels), type d'assurance (Privé / CNAM Public / CNAM Privé), numéro CNAM.
- **Tableau patients** : afficher un badge CNAM si le patient est affilié.
- **Paiements** : distinguer part patient / part CNAM pour les patients affiliés.

## Notifications
- **Toast notifications** (via Shadcn/ui) pour les confirmations d'actions (patient créé, RDV annulé, etc.).
- Messages d'erreur clairs et en français.
