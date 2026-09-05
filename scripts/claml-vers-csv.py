#!/usr/bin/env python3
"""Convertit une classification ClaML en fichier importable par CareDesk.

ClaML est le format d'échange standard des classifications médicales. Ce script
en extrait ce dont le pré-filtrage a besoin — un code, un libellé, un chapitre —
et rien de plus.

    scripts/claml-vers-csv.py <fichier.xml> [sortie.csv]

Choix de conversion, tous délibérés :

  - **Seules les catégories sont retenues** (`kind="category"`). Les chapitres et
    les blocs sont des regroupements : proposer « J00-J06 » à un médecin qui
    code une angine n'aurait aucun sens.
  - **Le libellé retenu est le `preferred`.** Les rubriques d'inclusion et
    d'exclusion enrichiraient la recherche, mais elles ne sont pas des libellés
    de code : les mélanger produirait des propositions trompeuses.
  - **Le chapitre est résolu en remontant la chaîne des `SuperClass`.** Il sert
    à situer un code dans l'interface, pas à le choisir.

Aucune transformation du texte : les libellés officiels sont recopiés tels
quels. Abréger ou normaliser une nomenclature médicale se fait plus tard, au
moment de l'affichage, et de façon réversible.
"""
import sys
import xml.etree.ElementTree as ET


def texte(element) -> str:
    """Texte d'un Label, balises internes aplaties.

    Les libellés ClaML contiennent des <Reference> et des <Term> ; seul le texte
    nous intéresse. `itertext` les traverse sans les perdre.
    """
    return " ".join("".join(element.itertext()).split())


def convertir(chemin_xml: str, chemin_sortie: str) -> None:
    racine = ET.parse(chemin_xml).getroot()

    classes = {}          # code -> {kind, libelle, superclasses}
    for cls in racine.iter("Class"):
        code = cls.get("code")
        if not code:
            continue
        libelle = ""
        for rubric in cls.findall("Rubric"):
            if rubric.get("kind") == "preferred":
                label = rubric.find("Label")
                if label is not None:
                    libelle = texte(label)
                break
        classes[code] = {
            "kind": cls.get("kind", ""),
            "libelle": libelle,
            "parents": [s.get("code") for s in cls.findall("SuperClass") if s.get("code")],
        }

    def chapitre_de(code: str, vus=None) -> str:
        """Remonte jusqu'au chapitre. Les cycles sont impossibles dans une
        classification bien formée — on s'en protège quand même : un fichier
        abîmé ne doit pas faire boucler l'outil indéfiniment."""
        vus = vus or set()
        if code in vus or code not in classes:
            return ""
        vus.add(code)
        c = classes[code]
        if c["kind"] == "chapter":
            return c["libelle"]
        for parent in c["parents"]:
            trouve = chapitre_de(parent, vus)
            if trouve:
                return trouve
        return ""

    lignes, sans_libelle = [], 0
    for code, c in classes.items():
        if c["kind"] != "category":
            continue
        if not c["libelle"]:
            sans_libelle += 1
            continue
        # Le séparateur est le point-virgule : un libellé qui en contiendrait un
        # casserait l'import en silence. Aucun n'en contient dans la CIM-10, mais
        # on vérifie plutôt que de le supposer.
        if ";" in c["libelle"]:
            raise SystemExit(f"libellé contenant un point-virgule : {code} — {c['libelle']}")
        lignes.append(f"{code};{c['libelle']};{chapitre_de(code)}")

    lignes.sort()
    with open(chemin_sortie, "w", encoding="utf-8") as f:
        f.write(f"# Converti depuis {chemin_xml.split('/')[-1]}\n")
        f.write("# code;libellé;chapitre\n")
        f.write("\n".join(lignes) + "\n")

    print(f"  classes lues       {len(classes)}")
    print(f"  catégories retenues {len(lignes)}")
    if sans_libelle:
        print(f"  ignorées, sans libellé préféré : {sans_libelle}")
    print(f"  écrit dans          {chemin_sortie}")


if __name__ == "__main__":
    if len(sys.argv) < 2:
        raise SystemExit(__doc__)
    convertir(sys.argv[1], sys.argv[2] if len(sys.argv) > 2 else "cim10.csv")
