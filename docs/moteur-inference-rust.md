# Moteur d'inférence Rust natif

**Révision d'architecture — 4 septembre 2026**

| | |
|---|---|
| Remplace | l'option sidecar Go de la revue précédente |
| Cible | Windows 8 Go, poste serveur Pro |
| Versions | relevées sur crates.io le 4 septembre 2026 |
| Document lié | [`integration-ia.md`](./integration-ia.md) — la carte des emplacements |

Décision prise : pas de sidecar Go. Le moteur s'écrit en Rust, dans le binaire CareDesk, kiraLLM
servant de référence conceptuelle. **Cette décision est meilleure que je ne l'avais jugée** — parce
que la pièce que je pensais la plus risquée, le décodage contraint, est justement celle qui est la
mieux servie en Rust. Le vrai coût est ailleurs : dans les noyaux de calcul CPU, et il se mesure
avant de s'engager.

---

## 1. Ce que je révise, et pourquoi

Je recommandais le sidecar pour une raison précise : préserver le décodage contraint de kiraLLM sans
le réécrire. C'était le point dur. En vérifiant l'état réel de l'écosystème plutôt qu'en me fiant à ma
mémoire, ce point dur a disparu.

**llguidance** — la bibliothèque de décodage contraint développée pour *guidance* — est écrite en Rust,
publiée sur crates.io en version 1.8.0 mise à jour le 11 août 2026, sous licence MIT. Ce n'est pas un
portage approximatif : c'est l'implémentation de référence, et les liaisons Python en sont des clientes.
En Rust vous consommez la bibliothèque native ; en Go, vous auriez consommé une réimplémentation.

Autrement dit, la partie de kiraLLM qui vous intéresse le plus — **garantir que le modèle ne peut pas
inventer un médicament ou un code CIM-10 hors liste** — est mieux outillée dans la langue que vous avez
choisie que dans celle que vous quittez. La décision n'est pas un compromis, c'est un alignement.

Ce qui reste vrai de mes réserves se déplace sur un seul terrain : **la vitesse des noyaux de calcul
quantifiés sur CPU**. C'est là que `llama.cpp` a dix ans d'assembleur AVX d'avance, et c'est la seule
chose à mesurer avant de s'engager pour de bon.

---

## 2. L'écosystème réel, vérifié aujourd'hui

Versions, dates de mise à jour et licences relevées sur crates.io le 4 septembre 2026. La colonne
verdict tranche selon un critère unique : **est-ce du Rust pur ?** Une caisse qui enveloppe du C++
réintroduit exactement la complexité de compilation que vous cherchez à éliminer.

| Caisse | Rôle | Version | Dernière MAJ | Licence | Verdict |
|---|---|---|---|---|---|
| **candle-core**<br>**candle-transformers** | Moteur de tenseurs et modèles quantifiés. Lit directement le **GGUF** : `quantized_llama`, `quantized_qwen2`, `quantized_glm4`… | 0.11.0 | 2026-06-26 | MIT / Apache-2.0 | **Socle** |
| **llguidance** | Décodage contraint : grammaires Lark, schémas JSON, expressions régulières → masque de jetons par étape | 1.8.0 | 2026-08-11 | MIT | **Pièce maîtresse** |
| **tokenizers** | Tokenisation Hugging Face, implémentation Rust native (30 M de téléchargements) | 0.23.2 | 2026-09-03 | Apache-2.0 | **Socle** |
| **hf-hub** | Téléchargement et cache des poids de modèles | 1.0.0 | 2026-07-10 | Apache-2.0 | Utile |
| **rten** | Exécution ONNX **écrite en Rust** — voie recommandée pour les embeddings de recherche | 0.26.0 | 2026-08-29 | MIT / Apache-2.0 | **Embeddings** |
| `ort` | Liaisons ONNX Runtime (Microsoft) | *aucune stable* — 2.0 en RC prolongée | 2026-07-28 | MIT / Apache-2.0 | ⚠ C++ embarqué |
| `fastembed` | Embeddings clé en main — mais s'appuie sur `ort`, donc sur ONNX Runtime en C++ | 6.0.2 | 2026-08-27 | Apache-2.0 | ⚠ Transitif C++ |
| `mistralrs` | Moteur de plus haut niveau, multi-modèles | 0.8.1 | 2026-04-02 | MIT | ⚠ Lourd, moins suivi |
| `whisper-rs` | Transcription vocale | 0.16.0 | 2026-03-12 | Unlicense | ✗ Liaisons whisper.cpp |

