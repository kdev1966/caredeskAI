# Où brancher l'IA dans CareDesk

**Revue technique — 4 septembre 2026**

| | |
|---|---|
| Base | commit `a66cdb9` |
| Backend | Rust, 6 927 lignes, 39 tests Pro |
| Frontend | React 19, 9 466 lignes TSX |
| Éditions | Lite · Pro (LAN) |

L'application couvre aujourd'hui le cabinet de bout en bout : patient, agenda, salle d'attente,
consultation, ordonnance, encaissement, CNAM, sauvegarde, LAN. **Ce n'est pas un produit auquel il
manque de l'IA — c'est un produit auquel il manque de la structure de données.** Les quatre gains les
plus nets décrits ici ne demandent aucun modèle, et ce sont eux qui rendent les autres possibles.

---

## 1. Ce que l'application sait déjà faire

Inventaire par domaine, avec la donnée réellement persistée en face. C'est cette colonne « stockage »
qui décide de ce qu'une IA pourra ou ne pourra pas exploiter — pas la richesse de l'écran.

| Domaine | Fonctions en place | Ce qui est réellement stocké | Éd. |
|---|---|---|---|
| **Patients** | CRUD, suppression douce + restauration, détection de doublons (nom, CIN), recherche FTS5 français / arabe, recherche par date de naissance et par n° de fiche `01479/2024` | Table `patient` structurée : 4 régimes CNAM en contrainte `CHECK`, `ref_number` auto `PAT-2026-0001`, index `patient_fts` | Lite+Pro |
| **Allergies & antécédents** | Ajout, modification, suppression ; affichés dans l'onglet Info du dossier | **Texte libre non normalisé.** `allergy` TEXT + sévérité `low/medium/high` ; `condition` TEXT + date | Lite+Pro |
| **Agenda** | Vue jour / semaine, contrôle de disponibilité, RDV récurrents, motifs prédéfinis, plages horaires par médecin avec double séance matin / après-midi, absences, durées configurables par type, impression du planning | `appointment` : 7 statuts dont `arrived`, `in_progress`, `no_show` ; index unique anti-collision ; `arrived_at` horodaté | Lite+Pro |
| **Salle d'attente** | File d'attente temps réel, temps d'attente calculé par patient, passage arrivé → en cours → terminé | Dérivé de `arrived_at` et du statut — **rien n'est archivé** : le temps d'attente n'est jamais écrit | Lite+Pro |
| **Consultation** | Diagnostic, notes, constantes vitales, ordonnance multi-lignes avec autocomplete médicament, modèles d'ordonnance réutilisables, PDF, historique paginé, recherche plein texte *(ajoutée le 4 septembre 2026)* | `consultation` : `diagnosis` et `notes` en texte libre, constantes typées (`blood_pressure`, `weight`, `temperature`, `heart_rate`). **`prescription` = une seule chaîne sérialisée** | Pro |
| **Base médicamenteuse** | Page Vidal, recherche FTS5, fiche détaillée, import depuis fichier XLS | Table `medication` curée et riche : `dci`, `dosage`, `forme`, `classe`, `sous_classe`, `indications`, `tableau`, `laboratoire`, `amm`, générique | Pro |
| **Documents** | Ordonnances, certificats, résultats de labo, comptes rendus ; génération PDF ; ouverture du fichier | `document` ne stocke qu'un **chemin de fichier** et un type. Aucun contenu textuel n'est indexé | Pro |
| **Paiements & CNAM** | Encaissement, remboursement patient, suivi du remboursement CNAM, rapport mensuel, rapport CNAM, statistiques secrétaire | `payment` en TND à 3 décimales ; tarifs conventionnels paramétrables (30 / 45 TND, ticket modérateur 9 / 13,500) | Lite+Pro |
| **Administration** | Comptes et rôles, journal d'audit filtrable, paramètres du cabinet, sauvegardes automatiques avec rotation, export / import de base | `audit_log` : action, table, enregistrement, détails, horodatage | Lite+Pro |
| **Réseau** | Serveur LAN Actix-web, postes clients, sessions actives, test de connexion, proxy | Sessions en mémoire uniquement (jamais sur disque), expiration 30 min | Pro |

---

## 2. Quatre constats qui commandent tout le reste

Ce sont des faits de schéma, pas des opinions de conception. Chacun ferme ou ouvre une famille entière
de fonctions intelligentes.

