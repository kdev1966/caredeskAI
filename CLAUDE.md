# CareDesk

Medical office management desktop app for Tunisia (Lite + Pro editions).

## Tech Stack

- **Backend**: Tauri v2 + Rust (rusqlite SQLite with WAL mode, FTS5, bcrypt auth)
- **Frontend**: React 19 + TypeScript + Vite 7 + Tailwind CSS v4 + Lucide React
- **LAN Server** (Pro only): Actix-web, reqwest, local-ip-address (behind `pro` cargo feature)
- **Testing**: `cargo test` (39 tests) + Vitest (27 tests)

## Dev Commands

```bash
# Run the app (Lite edition)
npx tauri dev

# Run the app (Pro edition with LAN features)
cross-env VITE_EDITION=pro npx tauri dev --features pro --config src-tauri/tauri.pro.conf.json

# Build for production
npx tauri build                    # Lite
cross-env VITE_EDITION=pro npx tauri build --features pro --config src-tauri/tauri.pro.conf.json  # Pro

# Frontend tests
npm run test           # vitest run
npm run test:watch     # vitest (watch mode)
npm run test:coverage  # vitest with v8 coverage

# Backend tests (Lite — ne compile PAS les modules Pro)
cargo test -p caredesk

# Backend tests (Pro — consultations, documents, prescriptions, réseau)
cargo test -p caredesk --features pro

# Moteur d'inférence (sidecar)
cargo test -p caredesk-infer

# Type check
npx tsc -b

# Lint
npm run lint
```

## Project Structure

```
src/                          # React frontend
  App.tsx                     # Router with role-based guards
  contexts/
    AuthContext.tsx            # Session management (login/logout/verify)
    NetworkContext.tsx         # LAN client mode (apiFetch, proxy_request)
  pages/
    secretary/                # Dashboard, Patients, Appointments, Payments, Settings
    doctor/                   # Dashboard, TodayPatients, Consultations, Documents, Payments, PatientView
    admin/                    # AdminDashboard, Settings, Audit
  components/
    ui/                       # StatusBadge, Pagination, SearchInput, ConfirmDialog, DialogOverlay
    layout/MainLayout.tsx     # Sidebar + header layout
    settings/                 # CabinetTab, BackupsTab
  types/                      # TypeScript interfaces (patient, appointment, payment, etc.)
  lib/
    format.ts                 # Currency (TND 3 decimals), date formatting
    edition.ts                # IS_PRO / EDITION_NAME build-time constants
    utils.ts                  # cn() helper (clsx + tailwind-merge)

infer/                        # Moteur d'inférence en sidecar (binaire séparé)
  Cargo.toml                  # rust-version 1.87 — contrainte confinée ici
  src/main.rs                 # boucle JSON-Lines sur stdin/stdout, sortie sur EOF

src-tauri/                    # Rust backend
  src/
    lib.rs                    # Tauri setup, command registration, auto-backup
    db.rs                     # SQLite init, migrations, indexes
    server.rs                 # Actix-web LAN server (Pro only, behind #[cfg(feature = "pro")])
    commands/                 # Tauri commands (auth, user, patient, appointment, payment, etc.)
    models/                   # Rust structs (Serialize/Deserialize)
  Cargo.toml                  # pro feature = actix-web + actix-cors + reqwest + tokio
  tauri.conf.json             # Lite config (identifier: com.caredesk.lite)
  tauri.pro.conf.json         # Pro config (identifier: com.caredesk.pro)
```

## Editions (Lite vs Pro)

- **Lite**: Single-machine. No LAN, no consultations/documents/prescriptions for doctors.
- **Pro**: Multi-poste LAN. Actix-web server, doctor features (consultations, documents, prescriptions), network management.
- Build-time: `VITE_EDITION=pro` sets `__CAREDESK_PRO__` → `IS_PRO` in `src/lib/edition.ts`
- Rust: `--features pro` enables optional deps and `#[cfg(feature = "pro")]` code blocks

### Nommage — décision arrêtée le 2026-09-04

**Les éditions restent Lite et Pro.** Une renomination en Smart / SmartPro a été envisagée puis
écartée : l'édition de base n'embarque pas le moteur d'inférence (il vit sur le poste serveur Pro),
donc « Smart » nommerait précisément l'édition qui ne l'est pas. Lite → Pro décrit une **capacité de
déploiement** — poste unique contre multiposte LAN — et c'est l'information à préserver.

**La capacité IA se nomme séparément : « CareDesk Pro, module IA ».** Les éditions décrivent un
périmètre de déploiement, les fonctions décrivent des fonctions. Côté code, la feature cargo
correspondante est `ia`, distincte de `pro`.

Ce choix sert aussi la posture de sécurité du produit : le logiciel **ne décide pas**. Aucune
interaction ni posologie générée, toute sortie de modèle est une proposition validée par le médecin.
Un nom de gamme promettant de l'intelligence travaillerait contre ce message devant un praticien.