### ⚠ Conséquence immédiate : la version minimale de Rust doit monter

`Cargo.toml` déclare aujourd'hui `rust-version = "1.77.2"`. llguidance exige **1.87**, et rten **1.94**.
C'est un changement réel, à assumer explicitement : il touche la CI GitHub Actions et tout poste de
développement. Ce n'est pas bloquant — la chaîne installée sur cette machine est en 1.98.1 — mais il
faut le décider, pas le subir.

Second effet : la dictée vocale, seule fonction de la carte précédente qui *crée* du volume de saisie,
n'a pas d'implémentation Rust pure aujourd'hui. `whisper-rs` enveloppe du C++. Il faudra soit accepter
cette exception, soit repousser la dictée — à trancher plus tard, elle n'est pas sur le chemin critique.

---

## 3. Ce que la décision change concrètement

### Écarté — sidecar Go

```
CareDesk.exe  (Tauri · React · SQLite)
      ╎
      ╎  ← frontière de processus : sérialisation JSON, socket local ou stdio
      ╎
kirallm.exe   (Go · modèle résident)

à gérer soi-même : démarrage, arrêt, processus orphelin au crash, port occupé,
signature et notarisation d'un second binaire, deux chaînes de compilation en CI
```

### Retenu — Rust natif

```
CareDesk.exe  (Tauri · React · SQLite · Actix en Pro)
   └── module infer          candle · llguidance · tokenizers
   └── état Tauri partagé    Mutex<Option<Engine>>, chargement paresseux, déchargement
   └── accès direct SQLite   récupération et inférence dans le même processus

un binaire, un installateur, une chaîne de compilation
```

Le détail qui compte pour un logiciel de santé : dans le premier schéma, chaque question posée au
modèle traverse une frontière de processus. Un diagnostic sérialisé en JSON sur un socket local reste
local, mais il devient observable par tout ce qui tourne sur la machine. Dans le second, il ne quitte
jamais la mémoire du processus.

---

## 4. Pour et contre, sans complaisance

### Ce que vous gagnez

**Un seul artefact à livrer.** Un binaire, un installateur, une signature. Le sidecar aurait imposé un
binaire Go par plateforme dans `externalBin`, sa propre notarisation macOS et sa propre signature
Windows — pour un produit vendu à des cabinets, c'est du support en moins.

**Le décodage contraint est de première classe.** llguidance en dépendance directe, sans passerelle.
Grammaire compilée une fois, masque de jetons calculé en microsecondes, et **saut de jetons** : les
caractères imposés par la grammaire sont émis sans passer par le modèle. Sur une sortie très contrainte
— un code CIM-10, un nom de médicament — une part importante des jetons ne coûte rien.

**La récupération et l'inférence partagent la même mémoire.** Le module d'inférence lit la base SQLite
directement, dans la même transaction si besoin. Pas de service à interroger pour reconstruire un
contexte : la synthèse de dossier lit `consultation`, `patient_allergy` et l'index FTS5 sans un octet
de sérialisation.

**L'inférence hérite du serveur LAN existant.** En édition Pro, Actix-web tourne déjà sur le poste
serveur. Le moteur vit dans le même processus : exposer l'inférence aux postes clients devient une
route de plus, avec l'authentification et les sessions déjà en place. C'est l'argument le plus
sous-estimé de la décision.

**Une seule culture d'ingénierie.** `cargo test` couvre l'inférence comme le reste. Le typage, la
gestion d'erreur, les conventions du dépôt s'appliquent au moteur. Pas de second langage à maintenir,
à recruter, ni à déboguer à trois heures du matin.

**Licences propres.** MIT et Apache-2.0 sur toute la chaîne retenue. Rien qui contamine un produit
commercial fermé.

### Ce que ça coûte

