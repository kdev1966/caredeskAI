# 01-Auth-Roles

Ajoute au projet Tauri CareDesk un système d'authentification avec gestion des rôles.

## Rôles
- **admin** : gestion des utilisateurs (créer, modifier, désactiver), accès aux paramètres, accès à l'audit log.
- **secretary** : gestion patients, rendez-vous, paiements.
- **doctor** : consultations, prescriptions, documents, vue patients du jour.

## Authentification

### Hash des mots de passe
- Utiliser `bcrypt` (crate `bcrypt`) avec un cost factor de 12.
- Politique de mot de passe : minimum 8 caractères, au moins 1 majuscule et 1 chiffre.

### Gestion de session
- Stocker la session dans le state Tauri (côté Rust) avec un token UUID généré au login.
- Le frontend stocke le token en mémoire (pas de localStorage pour la sécurité).
- **Timeout de session** : 30 minutes d'inactivité → déconnexion automatique.
- Le frontend envoie le token à chaque commande Tauri pour vérification.

### Commandes Tauri
- `login(username, password)` → retourne `{ token, user: { id, username, full_name, role } }`.
- `logout(token)` → invalide la session.
- `verify_session(token)` → retourne l'utilisateur ou erreur si expiré.
- `change_password(token, old_password, new_password)` → changement de mot de passe.

## Seed initial
- Au premier lancement, si aucun utilisateur n'existe, créer automatiquement un compte admin par défaut :
  - username: `admin`
  - password: `CareDesk2026!` (forcer le changement au premier login)
  - role: `admin`

## Frontend React
- Page de login avec formulaire (username + password).
- Écran de changement de mot de passe obligatoire au premier login admin.
- Après login, redirection vers le dashboard correspondant au rôle.
- Guard/middleware React pour protéger les routes selon le rôle.
- Timer d'inactivité côté frontend avec avertissement 5 min avant déconnexion.
- Enregistrer chaque login/logout dans la table `audit_log`.
