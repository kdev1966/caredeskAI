# Plan de travail — CareDesk

**Document vivant.** C'est le seul endroit où l'avancement se coche. Dernière mise à jour :
4 septembre 2026 — **étape 0 terminée**, 0.7 validé — chemin critique révisé, branche `feat/cargo-workspace`.

Légende : `[ ]` à faire · `[~]` en cours · `[x]` fait · **⛔** point de décision bloquant

Documents de référence : [`integration-ia.md`](./integration-ia.md) (le *où*) ·
[`moteur-inference-rust.md`](./moteur-inference-rust.md) (le *comment*) ·
[`sidecar-rust.md`](./sidecar-rust.md) (la *forme*) ·
[`choix-modele-gguf.md`](./choix-modele-gguf.md) (le *modèle*)

---

## La règle d'ordonnancement

Deux principes commandent l'ordre des étapes, et ils tirent dans des directions opposées :

1. **Structurer d'abord, inférer ensuite.** Un moteur excellent posé sur une ordonnance stockée en
   chaîne de caractères ne produit rien d'exploitable.
2. **Mesurer avant de construire.** Le débit des noyaux quantifiés de candle sur un CPU de bureau peut
   invalider toute l'architecture. Ce chiffre coûte quelques jours à obtenir et des semaines à
   découvrir trop tard.

La résolution : **l'étape 0 est un sondage de mesure**, court et jetable si besoin. Elle passe avant
tout le reste, y compris avant le travail déterministe — non parce qu'elle a plus de valeur, mais parce
qu'elle est la seule capable de changer le plan.

---

## Déjà fait

- [x] **F.1** Toolchain Rust installée (1.98.1) et baselines mesurées — 36 tests Lite, 39 Pro, 27 front
- [x] **F.2** Recherche plein texte FTS5 sur l'historique des consultations
      → `consultation_fts` + triggers, commande `search_consultations`, endpoint Pro, champ de recherche
      → branche `feat/consultation-fts5`, commit `d95cc76`, poussée sur `origin`
- [x] **F.3** Revue des emplacements d'intégration IA
- [x] **F.4** Révision d'architecture : Rust natif, puis sidecar Rust
- [x] **F.5** Revue des modèles GGUF et choix des candidats

---

## Étape 0 — Le sondage de mesure ⛔

**But :** obtenir trois chiffres qui décident si l'architecture tient. Rien n'est exposé à
l'utilisateur. Jetable en cas de verdict négatif.

- [x] **0.1** Décider la montée de MSRV — l'app reste en 1.77.2, le paquet `infer` exige ≥ 1.87
      *Fin :* décision écrite dans `CLAUDE.md`
- [x] **0.2** Créer l'espace de travail cargo à deux membres (`src-tauri` + `infer`)
      *Fin :* `cargo build -p caredesk` ne compile pas `infer` ; les 36 tests Lite passent toujours
- [x] **0.3** Squelette du paquet `infer` : chargement d'un GGUF via `ModelWeights::from_gguf`
      *Modèle :* Luth-1.7B-Instruct Q8_0 (Apache-2.0, arch `qwen3`, ≈ 1,8 Go)
      *Fin :* le modèle se charge, les métadonnées GGUF sont lues
- [x] **0.4** Boucle de génération + gabarit de conversation ChatML
      *Fin :* une invite simple produit une réponse cohérente en français
- [x] **0.5** Couture llguidance ↔ candle — masque appliqué dans `sample_f`
      *Fin :* génération contrainte à une énumération de trois valeurs, jamais hors liste
- [x] **0.6** **Le banc de mesure** — `scripts/bench-infer.sh`
      *Mesures :* jetons/seconde · temps de chargement à froid · RSS au sommet · RSS après sortie
      *Sur :* un processeur comparable à un poste serveur de cabinet, pas un Mac de développement
- [x] **0.7** ⛔ **POINT DE DÉCISION — validé le 2026-09-04. On continue.**
      *Constat :* le débit tient (8,4 jetons/s sur un Haswell de 2014, 3 jetons par code).
      Le risque désigné par la revue comme « le seul capable d'invalider la décision » ne s'est
      pas matérialisé.
      *Le risque a changé de nature :* ce n'est plus le débit, c'est la **justesse du modèle**.
      Luth-1.7B trouve le bon code sur un cas ; rien ne dit qu'il tiendra sur cinquante
      diagnostics réels. La tâche **C.3** devient le point de vigilance principal du projet.

---

## Chemin critique révisé — après le jalon 0

Le banc a déplacé deux tâches. Les identifiants restent stables (ils sont cités dans les commits) ;
seul l'ordre change.

