# 05-UI-Doctor

Crée l'interface React pour l'environnement Médecin de CareDesk.

## Layout
- Même structure de layout que la secrétaire (sidebar + header + contenu).
- **Sidebar médecin** avec :
  - Dashboard (icône Home)
  - Patients du jour (icône ClipboardList)
  - Consultations (icône Stethoscope)
  - Documents (icône FileText)

## Pages

### Dashboard Médecin
- **Patients du jour** : liste des RDV confirmés du jour avec nom patient, heure, type de RDV, statut.
- **Statistiques** : nombre de consultations du jour, de la semaine, du mois.
- Clic sur un patient → ouvre la fiche patient complète.

### Fiche Patient (vue médecin)
- **En-tête** : ref_number, CIN, nom complet (+ nom arabe si renseigné), âge (calculé depuis birth_date), genre, groupe sanguin, badge assurance (Privé/CNAM).
- **Onglet Informations** : coordonnées, allergies (avec badge de sévérité), antécédents médicaux.
- **Onglet Consultations** : timeline/historique de toutes les consultations passées (date, diagnostic, prescription) triées par date décroissante.
- **Onglet Documents** : liste des documents associés (ordonnances, certificats, résultats) avec téléchargement.
- **Bouton "Nouvelle Consultation"** : ouvre le formulaire de consultation.

### Formulaire de Consultation
- Champs : diagnostic (textarea), prescription (textarea), notes (textarea).
- **Association automatique** au RDV du jour si existant.
- **Bouton "Générer Ordonnance PDF"** après sauvegarde.
- **Bouton "Marquer RDV comme terminé"** → passe le statut du RDV à `completed`.

### Génération PDF Ordonnance
- Utiliser la crate `printpdf` ou `genpdf` côté Rust.
- **Template ordonnance tunisienne** avec :
  - **En-tête gauche** : nom du cabinet, adresse, téléphone, gouvernorat.
  - **En-tête droit** : logo du cabinet (si configuré).
  - **Infos médecin** : Dr. [nom complet], [spécialité], N° Ordre des Médecins de Tunisie : [numéro].
  - **Infos patient** : nom, prénom, âge, ref_number. Si patient CNAM : afficher le numéro CNAM.
  - **Corps** : prescription avec mise en forme (médicaments en DCI ou nom commercial, posologie, durée).
  - **Pied de page** : date au format JJ/MM/AAAA, zone signature, cachet du médecin.
- Les données du médecin et cabinet sont lues depuis la table `cabinet_settings`.
- Le PDF est sauvegardé dans un dossier `documents/` et référencé dans la table `document`.
- Possibilité d'imprimer directement ou de sauvegarder.

### Modèles de prescription
- Table optionnelle `prescription_template` (id, name, content, doctor_id, created_at).
- Le médecin peut sauvegarder des prescriptions fréquentes comme modèles.
- Lors de la rédaction, un dropdown permet de charger un modèle existant.

## Commandes Tauri supplémentaires
- `create_consultation(data)` → crée la consultation et met à jour le statut du RDV.
- `get_patient_consultations(patient_id, page, per_page)` → historique paginé.
- `generate_prescription_pdf(consultation_id)` → génère et retourne le chemin du PDF.
- `list_prescription_templates(doctor_id)` → liste des modèles.
- `save_prescription_template(data)` → sauvegarde un modèle.
- `get_cabinet_settings()` → récupérer les paramètres du cabinet pour le PDF.
- `update_cabinet_settings(data)` → modifier les paramètres du cabinet (admin/doctor).

## Types TypeScript
- `Consultation`, `Document`, `PrescriptionTemplate`.
- Fichier `src/types/consultation.ts` et `src/types/document.ts`.