### Constat 1 — le plus coûteux : l'ordonnance est structurée à la saisie, puis aplatie à l'enregistrement

Le formulaire manipule de vraies lignes — nom, dosage, voie, durée, et même l'identifiant du médicament
choisi dans la base curée. Au moment de sauvegarder, tout est concaténé en une chaîne et le lien vers
le médicament est **perdu** :

```
MedicationLine { name, dosage, route, duration, medicationId }
        ↓  serializeMedications()
"• Augmentin 1g — 2 fois par jour — orale — 6 jours"   // consultation.prescription
```

Conséquence : impossible de savoir ce qu'un cabinet prescrit réellement, de contrôler une interaction,
de renouveler une ordonnance en un clic, ou de rapprocher une prescription de la fiche produit.
**Une table `prescription_line` est le prérequis de la moitié de la carte d'intégration** — et elle ne
demande aucun modèle.

*Emplacement : `src/pages/doctor/PatientView.tsx`, fonction `serializeMedications()`.*

### Constat 2 — le diagnostic n'est ni codé ni contraint

`diagnosis` est un TEXT libre. « Angine bactérienne », « angine strepto », « Angine » sont trois valeurs
distinctes pour la base. Aucune statistique de pathologie, aucun suivi épidémiologique, aucun rappel de
patients concernés n'est possible aujourd'hui.

C'est précisément le cas d'usage où un petit modèle local excelle sans risque : proposer un code dans une
**énumération fermée** (CIM-10), que le médecin accepte ou corrige. La sortie ne peut pas être inventée
puisque le décodage est contraint à la liste.

### Constat 3 — le cabinet produit des données d'exploitation qu'il jette

`arrived_at` permet d'afficher le temps d'attente en direct, mais il n'est jamais archivé. Le statut
`no_show` est enregistré, l'historique des absences existe donc — personne ne s'en sert. Un cabinet qui
saurait que le créneau de 11 h le samedi a 30 % d'absences pourrait surbooker ou rappeler la veille.

À noter : **ce n'est pas de l'IA.** C'est de la statistique sur des données déjà présentes, calculable
en SQL. Le confondre avec de l'IA reviendrait à embarquer 3 Go de modèle pour un `GROUP BY`.

### Constat 4 — les seuls index plein texte couvrent les patients, les médicaments et les consultations

Le socle de récupération existe et il est bon : FTS5 avec tokenizer `unicode61`, donc arabe et français
dans le même index. Restent hors de portée les **documents** (seul le chemin du fichier est stocké,
jamais le contenu) et les **allergies et antécédents** en texte libre non normalisé.

---

## 3. La carte d'intégration

Classée par rapport valeur / effort, pas par sophistication.

La colonne **Volume de saisie** répond directement à l'incertitude qui bloquait la décision :

- `INDÉPENDANT` — apporte autant à un médecin qui écrit cinq mots qu'à un médecin qui dicte un paragraphe ;
- `OTAGE` — sans valeur tant que la question n'est pas tranchée, donc à ne pas construire maintenant ;
- `CRÉE` — ne dépend pas du volume de saisie, il en produit.

Échelles : ●●● fort, ●●○ moyen, ●○○ faible.