### ⚠️ Identifiants gelés — ne jamais renommer

`com.caredesk.lite` et `com.caredesk.pro` sont **définitifs**. Tauri en dérive le répertoire de
données de l'application, celui où vit `caredesk.db`. Les modifier ferait démarrer chaque cabinet
déjà équipé sur une **base vide** — le fichier reste sur le disque, l'application regarde ailleurs —
et Windows comme macOS traiteraient le résultat comme une autre application, sans chemin de mise à
jour.

Même règle pour la feature cargo `pro` : 19 sites `cfg` dans le code Rust, plus la CI et la
documentation, pour zéro bénéfice utilisateur.

**Le nom commercial et l'identifiant technique sont deux choses distinctes.** Ce que l'utilisateur
voit tient dans `EDITION_NAME` (`src/lib/edition.ts`) et se change en une ligne ; l'identifiant et la
feature cargo sont gravés.

## Key Conventions

### Language & Locale
- UI language: **French**
- Currency: **TND** (Tunisian Dinar, 3 decimal places)
- Insurance system: **CNAM** (Tunisian national health insurance)

### Espace de travail cargo et versions minimales de Rust

Le dépôt est un **espace de travail cargo à deux membres**, déclaré dans le `Cargo.toml` racine :

| Paquet | Rôle | `rust-version` |
|---|---|---|
| `caredesk` (`src-tauri/`) | L'application Tauri | **1.77.2** |
| `caredesk-infer` (`infer/`) | Le moteur d'inférence, en sidecar | **1.87** |

**La séparation est délibérée.** Les dépendances d'inférence exigent un Rust récent — `llguidance`
réclame 1.87, `rten` 1.94 — et cette contrainte ne doit **pas** remonter sur l'application, qui reste
compilable par une chaîne plus ancienne. `cargo build -p caredesk` ne compile pas le moteur.

Conséquence pratique : la sortie de compilation est désormais dans `/target/` à la racine, plus dans
`src-tauri/target/`. Les deux sont ignorés par git.

Le moteur dialogue avec l'application par **stdin/stdout uniquement** — jamais par un socket, même
local : une donnée de santé ne doit pas toucher la pile réseau. Il sort de lui-même sur EOF de stdin,
ce qui garantit qu'aucun processus orphelin ne survit à un arrêt brutal de CareDesk.

### Rust / Tauri
- Tauri v2 requires `use tauri::Manager;` for `app.path()` and `app.manage()`
- Session management: `Mutex<HashMap<String, Session>>` in Tauri state — tokens in memory only
- Soft delete: `deleted_at` column on patient and appointment tables
- FTS5 with `unicode61` tokenizer for Arabic + French search
- `rusqlite` v0.32 has NO `fts5` feature flag — bundled SQLite includes it
- `SQLITE_ENABLE_FTS5=1` is set in `build.rs`
- MutexGuard: always `drop(db)` before calling another function that takes `State<DbState>`
- rusqlite statements: store `query_map().collect()` in a `let` binding before returning (E0597)
- Dynamic WHERE clauses: use `Vec<rusqlite::types::Value>` + `params_from_iter`
- `?1` in SQL can appear multiple times — bind it only once in params vector
- Appointment status in DB is `"no_show"` — UI displays it as "Absent"

### TypeScript / React
- Tauri invoke: top-level params → camelCase in JS; nested struct fields stay snake_case (serde default)
- `list_users` returns `Vec<UserPublic>` directly (not paginated) — invoke with no params
- All doctor pages use `apiFetch()` in client mode, `invoke()` otherwise (see NetworkContext)
- PDF generation and `open_file` are disabled in LAN client mode (local filesystem only)

### Auth
- Seed admin: username=`admin`, password=`CareDesk2026!` (bcrypt cost 12)
- Session timeout: 30min server-side, 25min client-side inactivity timer
- `must_change_password` flag forces ChangePassword page on first login

### Routing (role guards in App.tsx)
- **Secretary**: `/dashboard`, `/patients`, `/appointments`, `/payments`
- **Doctor**: `/dashboard`, `/today`, `/consultations`, `/documents`, `/billing`
- **Admin**: `/dashboard`, `/patients`, `/appointments`, `/payments`, `/audit`, `/settings`
- `patients/:patientId` accessible to all roles

## Testing Notes

- Frontend test setup in `src/test/setup.ts` includes global mock for `NetworkContext`
- Login test uses `getByAltText('CareDesk')` (logo is an `<img>`, not text)
- Backend tests: `cargo test -p caredesk` — **36 tests en Lite**. Les modules `consultation`,
  `document`, `prescription` et `network` sont gatés derrière la feature `pro` et ne sont **pas
  compilés** sans elle : `cargo test -p caredesk --features pro` en exécute 39. Une modification
  touchant ces domaines peut donc passer au vert sans avoir été compilée — toujours valider avec
  `--features pro`.
