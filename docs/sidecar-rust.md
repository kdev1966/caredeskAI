# Le moteur en sidecar Rust

**Révision d'architecture, deuxième passe — 4 septembre 2026**

| | |
|---|---|
| Révise | le moteur en processus unique |
| Mécanique Tauri | vérifiée sur la documentation v2 |
| Recommandation | **adopter** |
| Documents liés | [`integration-ia.md`](./integration-ia.md) · [`moteur-inference-rust.md`](./moteur-inference-rust.md) |

Oui, et c'est la bonne réponse. Un sidecar **écrit en Rust** garde tout ce que vous vouliez de votre
décision — une seule langue, un seul `cargo test`, llguidance en direct — et supprime le seul risque
qui vous a fait hésiter. **Votre intuition sur le chargement paresseux vise plus juste que vous ne le
dites :** ce n'est pas seulement « ne pas charger si on n'en a pas besoin », c'est la seule façon de
*rendre vraiment la mémoire* au système.

---

## 1. Réponse directe

Rien n'oblige un sidecar à être écrit dans une autre langue. Ma recommandation initiale associait les
deux parce que le binaire disponible était en Go ; c'était une contingence, pas une propriété de
l'architecture. **Un second binaire Rust, membre du même espace de travail cargo, compilé par la même
commande, testé par la même suite** — c'est parfaitement légitime, et c'est ce que je recommande
maintenant.

Ce que vous obtenez alors n'est pas un compromis entre les deux options précédentes : c'est l'union de
leurs avantages. La colonne « ce que ça coûte » de la révision précédente comptait six entrées. Le
sidecar Rust en supprime trois, en atténue deux, et n'en laisse qu'une intacte — celle qui de toute
façon ne dépend pas de l'architecture.

---

## 2. Ce que le sidecar Rust fait à chaque risque

Reprise ligne à ligne de la colonne « ce que ça coûte » du document précédent, plus les deux
contraintes relevées ailleurs.

| Risque en processus unique | Ce qu'en fait le sidecar Rust | Verdict |
|---|---|---|
| Un `panic!` emporte l'application | Le processus enfant meurt seul. Le parent lit un code de sortie, journalise, et affiche « fonction IA indisponible ». L'agenda, la caisse et le dossier patient n'ont rien vu. Un compteur de redémarrages et un disjoncteur suffisent à couvrir le reste. | **Supprimé** |
| Dépassement mémoire sur poste 8 Go | Le système d'exploitation tue l'enfant, pas CareDesk. Mieux : on peut **plafonner la mémoire au niveau de l'OS** — un objet de travail Windows avec limite de mémoire par processus — ce qui est structurellement impossible pour un fil à l'intérieur de son propre processus. | **Supprimé** |
| La mémoire n'est jamais vraiment rendue | Voir la partie 3 : c'est le point le plus important, et celui que votre question visait. | **Supprimé** |
| Temps de compilation et CI alourdis | Le moteur devient un paquet distinct de l'espace de travail. `cargo build -p caredesk` ne le compile pas. La CI courante garde sa vitesse ; le moteur a son propre travail de compilation, mis en cache séparément. | **Supprimé** |
| Version minimale de Rust à monter (1.87 / 1.94) | **La contrainte ne porte plus que sur le paquet du moteur.** `rust-version` est déclaré par paquet : l'application peut rester en 1.77.2, seul `caredesk-infer` exige la version récente. | **Supprimé** |
| Dépendances C++ (whisper, ONNX Runtime) | Elles se confinent dans le moteur. L'application principale reste du Rust pur, avec sa compilation simple. Si la dictée impose un jour `whisper-rs`, la contagion s'arrête à la frontière du processus. | **Supprimé** |
| L'API de candle bouge (version 0.11) | Atténué : la surface exposée devient un protocole que vous contrôlez, pas des types candle disséminés dans le code métier. Une montée de version se teste sur un seul paquet. | Atténué |
| Vous devenez propriétaire du moteur | Inchangé — c'est le prix d'écrire son moteur, quelle que soit sa forme. | Intact |
| Débit des noyaux quantifiés sur CPU | **Intact, et toujours le seul risque décisif.** Le même calcul dans un autre processus va exactement à la même vitesse. Le jalon 0 reste obligatoire, à l'identique. | Intact |