| Tâche | Statut d'origine | Nouveau statut | Pourquoi |
|---|---|---|---|
| **D.1** réutilisation de préfixe | optimisation, après C.5 | **prérequis, avant C.5** | Le catalogue de codes est un préfixe fixe de ~350 jetons. Sans réutilisation, chaque proposition coûte 14,9 s. Avec, elle ne paie que le diagnostic. |
| **C.0** pré-filtrage FTS5 *(nouveau)* | — | **avant C.2** | La CIM-10 compte ~14 000 codes : aucune invite ne peut les porter. Le pré-filtrage doit être déterministe, par l'index FTS5 déjà livré. |

L'enchaînement visé pour la première fonction :

**FTS5 restreint** → **le modèle choisit** → **la grammaire garantit** → **le médecin valide**

---

## Étape A — Fondations déterministes (aucune IA)

**But :** la valeur qui ne dépend d'aucun modèle, et sans laquelle l'IA n'a rien à exploiter.
Indépendante de l'étape 0 : peut avancer même si le sondage est en cours.

### A.1 — Structurer l'ordonnance

- [ ] **A.1.1** Table `prescription_line` (`consultation_id`, `medication_id`, nom, posologie, voie, durée, ordre)
- [ ] **A.1.2** Migration : analyser au mieux les chaînes `consultation.prescription` existantes
      *Prudence :* ne jamais perdre la chaîne d'origine — la conserver en colonne d'archive
- [ ] **A.1.3** `PatientView.tsx` écrit les lignes structurées **et conserve le `medicationId`**
      *Fin :* l'affichage et le PDF sont identiques à l'œil, la donnée est structurée en base
- [ ] **A.1.4** Tests : création, relecture, migration d'une chaîne héritée

### A.2 — Les bénéfices immédiats de la structure

- [ ] **A.2.1** Renouvellement d'ordonnance en un clic depuis la consultation précédente
- [ ] **A.2.2** Historique thérapeutique du patient (onglet Info)
- [ ] **A.2.3** Statistiques de prescription pour l'admin

### A.3 — Alertes déterministes

- [ ] **A.3.1** Normaliser `patient_allergy.allergy` contre la colonne `classe` de `medication`
      *Note :* un modèle pourra plus tard proposer la correspondance ; commencer par une saisie assistée
- [ ] **A.3.2** Alerte à la prescription si la classe du médicament croise une allergie déclarée
      *Rappel :* alerte issue de données curées, **jamais générée**
- [ ] **A.3.3** Tests couvrant faux positifs et faux négatifs sur des cas réels

### A.4 — Exploiter les données déjà produites

- [ ] **A.4.1** Archiver le temps d'attente réel (colonne + écriture au passage en consultation)
- [ ] **A.4.2** Taux de `no_show` par créneau, jour de semaine et patient — en SQL
- [ ] **A.4.3** Indicateur discret sur le créneau à la prise de rendez-vous

---

## Étape B — Le moteur en sidecar

*Ne commence qu'après un verdict positif en 0.7.*

- [x] **B.1** Protocole JSON-Lines sur stdin/stdout (`load`, `generate`, `cancel`, événements)
      *Impératif :* tubes anonymes, **jamais de socket TCP même local**
- [ ] **B.2** Superviseur côté application (`infer_client.rs`)
  - [ ] **B.2.1** Engendrer et dialoguer via `tauri_plugin_shell::ShellExt`
  - [ ] **B.2.2** Chien de garde : le moteur sort sur EOF de stdin si le parent meurt
  - [x] **B.2.3** Disjoncteur : trois sorties anormales → arrêt des redémarrages + état visible
  - [x] **B.2.4** Extinction sur inactivité, avec fenêtre configurable
  - [ ] **B.2.5** Plafond mémoire OS (objet de travail Windows)
  - [ ] **B.2.6** Priorité d'ordonnancement basse
- [x] **B.3** Empaquetage — `scripts/build-sidecar.sh`, `externalBin` déclaré
      `cargo build --release -p caredesk-infer --target x86_64-pc-windows-gnu` produit
      `caredesk-infer.exe` (38,8 Mo) depuis macOS en 3 min 50, avec mingw-w64.
      **Toute la pile traverse** — candle, llguidance, tokenizers — ce qui valide concrètement la
      règle « pas de dépendance C++ » posée dans la révision d'architecture.
      *Éprouvé dans une VM Windows 11 :* lecture d'en-tête correcte, chargement des poids réussi
      **malgré 1,7 Go de mémoire libre seulement** — Windows pagine et s'en sort.
      *Chiffres non comparables :* 35 s de chargement contre 5,2 s en natif, mais la VM cumule trois
      pénalités — virtualisation, pagination, et lecture des 1,75 Go à travers un dossier partagé
      (50 Mo/s contre 411). Ce test prouve que **ça marche**, pas ce que ça vaut.
      *Fait :* `scripts/build-sidecar.sh` compile avec `+avx2,+fma,+f16c` — le drapeau qui vaut
      un facteur 4 — et dépose le binaire sous le nom attendu par `externalBin`, suffixé du
      triplet cible. Les drapeaux restent **dans le script** et non dans `.cargo/config.toml` :
      une entrée `[target.*]` s'appliquerait aussi à l'application, et CareDesk Lite exigerait
      un processeur Haswell sans aucune raison.
      *Erreur corrigée au passage :* le superviseur cherchait le sidecar dans le répertoire de
      **ressources**, alors qu'`externalBin` le place **à côté de l'exécutable**. Échec
      silencieux — le processus n'aurait jamais démarré et le disjoncteur se serait ouvert sans
      dire pourquoi. Un test verrouille la résolution.
