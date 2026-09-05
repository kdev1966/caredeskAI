#!/usr/bin/env python3
"""Convertit l'archive officielle CISP-2 de l'ANS en fichier importable.

    scripts/cisp2-vers-csv.py <dossier terminologie-cisp-…> [sortie.csv]

La CISP-2 — Classification Internationale des Soins Primaires, publiée par
l'ANS sous **Licence Ouverte v2** — est la nomenclature retenue par CareDesk.
Trois raisons, toutes vérifiées :

  - **Son vocabulaire est celui de la consultation.** Elle a une rubrique
    « Angine aiguë » là où la CIM-10 dit « amygdalite » et la CIM-11 « angine de
    poitrine ». Mesuré : « angine strepto » y trouve `R72`, contre de la
    cardiologie dans les deux autres.
  - **Sa licence est pleinement ouverte** — usage commercial et œuvres dérivées
    autorisés, attribution requise. La CIM-10 FR est en CC BY-NC-ND, la CIM-11
    en CC BY-ND.
  - **Sa taille est celle d'une pratique généraliste** : ~1 400 rubriques, contre
    11 672 pour la CIM-10 FR et 34 492 pour la CIM-11.

L'archive porte trois feuilles exploitées ici :

  rawdatas    la classification et ses libellés français
  synonyms    ~2 600 termes alternatifs officiels — c'est eux qui font que la
              recherche trouve « lumbago » ou « gastro »
  alignments  ~9 900 correspondances vers la CIM-10 de l'OMS, ce qui permet à un
              cabinet de produire un code CIM-10 sans dépendre d'une
              classification sous licence restrictive

Aucune dépendance : un .xlsx est une archive zip de XML, lue ici telle quelle.
"""
import os
import re
import sys
import zipfile
from xml.etree import ElementTree as ET

NS = "{http://schemas.openxmlformats.org/spreadsheetml/2006/main}"
REL = "{http://schemas.openxmlformats.org/officeDocument/2006/relationships}id"


class Classeur:
    """Lecture minimale d'un .xlsx, sans dépendance externe."""

    def __init__(self, chemin: str):
        self.z = zipfile.ZipFile(chemin)
        self.chaines = [
            "".join(t.text or "" for t in si.iter(NS + "t"))
            for si in ET.fromstring(self.z.read("xl/sharedStrings.xml")).iter(NS + "si")
        ]
        rels = {
            r.get("Id"): r.get("Target")
            for r in ET.fromstring(self.z.read("xl/_rels/workbook.xml.rels"))
        }
        self.feuilles = {
            s.get("name"): ("xl/" + rels[s.get(REL)]).replace("xl//", "xl/")
            for s in ET.fromstring(self.z.read("xl/workbook.xml")).iter(NS + "sheet")
        }

    def lire(self, nom: str) -> list:
        sh = ET.fromstring(self.z.read(self.feuilles[nom]))
        lignes = []
        for row in sh.iter(NS + "row"):
            vals = []
            for c in row.iter(NS + "c"):
                v = c.find(NS + "v")
                if v is None:
                    vals.append("")
                elif c.get("t") == "s":
                    vals.append(self.chaines[int(v.text)])
                else:
                    vals.append(v.text or "")
            lignes.append(vals)
        return lignes


def code_cim10(uri: str) -> str:
    """Extrait le code d'une URI OMS.

    Les alignements pointent vers `…/icd/release/10/2016/R52.0` ; seule la
    dernière composante est un code exploitable.
    """
    return uri.rstrip("/").rsplit("/", 1)[-1] if uri else ""


def convertir(dossier: str, sortie: str) -> None:
    xlsx = os.path.join(dossier, "dat", "CGTS_SEM_CISP.xlsx")
    if not os.path.exists(xlsx):
        raise SystemExit(f"introuvable : {xlsx}")

    c = Classeur(xlsx)
    raw = c.lire("rawdatas")
    entetes = raw[0]
    i_code = entetes.index("code")
    i_fr = entetes.index("preferred_fr")
    i_parent_fr = entetes.index("parent_preferred_fr")

    # Synonymes : plusieurs par code.
    synonymes = {}
    for r in c.lire("synonyms")[1:]:
        if len(r) >= 3 and r[1] and r[2]:
            synonymes.setdefault(r[1], []).append(r[2].strip())

    # Alignements. Une rubrique de soins primaires est large : « angine aiguë »
    # recouvre une quinzaine de codes CIM-10. En retenir un arbitrairement — le
    # premier du fichier — afficherait un code faux avec l'autorité d'un code
    # juste, et personne ne le verrait.
    #
    # On ne retient donc l'alignement QUE lorsqu'il est **univoque**. Ailleurs,
    # la colonne reste vide : mieux vaut ne rien proposer qu'induire en erreur.
    tous = {}
    for r in c.lire("alignments")[1:]:
        if len(r) >= 3 and r[1] and r[2]:
            code = code_cim10(r[2])
            if code:
                tous.setdefault(r[1], set()).add(code)
    alignements = {k: next(iter(v)) for k, v in tous.items() if len(v) == 1}
    ambigus = sum(1 for v in tous.values() if len(v) > 1)

    lignes, sans_libelle = [], 0
    for r in raw[1:]:
        if len(r) <= max(i_code, i_fr, i_parent_fr):
            continue
        code = r[i_code].strip()
        libelle = re.sub(r"\s+", " ", r[i_fr]).strip()
        # La racine « ICPC » n'est pas une rubrique : c'est la classification.
        if not code or code == "ICPC":
            continue
        if not libelle:
            sans_libelle += 1
            continue
        chapitre = re.sub(r"\s+", " ", r[i_parent_fr]).strip()
        termes = " ".join(synonymes.get(code, []))
        # Le point-virgule sépare les colonnes : un libellé qui en contient un
        # casserait l'import en silence.
        champs = [
            x.replace(";", ",") for x in (code, libelle, chapitre, termes, alignements.get(code, ""))
        ]
        lignes.append(";".join(champs))

    lignes.sort()
    with open(sortie, "w", encoding="utf-8") as f:
        f.write("# CISP-2 — Classification Internationale des Soins Primaires\n")
        f.write("# Source : ANS, Licence Ouverte v2 (Etalab). Attribution requise.\n")
        f.write("# code;libellé;chapitre;termes de recherche;code CIM-10 aligné\n")
        f.write("\n".join(lignes) + "\n")

    avec_syn = sum(1 for l in lignes if l.split(";")[3])
    avec_ali = sum(1 for l in lignes if l.split(";")[4])
    print(f"  rubriques            {len(lignes)}")
    print(f"  avec synonymes       {avec_syn}")
    print(f"  avec alignement univoque {avec_ali}")
    print(f"  alignement ambigu, laissé vide : {ambigus} rubriques")
    if sans_libelle:
        print(f"  ignorées, sans libellé : {sans_libelle}")
    print(f"  écrit dans           {sortie}")


if __name__ == "__main__":
    if len(sys.argv) < 2:
        raise SystemExit(__doc__)
    convertir(sys.argv[1], sys.argv[2] if len(sys.argv) > 2 else "cisp2.csv")