### Ce que le sidecar ajoute, en revanche

| Nouveau coût | Détail |
|---|---|
| **Latence de démarrage à froid** | Chaque réveil du moteur repaie le chargement du modèle depuis le disque. C'est le prix direct du chargement paresseux, et il se règle par la fenêtre d'inactivité — voir partie 5. |
| **Empaquetage et signature d'un second binaire** | Réel mais mécanique : `externalBin` attend un fichier nommé avec le triplet cible, obtenu par `rustc --print host-tuple`. Une étape de compilation croisée par plateforme, et la signature suit celle du paquet. |
| **Un protocole à définir et à versionner** | Les deux binaires sont livrés ensemble, donc la compatibilité est garantie par la livraison. Reste à refuser proprement un moteur de version inattendue — quelques lignes à la poignée de main. |

---

## 3. Le point que votre question visait sans le nommer

Vous écrivez : « on n'aura pas à forcer sur la machine si on n'en a pas besoin ». C'est exact, et la
raison technique est plus forte que l'intuition.

Dans un processus unique, décharger un modèle veut dire libérer des tenseurs. Le `Drop` de Rust rend
alors la mémoire **à l'allocateur** — pas au système d'exploitation. Après avoir manipulé deux
gigaoctets de blocs quantifiés, l'allocateur conserve des arènes fragmentées qu'il ne rend au noyau que
partiellement, et souvent pas du tout sur Windows. Un observateur qui regarde la mémoire résidente de
CareDesk voit une application qui reste grasse, longtemps après que le médecin a fermé la fonction.

**La sortie d'un processus, elle, rend tout. Sans exception et sans nuance :** le noyau récupère
l'intégralité de l'espace d'adressage. C'est la seule garantie de retour à zéro, et elle n'existe
qu'avec un processus séparé.

Pour un logiciel installé sur un poste à 8 Go qui doit rester réactif pour la secrétaire pendant que le
médecin consulte, ce n'est pas un détail d'ingénierie. C'est la différence entre « l'IA était utilisée
ce matin » et « l'IA est utilisée en ce moment ».

---

## 4. Je révise mon propre argument

### Ce que j'ai écrit sur les données de santé était trop fort

Dans le document précédent, j'avançais qu'un diagnostic traversant une frontière de processus « devient
observable par tout ce qui tourne sur la machine ». **C'était vrai de l'hypothèse que je faisais — un
socket local — et faux de l'architecture qu'il faut retenir.**

Avec des tubes anonymes entre parent et enfant, ce que la mécanique Tauri fournit nativement, les
données ne touchent jamais la pile réseau : aucun port ouvert, aucune connexion possible depuis un
autre processus, rien à découvrir par balayage. Le canal n'existe qu'entre ces deux processus-là, et il
disparaît avec eux.

La règle à en tirer, et elle est simple : **stdin et stdout, jamais un socket TCP même local.** Avec
cette règle, mon objection tombe.

---

## 5. Le cycle de vie paresseux

Cinq états, deux minuteurs. Toute la valeur du dispositif tient dans le fait que l'état de repos coûte
réellement zéro — pas « peu », zéro.

| État | Déclencheur | Ce qui se passe | Mémoire |
|---|---|---|---|
| **1 · Absent** | — | Aucun processus. CareDesk tourne comme aujourd'hui, à son poids habituel. | **0 Mo** |
| **2 · Démarrage** | à la demande | Le médecin déclenche une fonction IA. Le parent engendre l'enfant, vérifie le budget mémoire disponible, charge le modèle. | montée en charge |
| **3 · Prêt** | modèle chargé | Modèle résident, grammaires compilées, préfixe système en cache. Les requêtes suivantes sont immédiates. | plein |
| **4 · Inactif** | minuteur | Plus de requête depuis la fenêtre configurée. Le processus vit encore : une reprise est instantanée. | plein |
| **5 · Arrêté** | minuteur | Fin de la fenêtre. Le processus sort, le noyau récupère tout. Retour à l'état 1. | **0 Mo** |