- [ ] **B.4** État du moteur visible dans les paramètres, à côté de celui de la base médicamenteuse
- [ ] **B.5** Installation du modèle hors ligne — reprendre le geste de l'import XLS médicaments
- [ ] **B.6** Mettre à jour `CLAUDE.md` : `cargo test --features "pro ia"`, workspace, MSRV

---

## Étape C — Première fonction : codage CIM-10

- [x] **C.0** ⭐ **Pré-filtrage FTS5 sur les libellés CIM-10** — branche `feat/cim10-prefiltrage`
      Table `icd10` livrée **vide**, index FTS5 sur une forme normalisée, commandes `search_icd10`,
      `get_icd10_status`, `import_icd10`. 47 tests Pro, 36 Lite.
      *Deux obstacles rencontrés, non anticipés :*
      **(a)** le tokenizer traite les accents mais **pas les ligatures** — « œsophagite » restait
      introuvable pour qui tape « oesophagite ». Corrigé par une normalisation appliquée des deux
      côtés, à l'indexation et à la requête.
      **(b)** « streptocoque » n'est **pas un préfixe** de « streptococcique » : ils divergent au
      onzième caractère. Corrigé par une racinisation grossière à sept caractères, assumée comme telle.
      *Limite qui demeure, inscrite dans un test :* « angine » est le mot du médecin, la CIM-10 dit
      « amygdalite ». **Aucun index plein texte ne franchit un synonyme.** Il faudra une table de
      synonymes curée ou les embeddings de l'étape E. Le test échouera le jour où l'une des deux
      arrivera — c'est le signal, pas un accident.
- [x] **C.1** Nomenclature livrée et chargée automatiquement
      La CISP-2 est **empaquetée avec l'application** (`src-tauri/assets/`, ressource Pro) et
      chargée au premier démarrage si la table est vide. **Le cabinet n'a aucun geste à faire.**
      La Licence Ouverte v2 l'autorise ; la CIM-10 FR et la CIM-11 ne l'auraient pas permis.
      L'import manuel reste disponible pour charger une autre nomenclature.
- [x] **C.2** Requête de codage : invite + énumération construites depuis la table filtrée
      `build_coding_request` — l'invite porte les libellés, l'énumération porte exactement les mêmes
      codes. Un test verrouille l'invariant : les deux doivent décrire le même ensemble.
      *Justesse :* correcte à 5, 10 et 20 candidats sur le cas d'essai.
      *Latence :* 8 s à 5 candidats, 11 s à 10, 17 s à 20 — **inutilisable en consultation**.
- [~] **C.3** **Jeu d'évaluation** — instrument livré, données réelles attendues
      `caredesk-infer --eval <cas.tsv>` : justesse, latence médiane et **pire latence**, et
      distinction des cas **insolubles** (le bon code n'était pas dans les candidats — c'est le
      pré-filtrage qui est en cause, pas le modèle).
      *Première mesure sur 19 cas fictifs délibérément difficiles* — abréviations, absence
      d'accents, synonymes, distracteurs proches :
      **82 % de justesse sur les cas solubles (14/17)**, latence médiane 6,2 s, pire 7,2 s.
      *Reste dû :* 50 à 100 diagnostics réellement écrits en cabinet
      *Impératif :* abréviations et tournures réellement employées en Tunisie, fautes de frappe comprises
- [ ] **C.4** Comparer Luth-1.7B, Qwen3-4B et Chocolatine-3B sur ce jeu
      *Fin :* un tableau justesse × débit × empreinte, et un modèle retenu
- [x] **C.5** Propositions affichées dans le formulaire de consultation
      Colonne `consultation.icd10_code` (nullable, et elle le restera), composant
      `Icd10Suggestions`, parité côté serveur LAN.
      *Trois décisions issues des mesures :* **plusieurs** propositions et non une —
      le top 3 couvre 100 % des cas solubles contre 82 % pour le premier choix ;
      **déclenchement manuel** — une proposition coûte plusieurs secondes, la lancer à
      chaque frappe rendrait la saisie pénible ; **rien de pré-sélectionné** — le code
      n'est enregistré que si le médecin le désigne.
      *Impératif :* proposition affichée comme telle, validée par le médecin, jamais enregistrée seule
