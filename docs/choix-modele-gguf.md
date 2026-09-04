# Quel modèle pour CareDesk

**Revue des modèles GGUF — 4 septembre 2026**

| | |
|---|---|
| Contrainte dure | architectures supportées par `candle-transformers` |
| Cible | sidecar Rust, poste serveur Pro |
| Sources | Hugging Face, dépôt candle, conditions d'utilisation citées |
| Documents liés | [`integration-ia.md`](./integration-ia.md) · [`moteur-inference-rust.md`](./moteur-inference-rust.md) · [`sidecar-rust.md`](./sidecar-rust.md) |

Vous avez raison de rouvrir la question, et la réponse va vous surprendre : **un modèle « médical » est
probablement le mauvais choix.** Le modèle de référence du domaine déconseille lui-même son usage en
production médicale, dans sa propre fiche. Et votre architecture à décodage contraint retire au modèle
le besoin de connaissances médicales — elle lui demande de **lire du français et de choisir dans vos
listes**.

---

## 1. La question qu'il faut poser

« Quel modèle médical choisir » présuppose que le modèle doit savoir de la médecine. Dans
l'architecture que vous avez retenue, c'est faux — et c'est une bonne nouvelle.

Reprenez les quatre fonctions de la carte : coder un diagnostic en CIM-10, retrouver une consultation
par le sens, résumer un dossier à partir de vos propres enregistrements, remplir des champs depuis une
phrase. **Dans chacune, la vérité médicale vient de vos données** — la base médicamenteuse curée, la
table CIM-10, l'historique du patient. Le décodage contraint interdit structurellement au modèle de
sortir de ces listes.

Ce que le modèle doit savoir faire se réduit alors à trois choses : **comprendre le français médical
tel qu'un praticien l'écrit** — abrégé, elliptique, parfois fautif ; **suivre une consigne** ; et
**choisir la bonne entrée dans une liste qu'on lui impose**. Aucune de ces trois compétences ne
s'améliore en pré-entraînant un modèle sur PubMed en anglais.

---

## 2. Pourquoi les modèles médicaux sont un piège ici

Trois raisons, dont la première se passe de commentaire. Elle est écrite noir sur blanc dans la fiche
du modèle biomédical ouvert le plus connu, celui-là même qui a été entraîné sur un superordinateur du
CNRS :

> « Nous déconseillons fortement de déployer ce modèle pour de la génération de langage naturel en
> production, ou pour des tâches professionnelles dans le domaine de la santé et de la médecine. »
>
> — Fiche officielle de BioMistral-7B, Hugging Face

**Deuxièmement, l'âge et la langue.** BioMistral-7B repose sur Mistral-7B-Instruct-v0.1, publié en
2023, et le modèle lui-même date de février 2024. Son corpus est PubMed Central, en anglais. Le
français n'y est présent que par une évaluation traduite automatiquement — une mesure de
généralisation, pas un entraînement. Un modèle général de 4 milliards de paramètres publié en 2025 ou
2026 comprend mieux une phrase de médecin tunisien que ce spécialiste anglophone de 7 milliards.

**Troisièmement, ils sont optimisés pour le mauvais examen.** Les modèles médicaux ouverts sont classés
sur des jeux de questions à choix multiples de type concours médical américain. C'est de la
*connaissance d'examen*. Votre besoin est de la *structuration de note clinique en français*. Les deux
compétences n'ont presque rien en commun, et le pré-entraînement continu qui installe la première
dégrade souvent le suivi d'instructions, qui est la seconde.

> **Là où la spécialisation médicale paie vraiment.** Il y a une exception, et elle est importante :
> les encodeurs biomédicaux français, pour la recherche par le sens. Voir la partie 5 — c'est
> exactement l'endroit où un modèle spécialisé bat un modèle général, et il pèse cent fois moins lourd.

---

## 3. Le filtre que personne d'autre n'applique