**Le seul réglage qui compte est la durée de la fenêtre d'inactivité**, et il se règle sur le rythme
réel d'un cabinet, pas sur une valeur choisie au hasard. Une consultation dure de quinze à trente
minutes ; les fonctions IA se déclenchent au début — synthèse du dossier — et à la fin — codage du
diagnostic. Une fenêtre trop courte fait repayer le chargement à chaque patient ; trop longue, elle
occupe la mémoire toute la journée.

Deux affinements recommandés dès la première version :

- **Le préchauffage.** Quand la secrétaire passe un patient au statut « arrivé », le poste serveur sait
  qu'une consultation commence dans quelques minutes — c'est le moment de démarrer le moteur, hors du
  chemin critique. L'information existe déjà : `arrived_at` est écrit à cet instant précis.
- **L'extinction de fin de journée.** Au-delà des heures d'ouverture du cabinet, la fenêtre tombe à
  zéro. Les plages horaires sont déjà en base, dans `doctor_schedule`.

### Ce que la séparation permet et qui n'a rien à voir avec la mémoire

**L'annulation devient instantanée et totale.** Le médecin ferme la fenêtre de suggestion : on tue le
processus. En processus unique, annuler une génération demande des points de contrôle coopératifs dans
la boucle, et une opération de tenseur déjà lancée va jusqu'à son terme.

**La priorité d'ordonnancement se règle par processus.** Le moteur tourne en priorité basse : la saisie
de la secrétaire et les requêtes SQLite passent devant, toujours. À l'intérieur d'un seul processus, ce
réglage est bien plus fragile.

---

## 6. L'architecture concrète

Un espace de travail cargo à deux membres. Le moteur ne connaît ni SQLite, ni le métier médical : il
reçoit un contexte et une grammaire, il rend des jetons.

```
caredeskAI/
├── Cargo.toml                nouveau — [workspace] members = ["src-tauri", "infer"]
├── src-tauri/                l'application — rust-version 1.77.2, inchangée
│   ├── src/commands/ai.rs    nouveau — construit les invites depuis SQLite, interprète les sorties
│   ├── src/infer_client.rs   nouveau — superviseur : engendre, surveille, redémarre, éteint
│   └── tauri.conf.json       bundle.externalBin += "binaries/caredesk-infer"
└── infer/                    nouveau paquet — rust-version 1.87, le moteur
    ├── Cargo.toml            candle · llguidance · tokenizers — confinés ici
    └── src/
        ├── main.rs           boucle JSON-Lines sur stdin/stdout
        ├── model.rs          GGUF, budget mémoire, chargement
        ├── session.rs        cache KV, réutilisation de préfixe
        ├── grammar.rs        grammaires reçues du parent, compilées une fois
        └── generate.rs       la couture llguidance ↔ candle
```

Point d'attention : les grammaires sont **dérivées de la base** — noms de médicaments, codes CIM-10.
C'est donc le parent qui les construit depuis SQLite et les transmet au moteur, qui les compile et les
met en cache. Le moteur ne lit jamais la base ; la séparation reste nette.

### Le protocole

Une requête par ligne sur stdin, des événements par ligne sur stdout. Ligne-orienté parce que la
mécanique Tauri livre déjà stdout ligne par ligne.

```
→ {"id":"c1","op":"load","model":"qwen2.5-1.5b-q4.gguf","mem_budget_mb":2600}
← {"id":"c1","ev":"ready","loaded_ms":…,"rss_mb":…}

→ {"id":"c2","op":"generate","prompt":…,"grammar":{"lark":…},"max_tokens":24}
← {"id":"c2","ev":"token","t":"J03"}
← {"id":"c2","ev":"token","t":".0"}
← {"id":"c2","ev":"done","tokens":7,"ms":…}

→ {"id":"c3","op":"cancel","target":"c2"}      // ou, plus simplement : on tue le processus
```