- [ ] **C.6** Journaliser les propositions acceptées et refusées — c'est la mesure de qualité en service

---

## Étape D — Réactivité

- [~] **D.1** Cache de préfixe — **implémenté et mesuré, non livrable en l'état**
      *Gain :* 14,65 s → **2,60 s** par proposition (×5,6), réponse toujours juste.
      *Coût :* RSS 3 638 → **6 199 Mo**. Surcoût **fixe** (6 208 Mo à 1 passage,
      6 199 à 5) — ce n'est pas une fuite, mais 6,2 Go sur un poste à 8 Go n'est pas livrable.
      *À trancher :* pic transitoire du traitement de préfixe en une passe (→ découper en blocs)
      ou coût retenu par la coexistence modèle + clone. La mesure ne départage pas.
      *Atténuation :* C.0 raccourcit le préfixe de 243 jetons à quelques dizaines — l'amorçage
      deviendra peut-être superflu.
- [ ] **D.2** Préchauffage du moteur quand un patient passe au statut « arrivé » (`arrived_at`)
- [ ] **D.3** Extinction hors heures d'ouverture (`doctor_schedule`)

---

## Étape E — Recherche par le sens

- [ ] **E.1** Vérifier les licences de CamemBERT-bio, DrBERT, ModernCamemBERT-bio
- [ ] **E.2** Export ONNX + chargement par `rten` (Rust pur)
- [ ] **E.3** Table de vecteurs + recherche hybride avec l'index FTS5 déjà livré
- [ ] **E.4** Intégration dans la page Consultations, à côté de la recherche plein texte

---

## Étape F — Postes clients LAN

- [ ] **F.1** Routes `/api/ai/*` dans le serveur Actix, avec authentification existante
- [ ] **F.2** Adapter les pages médecin en mode client (`apiFetch`)

---

## Dette immédiate, hors développement

- [ ] **T.1** Signaler que `moteur-inference-rust` est révisé par `sidecar-rust`
      *Option A :* bandeau en tête du document · *Option B :* `docs/README.md` présentant la série
- [ ] **T.2** Décider du suivi git de `docs/` — tout, ou seulement les `.md` (2,4 Mo de PDF)
- [ ] **T.3** Fusionner `feat/consultation-fts5` dans `main` (pull request ?)
- [ ] **T.4** Vérifier la réglementation tunisienne sur les données de santé
      *Jamais fait, et nécessaire avant toute promesse commerciale*

---

## Premières mesures — 2026-09-04

Modèle Luth-1.7B-Instruct-Q8_0 (1 749 Mo), sur **Intel i7-4870HQ @ 2,50 GHz**, AVX2 + F16C,
sans AVX-512. Machine modeste et volontairement représentative : le chiffre est une **borne
basse**, pas une mesure optimiste.

| Profil | Chargement à froid | Débit lecture | RSS maximale |
|---|---|---|---|
| debug | 13,73 s | 127 Mo/s | 2 724 Mo |
| **release** | **4,26 s** | **411 Mo/s** | **3 638 Mo** |

En-tête du modèle : architecture `qwen3`, 310 tenseurs, 28 couches, dimension d'embedding 2 048,
vocabulaire 151 936 jetons, contexte natif 40 960 jetons.

**Ce que ces chiffres décident déjà.** Un réveil du moteur coûte ~4 s : la fenêtre d'inactivité
(tâche D.3) doit être assez longue pour ne pas le repayer à chaque patient, et le préchauffage sur
`arrived_at` (D.2) suffit à sortir ce délai du chemin critique. En revanche 3 638 Mo résidents sur
un poste à 8 Go est **serré** — le plafond mémoire OS (B.2.5) n'est pas une précaution théorique.

### Débit de génération — et le piège qui a failli fausser le verdict

Même machine, même modèle, même profil release. Seule différence : les drapeaux de compilation.

| Compilation | Traitement d'invite | Génération | Verdict |
|---|---|---|---|
| release, drapeaux par défaut | 2,4 jetons/s | **1,81 jetons/s** | inutilisable |
| release + `-C target-cpu=native` | 19,4 jetons/s | **7,94 jetons/s** | exploitable |

**Facteur 4,4 en génération, 8,2 sur l'invite, pour un drapeau de compilation.** Les noyaux
quantifiés de candle sont gatés derrière `target_feature` ; sans drapeau explicite, Rust compile pour
le x86-64 de base et le binaire retombe sur un chemin scalaire. `candle_core::utils::with_avx()`
rendait `false`.

Sans cette vérification, le point de décision 0.7 aurait été tranché sur un chiffre faux, et
l'architecture rejetée pour une raison qui n'existait pas.