Les comparatifs de « meilleurs petits modèles » ignorent la seule contrainte qui vous concerne : votre
moteur n'est pas `llama.cpp`. Un GGUF n'est utilisable que si `candle-transformers` sait charger son
architecture. Liste exhaustive relevée dans le dépôt candle :

```
qwen3 · qwen3_moe · qwen2 · gemma3 · llama · mistral · phi3 · glm4 · lfm2
phi · mpt · mixformer · rwkv_v5 · rwkv_v6 · recurrent_gemma · llama2_c
blip · blip_text · moondream · metavoice
```

Conséquence directe et contre-intuitive : **les modèles les plus récents ne sont pas forcément
disponibles pour vous.** Une génération publiée après la dernière version de candle n'a pas
d'implémentation tant que quelqu'un ne l'a pas portée. C'est le prix, annoncé dans la révision
précédente, de posséder son moteur — et il se paie ici, concrètement, dès le choix du modèle.

---

## 4. Les candidats pour la génération

Classés par adéquation à votre cas, pas par puissance brute. La colonne architecture dit si candle sait
le charger aujourd'hui ; c'est éliminatoire.

| Modèle | Taille | Arch. candle | Licence | Français | Verdict |
|---|---|---|---|---|---|
| **Luth-1.7B-Instruct** <br>`kurakurai` | 1,7 Md<br>Q8_0 ≈ 1,8 Go | ✅ `qwen3` | Apache-2.0 | **Spécialisé français** — affinage complet de Qwen3-1.7B sur corpus français, puis fusion avec la base pour préserver l'anglais | **Premier essai** |
| **Qwen3-4B** <br>`Qwen` | 4,0 Md<br>Q4_K_M ≈ 2,5 Go | ✅ `qwen3` | Apache-2.0 | 100+ langues, contexte 32 k natif | **Référence** |
| **Chocolatine-3B** <br>`jpacifico` | 3 Md | ✅ `qwen2` | Apache-2.0 | **Optimisé français par DPO.** La famille se classe dans les premiers du classement LLM FR du gouvernement français | Sérieux |
| Qwen3-1.7B | 1,7 Md | ✅ `qwen3` | Apache-2.0 | 100+ langues — c'est la base de Luth | Témoin |
| Qwen3.5-4B | 4 Md | ⚠️ non listée | Apache-2.0 | 100+ langues, contexte très long | À vérifier |
| SmolLM3-3B <br>`Hugging Face` | 3 Md | ⚠️ non listée | Apache-2.0 | Multilingue, entièrement ouvert | À vérifier |
| Gemma 3 4B <br>`Google` | 4 Md | ✅ `gemma3` | **Gemma Terms** | Bon en français | Licence, voir §6 |
| BioMistral-7B | 7 Md | ✅ `mistral` | Apache-2.0 | Anglais / PubMed. Base de 2023 | ❌ Déconseillé par sa fiche |
| Meditron3-8B | 8 Md | ✅ `llama` | Licence Llama 3.1 | Anglais | ❌ Trop gros, mauvaise langue |

### Pourquoi commencer par le plus petit, et non par le plus fort

Sous décodage contraint, coder un diagnostic n'est pas une tâche de génération : c'est une tâche de
**sélection dans une liste imposée**. Le modèle n'écrit pas « J03.0 », il choisit parmi les seuls
jetons que la grammaire autorise. Un modèle de 1,7 milliard de paramètres qui lit bien le français peut
y suffire — et il tient dans moins de deux gigaoctets, démarre plus vite, et rend la fenêtre
d'inactivité beaucoup plus confortable sur un poste à 8 Go.

La bonne méthode est donc de **partir du plus petit qui passe votre évaluation** et de monter seulement
si la mesure l'exige — l'inverse de la démarche habituelle.

---

## 5. Deux modèles, pas un

L'erreur la plus courante est de chercher un modèle unique. Vos deux besoins sont de natures
différentes, et c'est seulement dans le second que la spécialisation médicale française paie.

### Besoin 1 · génération contrainte → un modèle général qui lit bien le français