| Emplacement | Ce que ça change pour l'utilisateur | Ce qu'il faut techniquement | Valeur | Effort | Risque patient | Volume de saisie |
|---|---|---|---|---|---|---|
| **Codage du diagnostic**<br>`PatientView` · formulaire | Le médecin tape « angine strepto » ; l'application propose `J03.0 Amygdalite streptococcique`. Il valide d'un clic. Le cabinet gagne d'un coup des statistiques de pathologie, un suivi saisonnier, et la capacité de retrouver tous les patients d'une même affection. | Une table CIM-10 (à importer, comme la base médicamenteuse l'a été) + décodage contraint à cette énumération. Modèle 1 à 3 B suffisant. | ●●● | ●●○ | Faible | `INDÉPENDANT` |
| **Recherche par le sens**<br>`Consultations` · historique | « Quels patients ai-je vus pour un problème thyroïdien ? » retrouve aussi les consultations qui disent « hypothyroïdie » ou « TSH élevée ». Le plein texte livré aujourd'hui exige le mot exact ; l'embedding retrouve le sens. | Modèle d'embedding multilingue en ONNX (`ort`, ~100 à 400 Mo), table de vecteurs, recherche hybride combinée au FTS5 déjà en place. **Aucune génération de texte.** | ●●● | ●●○ | Nul | `INDÉPENDANT` |
| **Lecture des documents scannés**<br>`Documents` · résultats de labo | Un bilan sanguin scanné devient cherchable, et ses valeurs remontent dans le dossier au lieu de dormir dans un PDF que personne ne rouvre. | OCR local (Tesseract en sidecar) → texte indexé en FTS5. Extraction des valeurs biologiques dans un second temps, format tabulaire donc contraignable. | ●●● | ●●● | Moyen | `INDÉPENDANT` |
| **Synthèse avant consultation**<br>`TodayPatients` · `PatientView` | Sur un patient suivi depuis des années, cinq lignes avant de l'appeler : motif de la dernière venue, traitement en cours, allergies, ce qui avait été demandé en contrôle. Remplace trois minutes de défilement. | Génération **ancrée** : chaque phrase renvoie à la consultation source, cliquable. Modèle 3 à 4 B sur le poste serveur. Rien n'est écrit en base. | ●●● | ●●○ | Moyen | `OTAGE` |
| **Normalisation des allergies**<br>`PatientView` · onglet Info | « pénicilline », « péni », « allergie aux pénicillines » deviennent une même entrée reliée à une classe thérapeutique. C'est ce qui permet ensuite l'alerte *déterministe* quand on prescrit un médicament de cette classe. | Rattachement à la colonne `classe` de la base médicamenteuse existante. Le modèle ne fait que proposer une correspondance dans une liste fermée. | ●●● | ●●○ | Faible | `INDÉPENDANT` |
| **Dictée médicale**<br>`PatientView` · formulaire | Le médecin parle pendant qu'il examine, au lieu de taper après. C'est la seule fonction de la liste qui **crée** du volume de saisie au lieu d'en dépendre — et donc la seule qui puisse rendre l'extraction narrative rentable. | Whisper local en sidecar (~0,5 à 1 Go). **Réserve sérieuse :** le derja tunisien et le français médical mêlés sont hors distribution pour les modèles courants. À tester avant de promettre quoi que ce soit. | ●●● | ●●● | Moyen | `CRÉE` |
| **Rédaction du certificat**<br>`Documents` · certificats | Certificat d'aptitude, d'arrêt, de repos : brouillon pré-rempli depuis la consultation et les paramètres du cabinet, relu et signé par le médecin. | Génération à gabarit fixe, champs variables contraints. Texte administratif, pas de jugement clinique. | ●●○ | ●○○ | Faible | `INDÉPENDANT` |
| **Recherche médicament en langage courant**<br>`Vidal` | « antibiotique en sirop pour enfant » filtre la base sur classe, forme et indications, au lieu d'exiger le nom commercial exact. | Traduction de la question en **filtres SQL** sur les colonnes curées. Le modèle choisit des filtres, il ne rédige jamais de conseil. | ●●○ | ●●○ | **Élevé si mal cadré** | `INDÉPENDANT` |
| **Extraction narrative**<br>`PatientView` · formulaire | Une phrase dictée remplit constantes, diagnostic et lignes d'ordonnance d'un coup. | Décodage contraint, médicaments limités à la base existante. Techniquement le plus abouti — et **sans valeur si le médecin écrit cinq mots**, puisqu'il ajoute une relecture à une saisie déjà rapide. | ●○○ | ●●● | Moyen | `OTAGE` |

---

## 4. Ce qui rendrait le produit « smart » sans une ligne d'IA

Quatre fonctions qui donneraient au cabinet l'impression d'un logiciel qui comprend son métier. Aucune
n'a besoin d'un modèle, toutes sont déterministes, testables et explicables — et trois d'entre elles
sont des prérequis de la carte ci-dessus.

**Interactions et contre-indications depuis la base curée.** La table `medication` porte déjà `classe`,
`sous_classe`, `tableau` et `indications`. Croisée avec des allergies normalisées, elle produit une
alerte fondée sur des données vérifiées, pas sur une génération. C'est la seule forme d'alerte
médicamenteuse acceptable dans ce produit.

**Structuration de l'ordonnance** (constat 1). Une table `prescription_line` qui conserve
`medication_id`, posologie, voie et durée. Elle débloque le renouvellement en un clic, l'historique
thérapeutique du patient, les statistiques de prescription et l'alerte ci-dessus.

**Prévision des absences** (constat 3). Taux de `no_show` par créneau, par jour de semaine et par
patient, calculé en SQL sur des données déjà là. Affiché comme un indicateur discret sur le créneau au
moment de la prise de rendez-vous.

**Archivage du temps d'attente.** Écrire la durée réelle à chaque passage en consultation. Le cabinet
saurait enfin si ses créneaux de 30 minutes tiennent la réalité — c'est une colonne à ajouter, rien de plus.

---

## 5. Où l'inférence doit vivre

L'édition Pro est déjà une architecture serveur / clients : Actix-web tourne sur un poste, les autres
s'y connectent en LAN. **L'inférence appartient au poste serveur**, jamais aux clients — un poste de
cabinet tunisien, c'est plutôt 8 Go sous Windows avec déjà une webview, et faire tourner un modèle sur
chaque machine serait à la fois impossible et absurde.

Cela fait mécaniquement de l'IA une **fonction Pro**, ce qui est cohérent : consultations, ordonnances
et documents y sont déjà. L'édition Lite peut au mieux recevoir l'embedding de recherche, assez léger
pour un poste unique.

Sur le moteur : kiraLLM est écrit en Go, CareDesk en Rust. Le chemin le moins risqué reste le **sidecar
Tauri** — `bundle.externalBin` est vide aujourd'hui et prévu pour ça. Il préserve l'intégralité du
moteur existant, décodage contraint compris, et permet de valider la valeur métier avant d'envisager une
réécriture en `candle` ou `mistral.rs`.

> Les ordres de grandeur cités (tailles de modèles, empreinte mémoire) sont des estimations issues de
> mesures sur kiraLLM, pas des mesures faites sur CareDesk. Rien n'a encore été exécuté sur un poste de
> cabinet réel.

---

## 6. La ligne à ne pas franchir

### Aucune interaction médicamenteuse, posologie ou contre-indication générée par un modèle

Ces alertes viennent de la base pharmaceutique curée, ou elles n'existent pas. Un modèle de 3 B qui
invente un nom de pièce dans un catalogue produit une gêne ; le même écart sur une posologie pédiatrique
produit un accident. Ce n'est pas un défaut de qualité qu'on corrige à la version suivante.

Corollaires :

- toute sortie touchant au diagnostic ou à l'ordonnance est une **proposition affichée comme telle**,
  jamais un enregistrement direct ;
- toute synthèse renvoie à sa source pour que le médecin puisse vérifier ;
- l'inférence reste locale — un diagnostic ou un numéro CNAM ne quitte pas le cabinet, ce qui exclut
  les API distantes par nature, pas par préférence.

---

## 7. L'ordre recommandé

Chaque étape a de la valeur seule, et prépare la suivante. Aucune ne dépend de la réponse à la question
du volume de saisie — cette question ne devient décisive qu'à l'étape 5.

1. **Structurer l'ordonnance.** Table `prescription_line`, migration des chaînes existantes au mieux,
   conservation du `medication_id`. Sans modèle, sans risque, et prérequis de presque tout le reste.
2. **Alertes déterministes allergie / classe thérapeutique.** Normaliser les allergies contre la base
   curée, puis alerter à la prescription. C'est la fonction qui fera dire au médecin que le logiciel le
   protège — et elle ne génère rien.
3. **Recherche par le sens sur l'historique.** Embeddings ONNX au-dessus du FTS5 livré le 4 septembre
   2026. Premier vrai composant d'IA embarquée, sans génération, donc sans risque clinique.
4. **Codage CIM-10 assisté.** Premier décodage contraint. Transforme le texte libre en donnée
   exploitable et ouvre les statistiques de pathologie.
5. **Mesurer avant de continuer.** À ce stade, les consultations codées disent enfin combien un médecin
   écrit réellement. C'est là — et pas avant — qu'on décide si la dictée et l'extraction narrative
   valent l'investissement.

---

*Revue conduite sur le commit `a66cdb9`, avant toute modification. La recherche plein texte sur
l'historique des consultations mentionnée ici a été livrée depuis, sur la branche
`feat/consultation-fts5`.*

*Non vérifié à ce jour : la réglementation tunisienne applicable aux données de santé. Elle existe, et
mérite d'être regardée avant toute promesse faite à un cabinet.*