**Conséquence pour la livraison — à trancher (tâche B.3).** `target-cpu=native` n'est pas
distribuable : le binaire planterait sur un processeur plus ancien que celui de compilation.
L'équivalent livrable est `-C target-feature=+avx2,+fma,+f16c`, qui fixe un **plancher matériel
Haswell (2013)**. Appliqué à tout l'espace de travail, ce plancher s'imposerait aussi à
l'application — donc à CareDesk Lite. Il doit rester **confiné au sidecar**, dans le script
d'empaquetage.

Le moteur annonce désormais `avx` et `f16c` dans sa poignée de main : un binaire mal compilé est
détectable par le superviseur, il ne dégradera pas silencieusement.

**Ce que ce chiffre permet, et ce qu'il ne permet pas.** À 7,94 jetons/s sur un Haswell de 2014 :
un code CIM-10 sous décodage contraint (5 à 10 jetons) tient en une à deux secondes — **la fonction
du jalon 1 est viable**. Une synthèse de dossier de 200 jetons demanderait 25 s — **trop lent**,
comme la revue le pressentait. Un poste de cabinet récent ferait mieux, mais l'ordre de grandeur est
posé.

### Décodage contraint — la démonstration, en trois épreuves

Même question posée au même modèle, une fois libre et une fois contraint à la table de codes :

| Épreuve | Contrainte | Question | Réponse |
|---|---|---|---|
| 1 | 3 diagnostics | « Capitale de la Tunisie ? » | `sinusite chronique` — la contrainte tient, le modèle **ne peut pas** dire Tunis |
| 2 | `J03.0\|J01.9\|J30.1\|R50.9` | angine à streptocoque | `J01.9` — **code réel, mais faux** (attendu `J03.0`) |
| 3 | **aucune** | même question | `J00.0` — **un code qui n'existe pas** |

L'épreuve 3 est la plus instructive. Libre, le modèle **invente un code** : `J00` désigne la
rhinopharyngite aiguë et n'a pas de subdivision `.0`. Un logiciel qui enregistrerait cette sortie
inscrirait une donnée fausse et non détectable dans un dossier médical.

Contraint, il se trompe encore — mais **dans la table**. La sortie devient auditable, comparable,
corrigeable. C'est exactement la transformation recherchée : de l'invention invérifiable vers un choix
erroné mais tracé.

**Deux conséquences directes.**

1. La contrainte garantit la **forme**, jamais la **justesse**. La validation par le médecin n'est pas
   une précaution de façade, c'est le seul filtre de justesse du dispositif.
2. Luth-1.7B s'est trompé sur un cas simple. Le jeu d'évaluation de la tâche **C.3** n'est pas
   optionnel : sans lui, on ne saura pas si un modèle de cette taille suffit, ni ce que la montée à
   Qwen3-4B apporterait.

Débit sous contrainte : 8,3 à 9,4 jetons/s, 6 jetons pour un code — **moins d'une seconde par
proposition**.

### Banc de mesure complet — jalon 0.6

`scripts/bench-infer.sh`, Luth-1.7B Q8_0, Intel i7-4870HQ, release + `target-cpu=native`.

| Mesure | Valeur |
|---|---|
| Chargement à froid | **5,2 s** |
| Traitement d'invite | 21,0 jetons/s |
| Génération libre | **8,4 jetons/s** |
| RSS maximale | **3 638 Mo** (garde-fou annoncé : 3 810 — majore de 4,7 %) |
| RSS après sortie | **0 Mo** — le noyau récupère tout |

### L'arbitrage que le banc a mis au jour

Sélection d'un code parmi 20, même modèle, même cas clinique :

| Invite | Réponse | Juste ? | Latence |
|---|---|---|---|
| codes nus (`J03.0\|J01.9\|…`) | `I10` — hypertension | **non** | 3,1 s |
| codes **avec leurs libellés** | `J03.0` | **oui** | **14,9 s** |

**La grammaire contraint la forme ; elle ne dit pas au modèle ce que `J03.0` signifie.** Sans les
libellés, il choisit à peu près au hasard — et la contrainte garantit seulement que ce hasard reste
dans la table.

Mais fournir les libellés allonge l'invite à ~350 jetons, et le traitement d'invite est le goulot :
14,9 s par proposition, inutilisable en consultation.

**Les deux leviers qui résolvent l'arbitrage, et ils convergent.**

1. **Le catalogue est un préfixe fixe.** Il ne change pas d'un patient à l'autre ; seul le texte du
   diagnostic varie. La réutilisation de préfixe (**D.1**) fait payer ces ~350 jetons **une seule
   fois**. La tâche passe d'optimisation confortable à **prérequis de la fonction**.