### Les quatre garde-fous

**Le chien de garde par EOF.** Si CareDesk meurt brutalement, le tube se ferme et le moteur lit une fin
de fichier sur stdin. Il sort de lui-même. C'est le moyen le plus sûr de ne jamais laisser un processus
orphelin de deux gigaoctets sur le poste.

**Le disjoncteur.** Trois sorties anormales rapprochées, et le superviseur cesse de redémarrer. Il
affiche un état lisible dans les paramètres, au même endroit que l'état de la base médicamenteuse. Pas
de boucle de redémarrage silencieuse.

**Le plafond mémoire.** Sur Windows, un objet de travail avec limite par processus : le moteur ne peut
pas dépasser son budget, quoi qu'il arrive. Une garantie dure, impossible à obtenir sur un fil interne.

**Les postes clients LAN.** Actix-web tourne dans le parent, qui parle au moteur. Une route
`/api/ai/*` relaie vers le sidecar. Le dividende de la révision précédente est conservé : le travail
reste mince.

---

## 7. Recommandation

**Adoptez le sidecar Rust.** Il conserve intégralement ce qui motivait votre décision — une seule
langue, un seul outillage, llguidance en dépendance directe, une seule culture d'ingénierie — et il
retire du tableau les trois risques les plus désagréables : l'application qui tombe avec le moteur, la
mémoire qui ne revient jamais, et la montée de version minimale imposée à tout le projet.

Le prix se résume à une latence de démarrage à froid et à une étape d'empaquetage. La première se
pilote par la fenêtre d'inactivité et le préchauffage sur `arrived_at` ; la seconde est un script de
compilation croisée écrit une fois.

Une remarque de méthode, qui vaut au-delà de ce choix : c'est un paragraphe sur les risques qui vous a
fait revenir sur la solution, et le résultat est une architecture meilleure que les deux précédentes.
Le moment de payer une révision, c'est maintenant — avant qu'une ligne du moteur soit écrite.

---

## 8. Ce que ça change dans les jalons

**Jalon 0 — inchangé dans son but, élargi d'une mesure.**
Le paquet `infer` en binaire autonome, un GGUF chargé, une génération contrainte, les jetons par
seconde mesurés. Le débit reste le critère de décision.
*Ajout :* mesurer aussi le **temps de chargement à froid** et la **mémoire résidente au repos après
sortie**. Ces deux chiffres décident la fenêtre d'inactivité, et le second vérifie la promesse du
retour à zéro.

**Jalon 0 bis — le superviseur, avant toute fonction métier.**
Engendrer, surveiller, redémarrer, éteindre sur inactivité, sortir sur EOF, disjoncter. Écrit et testé
une fois, avant la première fonction visible — parce que c'est la pièce dont dépend la promesse de
fiabilité, et qu'on ne la rajoute pas après coup.

**Jalons 1 à 4 — identiques.**
Codage CIM-10, sessions et cache de préfixe, recherche par le sens, exposition aux postes clients. Le
contenu ne change pas — seule l'adresse du moteur change, et elle est derrière le superviseur.

### Et ce qui ne change toujours pas

La table `prescription_line` reste le premier chantier, avant tout moteur. Les alertes médicamenteuses
restent déterministes et issues de la base curée. Aucune sortie de modèle ne devient un enregistrement
sans validation du médecin. Le débit CPU reste le seul chiffre capable d'invalider l'ensemble, et il
n'a toujours pas été mesuré.

---

*Mécanique Tauri vérifiée sur la documentation v2 : `bundle.externalBin`, nommage par triplet cible
obtenu via `rustc --print host-tuple`, et pilotage depuis Rust par `tauri_plugin_shell::ShellExt` avec
des événements `CommandEvent::Stdout` ligne par ligne. Ce greffon n'est pas encore dans les dépendances
du projet ; il sera à ajouter.*

*Aucun chiffre de performance, de latence ou de mémoire n'est avancé ici. Ils sont tous à produire au
jalon 0, sur un poste représentatif.*
