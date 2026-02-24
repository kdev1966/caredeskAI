# 07-MultiPoste-LAN (v2 — Optionnel)

> **Note** : Ce module est prévu pour une version ultérieure (v2). Il ne fait pas partie du MVP.
> L'architecture du code doit cependant être pensée pour faciliter son ajout futur.

## Objectif
Permettre à un second poste (PC médecin) d'accéder à la base CareDesk via le réseau local (LAN), le PC secrétaire faisant office de serveur.

## Architecture cible

### Poste serveur (Secrétaire)
- L'application Tauri existante fait office de serveur.
- Un service HTTP local (Actix-web ou Axum) expose une API REST sur le réseau local.
- Port configurable (par défaut : `9876`).
- Écoute uniquement sur l'IP locale du LAN (pas `0.0.0.0`).

### Poste client (Médecin)
- Même application Tauri mais lancée en mode "client".
- Au lieu d'accéder à SQLite directement, les commandes Tauri font des appels HTTP vers le serveur.
- Configuration via un écran de setup : saisie de l'IP du serveur + port.

### Authentification réseau
- Chaque requête HTTP inclut le token de session (header `Authorization: Bearer <token>`).
- Le serveur vérifie le token contre sa table de sessions.
- HTTPS auto-signé ou clé partagée pour chiffrer le trafic LAN.

## Concurrence SQLite
- SQLite en mode **WAL** (déjà configuré dans 00).
- Toutes les écritures passent par le serveur (un seul processus écrit).
- Utiliser un **mutex Rust** sur les opérations d'écriture pour éviter les conflits.

## Découverte réseau
- Option 1 : saisie manuelle de l'IP du serveur.
- Option 2 (future) : broadcast mDNS/Bonjour pour découverte automatique.

## Préparation dans le code actuel (v1)
- **Extraire la logique métier** des commandes Tauri dans des fonctions Rust indépendantes (service layer).
- Les commandes Tauri appellent le service layer.
- En v2, l'API HTTP appellera le même service layer.
- Cela permet de ne pas dupliquer la logique entre mode local et mode réseau.

## Ce qui ne change PAS
- Le frontend React reste identique entre mode local et mode réseau.
- Seule la couche de transport change (commandes Tauri directes → appels HTTP).
- Prévoir un trait/interface `DataProvider` côté frontend TypeScript pour abstraire la source de données.