2. **La CIM-10 compte ~14 000 codes** : les mettre tous dans une invite est de toute façon exclu. Le
   pré-filtrage doit être **déterministe**, par l'index FTS5 déjà livré, pour ne présenter qu'une
   vingtaine de candidats pertinents. L'infrastructure existe : c'est le travail de la branche
   `feat/consultation-fts5`.

Autrement dit : **FTS5 restreint, le modèle choisit, la grammaire garantit, le médecin valide.**
Chaque étage fait ce qu'il sait faire, et le modèle n'intervient que sur le maillon le plus étroit.

### Le mur : le traitement d'invite

| Jetons d'invite | Durée | Débit |
|---|---|---|
| 50 | 2,15 s | 23,3 jetons/s |
| 423 | 22,49 s | 18,8 jetons/s |
| 1 563 | 95,17 s | 16,4 jetons/s |

**La croissance est linéaire**, pas quadratique. Ce n'est donc pas l'attention qui explose : c'est un
**coût par jeton constant et bien trop élevé**. Le traitement d'invite ne va que 2,4 fois plus vite
que la génération jeton par jeton, alors qu'il devrait être plus rapide d'un ordre de grandeur —
c'est tout l'intérêt de traiter une séquence en un seul passage.

**Cette piste était fausse. Vérifiée, puis abandonnée.**

J'avais supposé que la déquantification de candle ne s'amortissait pas sur la séquence. Trois régimes
de calcul mesurés sur la même invite de 423 jetons :

| Régime | Traitement d'invite | Génération | RSS |
|---|---|---|---|
| quantifié Q8_0 *(défaut)* | 20,9 j/s | **8,12 j/s** | **3 810 Mo** |
| f16 (`CANDLE_DEQUANTIZE_ALL_F16`) | **35,0 j/s** | 3,44 j/s | 6 575 Mo |
| f32 (`CANDLE_DEQUANTIZE_ALL`) | 32,0 j/s | 1,82 j/s | 7 786 Mo |

Le traitement d'invite plafonne entre 21 et 35 jetons/s **quel que soit le format**. Le goulot n'est
donc pas la quantification. Rapporté à ce que le processeur peut physiquement délivrer :

- **Traitement d'invite : 42 à 46 % du pic théorique** du processeur (211 GFLOP/s, AVX2 + FMA,
  4 cœurs à 3,3 GHz). Pour une charge réelle — attention, normalisations, softmax — c'est un taux
  d'utilisation normal, celui d'une bibliothèque qui fonctionne bien.
- **Génération : 46 à 56 % de la bande passante mémoire** (25,6 Go/s en DDR3L double canal). La
  génération est limitée par la mémoire, pas par le calcul : chaque jeton relit tous les poids.

**Conclusion : candle tourne près des limites de cette machine. Le logiciel n'est pas en cause — le
matériel l'est.** Un Haswell mobile de 2014 ne fera pas mieux, et il n'y a rien à optimiser côté
moteur.

**Ce que cela implique, et ce que cela n'implique pas.** Un poste de bureau récent apporte environ
**2 à 3 fois** plus de calcul et de bande passante — pas dix. Le traitement d'invite passerait de
21 à ~45-60 jetons/s : une invite de 250 jetons tomberait de 12 s à **4 ou 5 s**. Mieux, pas encore
confortable.

**Le seul levier qui reste est donc de raccourcir l'invite**, et il est entièrement entre nos mains :
moins de candidats, libellés plus courts. Cinq candidats avec des libellés brefs feraient ~60 jetons,
soit ~1 s sur un poste récent. La justesse à cinq candidats était correcte sur le cas d'essai — c'est
la tâche **C.3** qui doit confirmer que ça tient sur cinquante diagnostics réels.

**Voie complémentaire :** un modèle plus petit. Qwen3-0.6B irait environ trois fois plus vite. Le
compromis justesse/vitesse se tranche avec le jeu d'évaluation, pas avant.

**Conséquence sur D.1 :** l'espoir noté au jalon 0.6 — « C.0 raccourcit le préfixe, l'amorçage
deviendra peut-être superflu » — **est infirmé**. Le pré-filtrage rend l'approche *possible*
(14 000 codes ne tiennent dans aucune invite), il ne la rend pas *rapide*. Et les candidats changeant
d'un patient à l'autre, le catalogue n'est plus un préfixe fixe.

### Invite raccourcie — mesuré

Deux leviers appliqués ensemble : cinq candidats au lieu de vingt, et abréviation conditionnelle des
libellés.

| Invite | Réponse | Total (chargement compris) |
|---|---|---|
| 20 candidats, libellés officiels | `J03.0` | 22,47 s |
| **5 candidats, libellés abrégés** | `J03.0` | **12,69 s** |

