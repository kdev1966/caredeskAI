# Nomenclature livrée avec CareDesk

## CISP-2 — Classification Internationale des Soins Primaires

`cisp2-2019-05.csv` — 1 433 rubriques, 686 avec synonymes officiels,
211 avec un alignement univoque vers la CIM-10.

**Source :** Agence du Numérique en Santé (ANS), Serveur Multi-Terminologies,
version 2019-05, export du 24 mars 2025.
<https://smt.esante.gouv.fr/terminologie-cisp/>

**Licence : Licence Ouverte v2.0 (Etalab).** Elle autorise la réutilisation
libre, y compris commerciale, et les œuvres dérivées, **sous réserve de
mentionner la paternité** — ce que fait ce fichier et ce que doit faire toute
interface qui l'expose.
<https://github.com/etalab/licence-ouverte/blob/master/LO.md>

C'est cette licence qui permet de **livrer la nomenclature avec le produit**.
La CIM-10 FR (CC BY-NC-ND) et la CIM-11 (CC BY-ND) ne l'auraient pas permis :
la première interdit l'usage commercial, la seconde les œuvres dérivées.

## Pourquoi la CISP-2 plutôt qu'une classification hospitalière

Elle est écrite dans le vocabulaire de la consultation. Mesuré sur la même
recherche, « angine strepto » :

| Nomenclature | Premier résultat |
|---|---|
| CIM-10 FR | `I20` Angine de **poitrine** — cardiologie |
| CIM-11 | `BA40` Angine de **poitrine** — cardiologie |
| **CISP-2** | **`R72` Streptococcie pharyngée** |

Et sa taille est celle d'une pratique généraliste : 1 433 rubriques, contre
11 672 pour la CIM-10 FR et 34 492 pour la CIM-11.

## Régénérer ce fichier

    scripts/cisp2-vers-csv.py <dossier terminologie-cisp-…> src-tauri/assets/cisp2-2019-05.csv

Le dossier source se télécharge sur le Serveur Multi-Terminologies après
inscription gratuite.

## Alignements CIM-10 : pourquoi tant de colonnes vides

Une rubrique de soins primaires est large : « angine aiguë » recouvre une
quinzaine de codes CIM-10. Le convertisseur **ne retient l'alignement que
lorsqu'il est univoque** — 211 cas sur 686 possibles. Afficher un code choisi
arbitrairement parmi quinze lui donnerait l'autorité d'un code juste, et
personne ne verrait l'erreur.