**Les noyaux CPU quantifiés sont le point faible.** *C'est le risque principal, et le seul qui puisse
invalider la décision.* candle implémente les noyaux quantifiés en Rust ; `llama.cpp` les a écrits et
réécrits en intrinsèques AVX2 et AVX-512 pendant des années. Sur un poste de cabinet sans GPU, l'écart
se paie en jetons par seconde. Je n'avance aucun chiffre : il dépend du modèle, de la quantification et
du processeur, et il se mesure en une journée.

**Vous devenez propriétaire du moteur.** Chaque nouvelle famille de modèles doit exister dans
`candle-transformers` ou être portée par vous. Ce que `llama.cpp` supporte le jour de la sortie d'un
modèle peut demander des semaines côté candle — ou ne jamais venir.

**Le temps de compilation et la CI.** candle et ses dépendances alourdissent sensiblement une
compilation déjà longue. Le workflow GitHub Actions actuel compile Lite et Pro ; il faudra une mise en
cache sérieuse de `~/.cargo` et de `target/`, et probablement une feature `ia` désactivée par défaut
pour que la CI courante reste rapide.

**Un crash du moteur emporte l'application.** C'est le prix du processus unique. Un `panic!` dans une
opération de tenseur, un dépassement mémoire sur un poste à 8 Go, et c'est CareDesk qui tombe — pas
seulement l'IA. Il faut isoler : fil dédié, `catch_unwind` aux frontières, budget mémoire vérifié
*avant* de charger un modèle, refus propre plutôt qu'échec brutal.

**L'API de candle bouge.** Version 0.11 : le numéro majeur zéro n'est pas décoratif. Les montées de
version cassent. À épingler strictement et à ne monter que délibérément, avec les tests pour le prouver.

**Vous réécrivez ce que kiraLLM savait déjà faire.** Sessions, cache de préfixe, gabarit de
conversation, portes d'inférence : ce sont des semaines de mise au point déjà payées une fois, à
repayer. La partie suivante liste exactement ce qui est à écrire.

---

## 5. Ce qu'il reste à écrire

candle fournit le calcul et les modèles ; il ne fournit pas un moteur de service. Voici la frontière
exacte entre ce que vous récupérez et ce qui est à votre charge. La colonne difficulté n'est pas un
délai — c'est la profondeur du sujet (●○○ faible, ●●● élevée).

| Composant | Ce que candle donne | Ce qui reste à votre charge | Difficulté |
|---|---|---|---|
| **Chargement du modèle** | `gguf_file::Content` puis `ModelWeights::from_gguf` : lecture des métadonnées, des tenseurs quantifiés, construction des couches | Choix du fichier, vérification d'intégrité, budget mémoire avant chargement, chargement paresseux et déchargement | ●○○ |
| **Boucle de génération** | `forward()` par pas, `LogitsProcessor` avec température, top-k, top-p | Gestion du contexte, critères d'arrêt, jetons spéciaux, diffusion progressive vers l'interface | ●○○ |
| **Décodage contraint** | `sample_f(logits, \|probs\| …)` — un point d'accroche officiel pour modifier les probabilités avant tirage | Assemblage avec llguidance : compiler la grammaire, appliquer le masque, consommer le jeton, gérer le saut de jetons | ●●○ |
| **Gabarit de conversation** | *Rien* | ChatML ou équivalent selon le modèle, à écrire et à tester — une erreur ici dégrade la qualité sans lever d'erreur | ●○○ |
| **Sessions et cache de préfixe** | `kv_cache` par couche, réinitialisable | **Tout le reste.** Réutiliser le préfixe système entre deux requêtes, invalider correctement, borner la mémoire. C'est le composant le plus subtil et le plus rentable | ●●● |
| **Concurrence et ordonnancement** | *Rien* | Une seule inférence à la fois, file d'attente, annulation, bornage des fils rayon pour ne pas affamer l'interface et la base | ●●○ |
| **Distribution du modèle** | `hf-hub` pour le téléchargement | Un cabinet peut être hors ligne. **Réutilisez le schéma de l'import XLS de la base médicamenteuse** : sélection d'un fichier local, vérification, installation. Le geste existe déjà dans le produit | ●○○ |

---

## 6. La couture centrale