**1,8× plus rapide de bout en bout, justesse conservée.** L'abréviation ne coupe un libellé que si la
forme courte **reste unique dans l'ensemble soumis** ; sinon les libellés concernés reprennent leur
forme complète, eux seuls. Le modèle ne choisissant qu'entre ces candidats-là, c'est le seul cadre où
la confusion compterait. Deux tests verrouillent la règle.

### Classement des candidats — la conception validée par la mesure

| | Premier choix | Dans les 3 premiers |
|---|---|---|
| Cas solubles | 14 / 17 — 82 % | **17 / 17 — 100 %** |

**Sur les dix-sept cas solubles, le bon code est systématiquement dans le trio de tête.** Une
interface proposant trois candidats classés plutôt qu'un code unique résoudrait donc *tous* les cas
que le pré-filtrage rend solubles. Les erreurs cessent d'en être : ce sont des hésitations que le
médecin tranche d'un coup d'œil. **C'est une contrainte de conception pour la tâche C.5.**

### Correction — le clonage du modèle n'est PAS bon marché

J'avais documenté en D.1 que cloner `ModelWeights` « ne duplique que des compteurs de références »,
en m'appuyant sur la lecture des types Rust. Le classement m'a obligé à le mesurer :

| | |
|---|---|
| clonage à froid | **823 ms** |
| clonage après une passe d'invite | **676 ms** |

À vitesse de copie mémoire ordinaire, cela correspond à **2 à 3 Go réellement dupliqués** — ce qui
explique enfin le surcoût mémoire fixe de D.1, resté sans cause jusqu'ici.

Le mécanisme reste correct, mais **chaque clone coûte 0,7 s et plusieurs gigaoctets**. Il en faut le
moins possible, et surtout pas un par candidat. *Piste notée dans le code :* la plupart des codes
diffèrent dès leur premier jeton — leur classement se lirait dans les logits de la passe d'invite,
sans aucun clone.

**Leçon de méthode : lire des types ne remplace pas une mesure.** Un test permanent garde désormais
ce chiffre.

### ⚠ Mesures invalidées par contention

Une partie des latences relevées pendant cette session l'ont été **avec la VM Windows en marche** :
Parallels consommait 37 % du processeur, la charge moyenne était à 5-7 sur quatre cœurs. Les valeurs
absolues prises dans cet intervalle sont sans valeur ; les comparaisons entre elles et la justesse —
déterministe — restent bonnes. Toute mesure de latence doit se faire machine au repos.

### Première évaluation — 19 cas fictifs difficiles, Luth-1.7B

| | |
|---|---|
| Justesse, cas solubles | **14 / 17 — 82 %** |
| Cas insolubles détectés | 2 / 2 |
| Latence médiane | 6,19 s |
| **Pire latence** | **7,23 s** |

Les trois erreurs sont plus instructives que le taux :

- « rhino simple » → `J30.1` rhinite allergique, au lieu de `J00` rhinopharyngite. **L'abréviation
  est réellement ambiguë** ; un humain hésiterait aussi.
- « angine blanche sans test » → `J02.9` pharyngite, au lieu de `J03.9` amygdalite. **Cliniquement
  défendable** — la frontière est mince sans examen.
- « gastro depuis 2j » → `R10.4` douleurs abdominales, au lieu de `A09` gastro-entérite. **Erreur
  franche** : le modèle a choisi un symptôme là où le diagnostic était donné.

Autrement dit, sur trois erreurs, **une seule est indiscutable**. C'est un argument pour que
l'interface propose *plusieurs* candidats classés plutôt qu'un seul code — le médecin tranche en un
coup d'œil, et les cas ambigus cessent d'être des échecs.

Le jeu fictif reste un **signal, pas un verdict** : du vrai français de médecin sera plus désordonné.

**Voies retenues, dans cet ordre :**
1. **Raccourcir l'invite** ✅ *fait* — cinq candidats, libellés brefs. Avec prudence : abréger une nomenclature
   médicale peut en changer le sens.
2. **Mesurer sur le matériel cible.** `scripts/bench-infer.sh` tourne partout ; le chiffre d'un poste
   de cabinet réel vaut mieux que mon extrapolation.
3. **Évaluer un modèle plus petit** (Qwen3-0.6B) une fois le jeu d'évaluation C.3 constitué.
4. ~~Optimiser le moteur~~ — **écarté par la mesure** : candle est déjà à 42-56 % des limites
   physiques de la machine.

---

## ✅ Nomenclature retenue : la CISP-2 — décidé le 2026-09-05

Après avoir examiné trois classifications, le produit retient la **CISP-2**, Classification
Internationale des Soins Primaires, publiée par l'ANS sous **Licence Ouverte v2**.