Codage CIM-10, remplissage de champs, brouillon de certificat, synthèse de dossier. La vérité vient de
vos tables ; le modèle lit, comprend, et choisit.

**Critères :** français, suivi d'instructions, architecture supportée par candle, licence Apache-2.0,
le plus petit qui passe l'évaluation. Empreinte visée : 1,5 à 2,5 Go quantifié.

### Besoin 2 · recherche par le sens → un encodeur biomédical français

Ici, la spécialisation change tout — et pour un coût dérisoire. Un encodeur ne génère rien : il
transforme un texte en vecteur. Il pèse une centaine de mégaoctets et tourne sans effort.

- **CamemBERT-bio** — pré-entraîné en continu sur 413 millions de mots de français biomédical :
  *notices de médicaments, cas cliniques, thèses*. C'est précisément le registre de vos consultations,
  pas celui de PubMed.
- **DrBERT** (Université d'Avignon) — approche voisine sur le corpus NACHOS.
- **ModernCamemBERT-bio** — architecture ModernBERT, contexte 8 192 jetons, utile pour un document
  clinique long.

Exécution : ONNX via `rten`, en Rust pur. **Licences à vérifier avant intégration.**

---

## 6. Les licences, pour un produit vendu à des cabinets

Vous ne faites pas de la recherche : vous vendez un logiciel installé chez des tiers. La licence du
modèle voyage avec le produit, jusque chez chaque cabinet.

**Apache-2.0** — toute la famille Qwen, Luth, Chocolatine, SmolLM3 — est propre : usage commercial,
redistribution, pas d'obligation transmise à vos clients.

### Le cas Gemma mérite d'être énoncé exactement

J'ai vérifié le texte plutôt que de me fier aux résumés qui circulent, parce que la nuance compte. La
politique d'usage de Google interdit « l'exercice **non autorisé ou sans licence** de toute profession,
y compris médicale ». **Cela ne vise pas un logiciel utilisé par un médecin diplômé** — le prétendre
serait malhonnête.

Ce qui reste problématique est ailleurs : les conditions Gemma imposent une **obligation transmise à
chaque utilisateur en aval** — vous devez faire figurer les restrictions d'usage comme clause opposable
dans votre contrat avec chaque cabinet — et Google conserve un droit de restreindre l'usage, y compris
à distance. Pour un logiciel médical vendu en Tunisie, c'est une complexité contractuelle que
l'Apache-2.0 vous épargne entièrement, à qualité comparable.

---

## 7. Une contrainte technique à ne pas découvrir trop tard

candle charge les types de quantification portés depuis `llama.cpp`, mais son chemin de multiplication
matricielle **déquantifie chaque super-bloc en flottant** avant de le multiplier contre une entrée en
Q8_0. Ce n'est pas le noyau fusionné et écrit à la main que `llama.cpp` utilise pour chaque type de
quantification.

Deux conséquences pratiques :

1. Cela **explique concrètement** l'écart de débit annoncé dans la révision précédente : ce n'est pas
   une intuition, c'est une différence de conception du chemin de calcul.
2. **Le classement habituel des quantifications ne s'applique peut-être pas ici.** Q4_K_M est le
   standard de la communauté parce qu'il est optimisé dans `llama.cpp`, mais dans candle un Q8_0 — plus
   gros sur disque, plus proche du format d'entrée natif — pourrait très bien être plus rapide.

C'est mesurable en une heure, et cela tombe bien : le GGUF de Luth-1.7B n'est publié qu'en Q8_0, BF16
et F16. Le premier essai vous donnera donc le chiffre pour Q8_0 sans effort supplémentaire.

---

## 8. Le seul classement qui vous concerne

Aucun palmarès public ne mesure ce dont vous avez besoin. Ni MMLU, ni le concours médical américain, ni
même les classements français ne disent si un modèle sait coder « angine strepto » écrit à la va-vite
par un médecin de Sfax.

**Construisez votre propre jeu d'évaluation, et il sera petit.** Cinquante à cent diagnostics réels,
tels qu'ils sont écrits dans un cabinet qui utilise déjà CareDesk, avec le code CIM-10 attendu en face.
Une demi-journée de travail avec un médecin, et vous détenez le seul instrument capable de trancher
entre les candidats.

Trois mesures suffisent, et ce sont celles à inscrire dans `cargo test` :

```
1. Justesse    part des diagnostics correctement codés au premier choix,
               sous décodage contraint à la table CIM-10

2. Débit       jetons par seconde sur un processeur de poste serveur réel
               — le chiffre qui décide si l'architecture tient

3. Empreinte   temps de chargement à froid, mémoire résidente au sommet,
               et mémoire rendue après sortie du processus
```

Un point de vigilance propre à votre marché : le corpus d'évaluation doit contenir les **abréviations
et tournures réellement employées en Tunisie**, le mélange français-arabe s'il existe dans les notes,
et les fautes de frappe d'une saisie entre deux patients. Un modèle qui brille sur du français
académique peut échouer sur « angine strepto ». C'est le genre d'écart qu'aucun classement public ne
révèle.

---

## 9. Recommandation

**Charger — Luth-1.7B-Instruct en Q8_0, pour le jalon 0.**
Apache-2.0, architecture `qwen3` que candle sait charger, spécialisé français, 1,8 Go. Il coche toutes
les contraintes dures et c'est le plus petit du lot — donc celui qui rend le verdict le plus
rapidement.

**Comparer — Qwen3-4B et Chocolatine-3B comme témoins.**
Le premier pour mesurer ce qu'apporte la taille, le second ce qu'apporte l'optimisation française.
Trois points de mesure suffisent à savoir où se situe le rendement décroissant.

**Écarter — tous les modèles médicaux, pour ce besoin.**
Anglais, anciens, optimisés pour un examen qui n'est pas le vôtre, et déconseillés en production par
leurs propres auteurs. Ils reviendront peut-être un jour, si un modèle médical *francophone* et récent
paraît — à surveiller, pas à attendre.

**Réserver — un encodeur biomédical français pour le jalon 3.**
CamemBERT-bio ou DrBERT pour la recherche par le sens. C'est la seule place où la spécialisation
médicale est le bon choix, et elle y coûte cent mégaoctets.

### Ce que ce choix ne décide pas

Le modèle est le composant le plus facile à remplacer de toute l'architecture : un fichier, une
grammaire inchangée, un protocole inchangé. **Ne surinvestissez pas dans cette décision** — le moteur,
le superviseur et la table `prescription_line` comptent davantage, et se remplacent bien moins
facilement.

---

*Vérifications faites le 4 septembre 2026 sur les fiches Hugging Face, le dépôt candle et les
conditions d'utilisation citées. Les tailles quantifiées sont des ordres de grandeur ; aucun débit
n'est avancé, il n'existera qu'après le jalon 0. Les licences des encodeurs français restent à
confirmer avant intégration.*

**Sources principales**

- [BioMistral-7B](https://huggingface.co/BioMistral/BioMistral-7B) — fiche officielle et mise en garde citée
- [Luth-1.7B-Instruct-GGUF](https://huggingface.co/kurakurai/Luth-1.7B-Instruct-GGUF) — licence, quantifications disponibles
- [Qwen3-4B](https://huggingface.co/Qwen/Qwen3-4B) — licence, langues, contexte
- [candle-transformers](https://github.com/huggingface/candle/tree/main/candle-transformers/src/models) — architectures quantifiées supportées
- [Gemma Prohibited Use Policy](https://ai.google.dev/gemma/prohibited_use_policy) — texte exact des clauses professionnelles
- [CamemBERT-bio](https://huggingface.co/almanach/camembert-bio-base) · [DrBERT](https://huggingface.co/Dr-BERT/DrBERT-7GB) — encodeurs biomédicaux français
- [Chocolatine-2](https://huggingface.co/jpacifico/Chocolatine-2-14B-Instruct-v2.0.3) — famille française, classement gouvernemental