Tout le projet tient sur une jonction : le masque de jetons de llguidance appliqué aux probabilités de
candle. Les deux bibliothèques exposent exactement ce qu'il faut pour que cette jonction tienne en
quelques lignes.

```rust
// Esquisse d'intégration — illustre la jonction, n'a pas été compilée.

// Une fois, au démarrage : la grammaire est compilée avec le vocabulaire du modèle.
let factory = ParserFactory::new(&tokenizer_env, ...)?;
let grammar = TopLevelGrammar::from_lark(CIM10_GRAMMAR);   // énumération fermée
let mut matcher = Matcher::new(factory.create_parser(grammar)?);

// À chaque pas de génération :
let logits = model.forward(&input, index_pos)?;
let mask   = matcher.compute_mask()?;          // SimpleVob : bitset des jetons permis

let token = logits_processor.sample_f(&logits, |probs| {
    // Le point d'accroche officiel de candle. Tout ce que la grammaire
    // interdit est mis à zéro : le tirage ne peut plus le choisir.
    for id in 0..probs.len() {
        if !mask.is_allowed(id as u32) { probs[id] = 0.0; }
    }
})?;

matcher.consume_token(token)?;
// Si la grammaire impose la suite, elle est émise sans repasser par le modèle.
if let Some(forced) = matcher.compute_ff_tokens() { emit(forced); }
```

### Pourquoi c'est la bonne nouvelle de cette révision

Ce n'est pas un filtre appliqué après coup sur du texte produit librement — c'est une contrainte
appliquée **avant le tirage**, à chaque jeton. Un médicament absent de votre base n'est pas rejeté
après génération : il n'est jamais générable. C'est exactement la garantie qu'exige un logiciel de
santé, et elle est structurelle, pas probabiliste.

Corollaire pratique : vos grammaires se dérivent des données que vous possédez déjà — la colonne `nom`
de la table `medication`, la liste des codes CIM-10 une fois importée, les valeurs autorisées de
`insurance_type`. La base curée devient la spécification du décodeur.

---

## 7. Où ça vit dans le dépôt

Le schéma suit les conventions existantes : un module par domaine sous `commands/`, les structures sous
`models/`, et une feature cargo qui isole tout — comme `pro` le fait déjà.

```
src-tauri/
├── Cargo.toml            features : pro, ia = ["dep:candle-core", "dep:llguidance", …]
├── src/
│   ├── infer/            nouveau — le moteur, sans rien savoir du métier
│   │   ├── mod.rs        Engine : chargement, déchargement, budget mémoire
│   │   ├── model.rs      GGUF → ModelWeights, détection du jeu d'instructions
│   │   ├── session.rs    cache KV, réutilisation de préfixe, bornage
│   │   ├── grammar.rs    grammaires générées depuis la base : médicaments, CIM-10
│   │   ├── generate.rs   la boucle, la couture llguidance ↔ candle
│   │   └── queue.rs      une inférence à la fois, annulation, fil dédié
│   ├── commands/
│   │   └── ai.rs         nouveau — commandes Tauri, validation de session, journal d'audit
│   ├── server.rs         + routes /api/ai/* pour les postes clients LAN
│   └── db.rs             + migration : table des codes CIM-10
```

Deux règles de conception à tenir dès le premier jour.

**Le module `infer` ne connaît rien au métier médical** : il reçoit un contexte et une grammaire, il
rend des jetons. Toute la connaissance clinique vit dans `commands/ai.rs`, qui construit les invites
depuis SQLite et interprète les sorties. Cette séparation est ce qui rendra le moteur testable sans
base et le métier testable sans modèle.

**Et la feature `ia` reste désactivée par défaut**, exactement comme `pro`. La suite Lite continue de
compiler et de tourner en quelques secondes ; personne ne paie le coût de compilation du moteur tant
qu'il ne travaille pas dessus. Attention au piège déjà rencontré cette semaine : un `cargo test` nu ne
compilera pas les tests du moteur. La commande de validation devient `cargo test --features "pro ia"`,
et cela doit être écrit dans le `CLAUDE.md` le jour où la feature apparaît.

---

## 8. Risques et parades