| | CIM-10 FR PMSI | CIM-11 | **CISP-2** |
|---|---|---|---|
| Licence | CC BY-**NC**-ND | CC BY-**ND** | **LOv2 — libre, commercial et dérivés autorisés** |
| Livrable avec le produit | non | non | **oui, avec attribution** |
| Rubriques | 11 672 | 34 492 | **1 433** |
| `angine strepto` | `I20` angine de **poitrine** | `BA40` angine de **poitrine** | **`R72` streptococcie pharyngée** |
| Synonymes officiels | inclusions ClaML | aucun dans les fichiers | **2 591** |
| Alignement CIM-10 | — | — | **211 univoques** |

**Trois raisons, toutes vérifiées par la mesure.** Son vocabulaire est celui de la consultation, pas
de la facturation hospitalière. Sa licence permet de la livrer avec le produit. Et sa taille est
celle d'une pratique généraliste.

**Renommage effectué.** `icd10` → `diagnostic_code`, `icd10_meta` → `nomenclature_meta`,
`consultation.icd10_code` → `code_diagnostic`, `search_icd10` → `search_diagnostic_codes`,
`Icd10Suggestions` → `CodeSuggestions`. La table porte désormais une colonne `nomenclature` : un
cabinet peut en charger une autre sans que deux imports se mélangent silencieusement.

**Point de rigueur sur les alignements.** Une rubrique de soins primaires est large — « angine
aiguë » recouvre une quinzaine de codes CIM-10. Le convertisseur **ne retient l'alignement que
lorsqu'il est univoque** (211 sur 686 possibles). Afficher un code choisi parmi quinze lui donnerait
l'autorité d'un code juste, et personne ne verrait l'erreur.

**Ce qui reste :** les abréviations. `HTA`, `IU` ne figurent dans aucune nomenclature. Une trentaine
d'équivalences à écrire, sans ambiguïté et sans licence.

---

## ⚠ Licence de la CIM-10 FR — constat du 2026-09-05

La CIM-10 FR à usage PMSI est publiée par l'ANS sur son Serveur Multi-Terminologies sous
**CC BY-NC-ND 3.0 IGO**. Deux clauses gênent directement le produit :

- **NC — non commercial.** CareDesk est vendu à des cabinets. La livrer avec le produit sortirait
  du cadre.
- **ND — pas de dérivés.** Le convertisseur ClaML → CSV et la forme normalisée construite à
  l'import sont très probablement des œuvres dérivées.

**Ce qui atténue le problème :** la table est livrée **vide** et l'import est séparé. Cette
décision, prise par prudence avant de connaître la licence, s'avère être la bonne — nous ne
redistribuons rien. Elle ne règle pas tout : le « ND » gêne même une conversion faite par le cabinet
pour son propre usage. **Une lecture juridique est nécessaire, ce n'est pas la mienne.**

**La question de fond, avant même la licence :** la CIM-10 FR *à usage PMSI* est l'adaptation
française pour la **facturation hospitalière**, et CareDesk s'adresse à des **cabinets de ville
tunisiens**. Ses 11 672 codes ont une finesse qu'un généraliste n'emploiera jamais, et elle porte des
règles de codage propres au financement des hôpitaux français.

**Trois voies, au choix du produit :**
1. Demander une licence commerciale à l'ATIH ou à l'ANS.
2. Vérifier ce que la Tunisie impose — si le ministère ou la CNAM prescrit une nomenclature, la
   question française devient sans objet.
3. **Une liste courte de motifs de consultation**, construite par le cabinet : deux à trois cents
   entrées couvrant l'essentiel d'une pratique généraliste. Aucune licence, aucun dérivé, et un
   pré-filtrage *plus* précis parce que le vocabulaire est celui du cabinet.

Tout ce qui est construit — import, index, synonymes, contrainte, classement — fonctionne à
l'identique avec trois cents codes qu'avec douze mille. **Le choix de la nomenclature ne remet aucun
développement en cause.**

---

## Décisions arrêtées

- **2026-09-04 — Nommage.** Les éditions restent **Lite** et **Pro**. La capacité IA se nomme
  séparément : « CareDesk Pro, module IA », feature cargo `ia`. Une renomination en Smart / SmartPro
  a été écartée — l'édition de base n'embarque pas le moteur, et le produit se vend sur la fiabilité,
  pas sur la promesse d'intelligence.
- **Identifiants gelés.** `com.caredesk.lite` et `com.caredesk.pro` ne changent jamais : Tauri en
  dérive le répertoire où vit `caredesk.db`. Les modifier viderait la base de tous les cabinets déjà
  équipés.

---

## Ce qui reste interdit, à toutes les étapes

- Aucune interaction médicamenteuse, posologie ou contre-indication **générée** par un modèle.
  Ces alertes viennent de la base curée, ou elles n'existent pas.
- Toute sortie touchant au diagnostic ou à l'ordonnance est une **proposition** validée par le médecin.
- Toute synthèse renvoie à sa source pour vérification.
- L'inférence reste locale. Aucune donnée de santé ne sort du cabinet.
