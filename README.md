# CareDesk

Application de gestion de cabinet médical développée pour la Tunisie.
Construite avec **Tauri v2**, **React 19**, **TypeScript** et **SQLite**.

---

## Fonctionnalités

### Rôles utilisateurs
| Rôle | Accès |
|------|-------|
| **Administrateur** | Tableau de bord admin, Audit, Paramètres (cabinet + réseau + sauvegardes) |
| **Secrétaire** | Tableau de bord, Patients, Rendez-vous, Paiements |
| **Médecin** | Tableau de bord, Patients du jour, Consultations, Documents, Facturation |

### Modules
- **Patients** — Création, recherche full-text (arabe/français), historique médical, allergies, suppression douce
- **Rendez-vous** — Calendrier hebdomadaire, détection de conflits, tarification automatique, statuts (planifié, confirmé, présent, absent, annulé)
- **Consultations** — Saisie par le médecin, liée au dossier patient
- **Documents** — Ordonnances, certificats, prescriptions avec modèles réutilisables et export PDF
- **Paiements** — Suivi des honoraires, gestion CNAM, statistiques (encaissé jour/mois)
- **Sauvegardes** — Sauvegarde automatique quotidienne, rotation (7 fichiers max), export/import manuel
- **Audit** — Journal de toutes les actions sensibles (création, modification, suppression)
- **MultiPoste LAN** — Mode serveur/client pour utilisation sur réseau local (port 9876 par défaut)

---

## Stack technique

| Couche | Technologie |
|--------|-------------|
| Backend | Rust + Tauri v2 |
| Base de données | SQLite (WAL, FTS5 unicode61) |
| Frontend | React 19 + TypeScript + Vite 7 |
| UI | Tailwind CSS v4 + Lucide React |
| Routing | react-router-dom v7 |
| Serveur LAN | Actix-web 4 |
| Tests backend | Rust (cargo test) |
| Tests frontend | Vitest + React Testing Library |

---

## Prérequis

- [Node.js](https://nodejs.org/) >= 20
- [Rust](https://rustup.rs/) (stable)
- [Tauri v2 prerequisites](https://tauri.app/start/prerequisites/) (WebView2 sur Windows)

---

## Installation

```bash
# Cloner le dépôt
git clone https://github.com/kdev1966/caredesk.git
cd caredesk

# Installer les dépendances frontend
npm install
```

---

## Développement

```bash
npx tauri dev
```

L'application se lance avec rechargement automatique du frontend.
La base de données SQLite est créée automatiquement dans le répertoire de données de l'application.

---

## Build de production

```bash
npx tauri build
```

Génère un installateur natif dans `src-tauri/target/release/bundle/`.

---

## Tests

```bash
# Tests backend (Rust)
cd src-tauri
cargo test

# Tests frontend
npm run test

# Couverture
npm run test:coverage
```

Résultats actuels : **39 tests Rust** + **27 tests Vitest** — 0 échec.

---

## Compte administrateur par défaut

| Champ | Valeur |
|-------|--------|
| Identifiant | `admin` |
| Mot de passe | `CareDesk2026!` |

> Le changement de mot de passe est obligatoire à la première connexion.

---

## Structure du projet

```
caredesk/
├── src/                        # Frontend React
│   ├── components/             # Composants réutilisables
│   ├── pages/                  # Pages par rôle (admin, doctor, secretary)
│   ├── types/                  # Interfaces TypeScript
│   └── __tests__/              # Tests Vitest
├── src-tauri/                  # Backend Rust
│   ├── src/
│   │   ├── commands/           # Commandes Tauri (CRUD par module)
│   │   ├── models/             # Structs Rust + sérialisation
│   │   ├── db.rs               # Initialisation SQLite + migrations
│   │   ├── server.rs           # Serveur Actix-web (mode MultiPoste)
│   │   └── lib.rs              # Point d'entrée Tauri
│   └── Cargo.toml
├── package.json
└── vite.config.ts
```

---

## Mode MultiPoste LAN

Permet d'utiliser CareDesk sur plusieurs postes du même réseau local.

1. Sur le **poste serveur** : se connecter en tant qu'administrateur → Paramètres → Réseau → Mode Serveur → Démarrer
2. Sur les **postes clients** : Paramètres → Réseau → Mode Client → saisir l'IP du serveur → Tester la connexion

> La configuration réseau est réservée à l'administrateur.

---

## Licence

Usage privé — cabinet médical.