| Risque | Ce qui se passe si on l'ignore | Parade |
|---|---|---|
| **Débit CPU insuffisant** | Une synthèse de dossier prend trente secondes ; le médecin ne l'utilise plus après la première semaine | **Mesurer d'abord**, sur le processeur réel d'un poste de cabinet. Si l'écart avec llama.cpp est rédhibitoire, réduire la taille du modèle avant de renoncer à l'architecture |
| **Mémoire sur poste 8 Go** | Windows commence à paginer, toute l'application devient lente, y compris l'agenda | Budget vérifié avant chargement, refus explicite et lisible plutôt qu'un plantage, déchargement après inactivité, modèle plafonné pour l'usage visé |
| **Panique dans un calcul de tenseur** | CareDesk se ferme pendant une consultation | Fil dédié, `catch_unwind` à la frontière, dégradation en « fonction IA indisponible » sans toucher au reste du produit |
| **Rupture d'API candle** | Une montée de version bloque une livraison | Version épinglée à l'exacte, montée délibérée, tests d'inférence dans `cargo test` |
| **Modèle absent ou corrompu** | La fonction échoue sans que personne comprenne pourquoi | Empreinte vérifiée à l'installation, état visible dans les paramètres — au même endroit que l'état de la base médicamenteuse |
| **Dérive du périmètre** | Le moteur fonctionne, et la tentation vient de lui faire produire des conseils cliniques | L'interdit de la revue précédente reste entier : aucune interaction ni posologie générée. Le moteur ne fait que *choisir dans des listes que vous contrôlez* |

---

## 9. Par où commencer

Le premier jalon n'est pas une fonction pour l'utilisateur : c'est une mesure. Tant qu'on ne sait pas
ce que candle rend sur un processeur de bureau tunisien, tout le reste est une hypothèse.

**Jalon 0 — Le squelette qui marche, et le chiffre qui décide.**
Feature `ia`, module `infer` minimal, un GGUF de petite taille chargé, une génération contrainte à une
énumération de trois valeurs, un test `cargo` qui mesure les jetons par seconde. Rien d'exposé à
l'interface.
*Critère de décision :* le débit obtenu sur un processeur comparable à celui d'un poste serveur de
cabinet. Si le chiffre tient, on continue ; s'il ne tient pas, on l'a appris pour le coût d'un
squelette et non d'un produit.

**Jalon 1 — Codage CIM-10 assisté, de bout en bout.**
Import de la table CIM-10, grammaire dérivée de cette table, commande Tauri, proposition affichée dans
le formulaire de consultation et validée par le médecin. C'est la fonction la plus sûre de toute la
carte : énumération fermée, décodage contraint pur, risque patient faible, et indépendante du volume de
saisie.

**Jalon 2 — Sessions et cache de préfixe.**
À faire une fois la première fonction en service, quand on sait quels préfixes se répètent réellement.
Le composant le plus subtil de la liste, et celui qui transforme la réactivité perçue.

**Jalon 3 — Recherche par le sens, via rten.**
Embeddings ONNX en Rust pur au-dessus de l'index FTS5 livré cette semaine. Aucune génération, donc
aucun risque clinique — et cela valide la seconde moitié de l'écosystème.

**Jalon 4 — Exposition aux postes clients.**
Routes `/api/ai/*` sur le serveur Actix existant. Le travail est mince précisément parce que le moteur
vit dans le même processus — c'est le dividende de la décision.

---

## Ce qui ne change pas

Cette révision porte sur le *comment*, pas sur le *quoi*. Les priorités de la revue précédente tiennent
intégralement : la table `prescription_line` reste le premier chantier, les alertes médicamenteuses
restent déterministes et issues de la base curée, et aucune sortie de modèle ne devient un
enregistrement sans validation du médecin.

Un moteur d'inférence excellent posé sur une ordonnance stockée en chaîne de caractères ne produit rien
d'exploitable. **L'ordre reste : structurer d'abord, inférer ensuite.**

---

*Versions des caisses relevées sur crates.io le 4 septembre 2026 ; API de candle et de llguidance
vérifiées sur leur documentation courante. Aucun chiffre de performance n'est avancé dans ce document :
rien n'a encore été exécuté sur un poste de cabinet, et le jalon 0 existe précisément pour produire
cette mesure.*
