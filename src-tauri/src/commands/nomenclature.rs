//! Pré-filtrage déterministe de la nomenclature de diagnostic.
//!
//! Cette étape n'emploie aucun modèle. Elle réduit une nomenclature de
//! plusieurs centaines ou milliers de codes à une poignée de candidats
//! pertinents, à partir du texte que le médecin a écrit.
//!
//! **Le module ne présuppose aucune classification.** Le produit retient la
//! CISP-2 — mesuré : « angine strepto » y trouve `R72 streptococcie pharyngée`,
//! là où la CIM-10 et la CIM-11 renvoyaient toutes deux de l'angine de poitrine.
//! Mais un cabinet peut en charger une autre, et la colonne `nomenclature` évite
//! qu'un second import se mélange silencieusement au premier.
//!
//! **Pourquoi c'est indispensable.** Un modèle ne peut pas choisir un code s'il
//! ignore ce que ce code désigne — mesuré au banc du jalon 0.6 : sur vingt codes
//! présentés sans leur libellé, la réponse était fausse ; avec les libellés, elle
//! était juste. Mais aucune invite ne peut porter les milliers de libellés de la
//! CIM-10. Il faut donc restreindre avant de demander.
//!
//! L'enchaînement visé :
//! **FTS5 restreint → le modèle choisit → la grammaire garantit → le médecin valide.**

use crate::db::DbState;
use serde::{Deserialize, Serialize};
use tauri::State;

#[derive(Debug, Serialize, Deserialize, Clone, PartialEq)]
pub struct CodeDiagnostic {
    pub code: String,
    pub libelle: String,
    pub chapitre: Option<String>,
    /// Code CIM-10 correspondant, quand la nomenclature fournit l'alignement.
    /// Permet à un cabinet qui doit produire un code CIM-10 de le faire sans
    /// dépendre d'une classification sous licence restrictive.
    pub code_cim10: Option<String>,
}

/// Insère un code. Passe obligatoirement par ici — c'est le seul endroit qui
/// calcule `libelle_norm`, et un libellé inséré sans lui serait invisible à la
/// recherche sans qu'aucune erreur ne le signale.
pub fn inserer(
    conn: &rusqlite::Connection,
    code: &str,
    libelle: &str,
    chapitre: Option<&str>,
    termes: Option<&str>,
    nomenclature: &str,
    code_cim10: Option<&str>,
) -> rusqlite::Result<()> {
    // Le libellé affiché reste l'officiel ; l'index porte en plus les termes
    // alternatifs. Le médecin voit la dénomination officielle de ce qu'il
    // valide, mais il peut la trouver avec ses propres mots.
    let indexe = match termes {
        Some(t) if !t.trim().is_empty() => format!("{libelle} {t}"),
        _ => libelle.to_string(),
    };
    conn.execute(
        "INSERT OR REPLACE INTO diagnostic_code
             (code, nomenclature, libelle, libelle_norm, chapitre, code_cim10)
         VALUES (?1, ?2, ?3, ?4, ?5, ?6)",
        rusqlite::params![
            code,
            nomenclature,
            libelle,
            normaliser(&indexe),
            chapitre,
            code_cim10
        ],
    )?;
    Ok(())
}

#[derive(Debug, Serialize)]
pub struct NomenclatureStatus {
    /// Nomenclature effectivement chargée, p. ex. « CISP-2 ». Vide si aucune.
    pub nomenclature: String,
    /// Faux tant qu'aucune classification n'a été importée. L'interface doit le
    /// dire clairement plutôt que de proposer une recherche qui ne rend rien.
    pub loaded: bool,
    pub count: i64,
    pub source: Option<String>,
    pub imported_at: Option<String>,
}

/// Mots outils français, écartés de la recherche.
///
/// Sans ce filtre, « angine à streptocoque » chercherait aussi « à », présent
/// dans un libellé sur deux : le classement deviendrait du bruit.
const MOTS_OUTILS: &[&str] = &[
    "a", "au", "aux", "avec", "ce", "ces", "dans", "de", "des", "du", "en", "et",
    "la", "le", "les", "leur", "lors", "ni", "ou", "par", "pas", "pour", "sans",
    "se", "son", "sur", "un", "une", "sont", "est", "plus", "tres", "chez",
];

/// Longueur du radical conservé pour les termes longs.
///
/// Le vocabulaire médical décline abondamment : « streptocoque » et
/// « streptococcique » désignent la même chose sans que l'un soit préfixe de
/// l'autre — ils divergent au onzième caractère. Une troncature à sept
/// caractères rapproche les deux, sans devenir si courte qu'elle ramènerait
/// n'importe quoi. C'est une racinisation grossière, assumée comme telle : une
/// vraie racinisation française demanderait une dépendance, pour un gain qui
/// reste à démontrer.
const RADICAL: usize = 7;

/// Normalise un texte pour l'indexation ET pour la recherche.
///
/// Le tokenizer traite les accents (`remove_diacritics 2`), mais **pas les
/// ligatures** : sans cette fonction, « œsophagite » resterait introuvable pour
/// qui tape « oesophagite ». Appliquée des deux côtés, elle garantit que l'index
/// et la requête parlent la même langue.
pub fn normaliser(texte: &str) -> String {
    let mut out = String::with_capacity(texte.len() + 4);
    for c in texte.chars() {
        match c {
            'œ' | 'Œ' => out.push_str("oe"),
            'æ' | 'Æ' => out.push_str("ae"),
            _ => out.extend(c.to_lowercase()),
        }
    }
    out
}

/// Construit une requête FTS5 à partir d'un texte libre de médecin.
///
/// Trois décisions, toutes dictées par la façon dont un praticien écrit :
///
/// - **`OR` et non `AND`.** « angine à streptocoque, test rapide positif »
///   ne correspond à aucun libellé mot pour mot. On cherche les libellés qui
///   partagent le plus de termes, et `rank` s'occupe du classement.
/// - **Préfixes.** Un médecin écrit « strepto », pas « streptococcique ».
/// - **Mots outils écartés**, sans quoi le classement se noie.
///
/// Rend `None` si rien d'exploitable ne reste : mieux vaut ne rien proposer
/// qu'une liste arbitraire.
pub fn fts_query_from_text(texte: &str) -> Option<String> {
    let texte = normaliser(texte);
    let mots: Vec<String> = texte
        .split(|c: char| !c.is_alphanumeric())
        .map(|m| m.trim().to_string())
        .filter(|m| m.chars().count() >= 3)
        .filter(|m| !MOTS_OUTILS.contains(&m.as_str()))
        // Un terme purement numérique n'apporte rien : « 39 » de « fièvre à 39 »
        // ne désigne aucun libellé.
        .filter(|m| !m.chars().all(|c| c.is_numeric()))
        .collect();

    if mots.is_empty() {
        return None;
    }

    let mut termes: Vec<String> = Vec::with_capacity(mots.len() * 2);
    for mot in &mots {
        termes.push(format!("{mot}*"));
        // Terme long : on ajoute son radical, pour franchir les déclinaisons
        // du vocabulaire médical.
        if mot.chars().count() > RADICAL + 1 {
            let radical: String = mot.chars().take(RADICAL).collect();
            termes.push(format!("{radical}*"));
        }
    }
    Some(termes.join(" OR "))
}

/// Rend les codes dont le libellé correspond le mieux au texte donné.
#[tauri::command]
pub fn search_diagnostic_codes(
    state: State<DbState>,
    query: String,
    limit: Option<i64>,
) -> Result<Vec<CodeDiagnostic>, String> {
    let db = state.db.lock().map_err(|e| e.to_string())?;
    let limite = limit.unwrap_or(20).clamp(1, 100);

    let Some(fts) = fts_query_from_text(&query) else {
        return Ok(Vec::new());
    };

    let mut stmt = db
        .prepare(
            "SELECT i.code, i.libelle, i.chapitre, i.code_cim10
             FROM diagnostic_code i
             JOIN diagnostic_code_fts ON diagnostic_code_fts.rowid = i.rowid
             WHERE diagnostic_code_fts MATCH ?1
             ORDER BY rank
             LIMIT ?2",
        )
        .map_err(|e| e.to_string())?;

    let entrees = stmt
        .query_map(rusqlite::params![fts, limite], |row| {
            Ok(CodeDiagnostic {
                code: row.get(0)?,
                libelle: row.get(1)?,
                chapitre: row.get(2)?,
                code_cim10: row.get(3)?,
            })
        })
        .map_err(|e| e.to_string())?
        .collect::<Result<Vec<_>, _>>()
        .map_err(|e| e.to_string())?;

    Ok(entrees)
}

/// Nombre de candidats soumis au modèle par défaut.
///
/// **C'est un compromis, pas une valeur optimale.** Plus de candidats augmentent
/// la chance que le bon code y figure, et allongent l'invite — or le traitement
/// de l'invite est le goulot mesuré au banc 0.6 : environ 21 jetons/s, soit à peu
/// près une demi-seconde par candidat. Seule la tâche **C.3**, avec de vrais
/// diagnostics, peut trancher entre justesse et latence.
const CANDIDATS_PAR_DEFAUT: i64 = 5;

/// Abrège les libellés **sans jamais rendre deux candidats confondables**.
///
/// Les libellés officiels portent des qualificatifs qui n'aident pas à choisir :
/// « Amygdalite aiguë, sans précision » se distingue de ses voisines par
/// « Amygdalite aiguë », pas par « sans précision ». Les couper allège l'invite,
/// et l'invite est le goulot mesuré.
///
/// **Mais abréger une nomenclature médicale peut en changer le sens.** La règle
/// est donc conditionnelle : on propose la forme courte, puis on vérifie qu'elle
/// reste **unique dans l'ensemble soumis**. Les libellés qui deviendraient
/// identiques à un autre reprennent leur forme complète — eux seuls.
///
/// L'ensemble soumis est le seul cadre qui compte : le modèle ne choisit
/// qu'entre ces candidats-là. Deux libellés qui se confondraient ailleurs dans
/// la CIM-10 mais pas ici ne posent aucun problème.
pub fn abreger_libelles(candidats: &[CodeDiagnostic]) -> Vec<String> {
    let courts: Vec<String> = candidats
        .iter()
        .map(|c| {
            let court = c.libelle.split(',').next().unwrap_or(&c.libelle).trim();
            if court.is_empty() {
                c.libelle.clone()
            } else {
                court.to_string()
            }
        })
        .collect();

    // Une forme courte n'est retenue que si elle n'est portée qu'une fois.
    courts
        .iter()
        .enumerate()
        .map(|(i, court)| {
            let unique = courts.iter().filter(|autre| *autre == court).count() == 1;
            if unique {
                court.clone()
            } else {
                candidats[i].libelle.clone()
            }
        })
        .collect()
}

/// Ce qu'il faut soumettre au moteur pour obtenir une proposition de code.
///
/// Les trois champs vont ensemble et ne doivent pas être dissociés : l'invite
/// décrit les mêmes codes que l'énumération contraint. Les séparer ferait
/// proposer au modèle des libellés qu'il ne peut pas choisir, ou l'inverse.
#[derive(Debug, Serialize)]
pub struct CodingRequest {
    /// Candidats retenus par le pré-filtrage, dans l'ordre du classement FTS5.
    pub candidates: Vec<CodeDiagnostic>,
    /// Contenu du message à soumettre. **Porte les libellés** : sans eux, le
    /// modèle choisit à peu près au hasard — mesuré au banc 0.6, faux sans
    /// libellés, juste avec.
    ///
    /// Volontairement dépourvu de gabarit de conversation : le moteur ne connaît
    /// rien au métier médical, l'application ne connaît rien au format du modèle.
    pub prompt: String,
    /// Énumération qui contraindra le décodage. Exactement les codes des
    /// candidats — le moteur ne peut rien produire d'autre.
    pub allowed: Vec<String>,
}

/// Prépare une demande de codage à partir du texte écrit par le médecin.
///
/// C'est la jonction entre le pré-filtrage déterministe et le moteur :
/// **FTS5 restreint → le modèle choisit → la grammaire garantit → le médecin valide.**
///
/// Rend une demande vide si rien ne correspond. L'appelant doit alors s'abstenir
/// d'interroger le moteur : une énumération vide n'autoriserait aucune sortie.
#[tauri::command]
pub fn build_coding_request(
    state: State<DbState>,
    diagnosis: String,
    limit: Option<i64>,
) -> Result<CodingRequest, String> {
    let limite = limit.unwrap_or(CANDIDATS_PAR_DEFAUT);
    let candidates = search_diagnostic_codes(state, diagnosis.clone(), Some(limite))?;
    Ok(composer(candidates, &diagnosis))
}

/// Assemble invite et énumération à partir des candidats retenus.
///
/// Séparée de la commande pour être éprouvée sans base de données.
pub fn composer(candidates: Vec<CodeDiagnostic>, diagnostic: &str) -> CodingRequest {
    if candidates.is_empty() {
        return CodingRequest {
            candidates,
            prompt: String::new(),
            allowed: Vec::new(),
        };
    }

    let libelles = abreger_libelles(&candidates);
    let mut prompt = String::from("Codes disponibles :\n");
    for (c, libelle) in candidates.iter().zip(&libelles) {
        prompt.push_str(&format!("{} {}\n", c.code, libelle));
    }
    prompt.push_str(&format!(
        "\nDiagnostic du médecin : {}\nQuel code ?",
        diagnostic.trim()
    ));

    let allowed = candidates.iter().map(|c| c.code.clone()).collect();
    CodingRequest {
        candidates,
        prompt,
        allowed,
    }
}

/// Importe une classification depuis un fichier texte délimité.
///
/// Format attendu, une entrée par ligne :
/// `code<SEP>libellé<SEP>chapitre<SEP>termes de recherche`.
///
/// La quatrième colonne est facultative et porte les **termes alternatifs
/// officiels** — les rubriques d'inclusion de la classification. Sans elles, un
/// médecin qui tape « angine strepto » se voit proposer de l'angine de poitrine :
/// mesuré sur la CIM-10 FR 2025, avant et après.
/// Le séparateur est déduit de la première ligne — point-virgule ou tabulation,
/// les deux formes qu'exportent les sources officielles.
///
/// **Volontairement séparé du schéma.** Aucun code médical n'est écrit en dur
/// dans l'application : la classification vient d'une source que le cabinet
/// choisit et dont la provenance est tracée, exactement comme la base
/// médicamenteuse. C'est aussi ce qui permet à un cabinet hors ligne de charger
/// son fichier à la main.
#[tauri::command]
pub fn import_nomenclature(
    state: State<DbState>,
    session_store: State<crate::models::auth::SessionStore>,
    token: String,
    path: String,
    source: String,
    nomenclature: String,
) -> Result<NomenclatureStatus, String> {
    crate::commands::auth::validate_session_token(&session_store, &token)?;
    {
        let mut db = state.db.lock().map_err(|e| e.to_string())?;
        charger_fichier(&mut db, std::path::Path::new(&path), &source, &nomenclature)?;
    }
    get_nomenclature_status(state)
}

/// Charge une nomenclature depuis un fichier délimité.
///
/// Séparée de la commande Tauri pour être appelable **au démarrage**, sans
/// session : c'est ce qui permet de livrer la CISP-2 déjà chargée, sans aucun
/// geste du cabinet. La commande n'ajoute que la validation de session.
pub fn charger_fichier(
    db: &mut rusqlite::Connection,
    chemin: &std::path::Path,
    source: &str,
    nomenclature: &str,
) -> Result<usize, String> {
    let contenu = std::fs::read_to_string(chemin)
        .map_err(|e| format!("lecture de « {} » : {e}", chemin.display()))?;

    let separateur = if contenu.lines().next().is_some_and(|l| l.contains('\t')) {
        '\t'
    } else {
        ';'
    };

    let tx = db.transaction().map_err(|e| e.to_string())?;

    // Remplacement complet : deux nomenclatures mélangées produiraient des
    // propositions incohérentes, sans que rien ne le signale.
    tx.execute("DELETE FROM diagnostic_code", [])
        .map_err(|e| e.to_string())?;

    let mut importes = 0usize;
    let mut ignorees = 0usize;
    for (n, ligne) in contenu.lines().enumerate() {
        let ligne = ligne.trim();
        if ligne.is_empty() || ligne.starts_with('#') {
            continue;
        }
        let champs: Vec<&str> = ligne.split(separateur).map(|c| c.trim()).collect();
        match (champs.first(), champs.get(1)) {
            (Some(code), Some(libelle)) if !code.is_empty() && !libelle.is_empty() => {
                inserer(
                    &tx,
                    code,
                    libelle,
                    champs.get(2).filter(|c| !c.is_empty()).copied(),
                    champs.get(3).filter(|c| !c.is_empty()).copied(),
                    nomenclature,
                    champs.get(4).filter(|c| !c.is_empty()).copied(),
                )
                .map_err(|e| format!("ligne {} : {e}", n + 1))?;
                importes += 1;
            }
            // Une ligne malformée est ignorée, pas fatale : un fichier officiel
            // peut porter un en-tête ou des lignes de commentaire.
            _ => ignorees += 1,
        }
    }

    if importes == 0 {
        return Err(format!(
            "aucune entrée exploitable dans « {} » ({ignorees} lignes ignorées) — \
             format attendu : code{separateur}libellé{separateur}chapitre{separateur}termes{separateur}CIM-10",
            chemin.display()
        ));
    }

    let horodatage = chrono::Utc::now().to_rfc3339();
    for (cle, valeur) in [
        ("source", source),
        ("nomenclature", nomenclature),
        ("imported_at", horodatage.as_str()),
        ("count", &importes.to_string()),
    ] {
        tx.execute(
            "INSERT OR REPLACE INTO nomenclature_meta (key, value) VALUES (?1, ?2)",
            rusqlite::params![cle, valeur],
        )
        .map_err(|e| e.to_string())?;
    }

    tx.commit().map_err(|e| e.to_string())?;
    Ok(importes)
}

/// État de la classification chargée, affiché dans les paramètres à côté de
/// celui de la base médicamenteuse.
#[tauri::command]
pub fn get_nomenclature_status(state: State<DbState>) -> Result<NomenclatureStatus, String> {
    let db = state.db.lock().map_err(|e| e.to_string())?;

    let count: i64 = db
        .query_row("SELECT COUNT(*) FROM diagnostic_code", [], |row| row.get(0))
        .unwrap_or(0);

    let meta = |cle: &str| -> Option<String> {
        db.query_row(
            "SELECT value FROM nomenclature_meta WHERE key = ?1",
            rusqlite::params![cle],
            |row| row.get(0),
        )
        .ok()
    };

    let nomenclature: String = db
        .query_row(
            "SELECT nomenclature FROM diagnostic_code WHERE nomenclature <> '' LIMIT 1",
            [],
            |row| row.get(0),
        )
        .unwrap_or_default();

    Ok(NomenclatureStatus {
        nomenclature,
        loaded: count > 0,
        count,
        source: meta("source"),
        imported_at: meta("imported_at"),
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::db::make_test_db;

    /// Jeu d'essai. **Ce n'est pas la CIM-10** — quelques libellés courants,
    /// uniquement pour éprouver la recherche. La table de production reste vide
    /// jusqu'à l'import d'une source officielle (tâche C.1) : une nomenclature
    /// médicale saisie à la main n'a rien à faire dans un dossier patient.
    fn semer(conn: &rusqlite::Connection) {
        let echantillon = [
            ("J03.0", "Amygdalite streptococcique"),
            ("J03.9", "Amygdalite aiguë, sans précision"),
            ("J02.9", "Pharyngite aiguë, sans précision"),
            ("J01.9", "Sinusite aiguë, sans précision"),
            ("J00", "Rhinopharyngite aiguë"),
            ("J30.1", "Rhinite allergique due au pollen"),
            ("H66.9", "Otite moyenne, sans précision"),
            ("K21.0", "Reflux gastro-œsophagien avec œsophagite"),
            ("I10", "Hypertension essentielle"),
            ("R50.9", "Fièvre, sans précision"),
        ];
        for (code, libelle) in echantillon {
            inserer(conn, code, libelle, None, None, "test", None).unwrap();
        }
    }

    fn chercher(conn: &rusqlite::Connection, texte: &str) -> Vec<String> {
        let fts = match fts_query_from_text(texte) {
            Some(f) => f,
            None => return Vec::new(),
        };
        let mut stmt = conn
            .prepare(
                "SELECT i.code FROM diagnostic_code i
                 JOIN diagnostic_code_fts ON diagnostic_code_fts.rowid = i.rowid
                 WHERE diagnostic_code_fts MATCH ?1 ORDER BY rank LIMIT 20",
            )
            .unwrap();
        stmt.query_map(rusqlite::params![fts], |r| r.get::<_, String>(0))
            .unwrap()
            .filter_map(|r| r.ok())
            .collect()
    }

    /// Le critère de fin de la tâche C.0.
    #[test]
    fn un_diagnostic_de_medecin_ramene_le_bon_code_en_tete() {
        let conn = make_test_db();
        semer(&conn);
        let resultats = chercher(&conn, "streptocoque, test rapide positif");
        assert!(!resultats.is_empty(), "liste vide");
        assert_eq!(
            resultats[0], "J03.0",
            "attendu J03.0 en tête, obtenu {resultats:?}"
        );
    }

    /// **Limite connue, volontairement inscrite dans les tests.**
    ///
    /// « angine » est le mot du médecin ; la CIM-10 dit « amygdalite ». Aucun
    /// index plein texte ne franchit un synonyme : ils ne partagent aucune
    /// lettre. Deux réponses possibles, aucune n'est de la recherche textuelle :
    /// une table de synonymes curée, ou les embeddings de l'étape E.
    ///
    /// Ce test échouera le jour où l'une des deux sera en place — et ce sera le
    /// signal qu'il faut le réécrire, pas un accident.
    #[test]
    fn limite_connue_le_plein_texte_ne_franchit_pas_les_synonymes() {
        let conn = make_test_db();
        semer(&conn);
        let r = chercher(&conn, "angine");
        assert!(
            r.is_empty(),
            "« angine » ramène maintenant {r:?} — une table de synonymes ou des \
             embeddings ont dû être ajoutés : mettre ce test à jour."
        );
    }

    /// Un médecin abrège. « strepto » doit atteindre « streptococcique ».
    #[test]
    fn les_abreviations_atteignent_le_libelle_complet() {
        let conn = make_test_db();
        semer(&conn);
        let r = chercher(&conn, "streptocoque");
        assert_eq!(r.first().map(String::as_str), Some("J03.0"), "{r:?}");
    }

    /// Saisie sans accents entre deux patients — cas très courant.
    #[test]
    fn la_recherche_ignore_les_accents() {
        let conn = make_test_db();
        semer(&conn);
        let avec = chercher(&conn, "aiguë");
        let sans = chercher(&conn, "aigue");
        assert!(!sans.is_empty(), "« aigue » sans accent ne trouve rien");
        assert_eq!(avec, sans, "l'accent ne doit pas changer le résultat");

        // Même exigence sur la ligature œ, fréquente en vocabulaire médical.
        assert!(
            !chercher(&conn, "oesophagite").is_empty(),
            "« oesophagite » doit atteindre « œsophagite »"
        );
    }

    #[test]
    fn les_mots_outils_sont_ecartes() {
        // « à » et « de » figurent dans un libellé sur deux : les garder
        // noierait le classement.
        let q = fts_query_from_text("angine à streptocoque").unwrap();
        assert!(!q.contains("a*"), "{q}");
        assert!(q.contains("angine*"), "{q}");
        assert!(q.contains("streptocoque*"), "{q}");
        assert!(q.contains(" OR "), "les termes doivent être en OR : {q}");
    }

    #[test]
    fn un_texte_sans_terme_exploitable_ne_cherche_rien() {
        assert!(fts_query_from_text("").is_none());
        assert!(fts_query_from_text("à de la").is_none());
        // « fièvre à 39 » : le nombre seul ne désigne aucun libellé.
        let q = fts_query_from_text("fièvre à 39").unwrap();
        assert!(!q.contains("39"), "{q}");
    }

    #[test]
    fn import_depuis_un_fichier_delimite() {
        let conn = make_test_db();
        // Le format qu'exportent les sources officielles, en-tête compris.
        let fichier = "# classification de démonstration\n\
                       J03.0;Amygdalite streptococcique;Appareil respiratoire\n\
                       I10;Hypertension essentielle;Appareil circulatoire\n\
                       ligne malformée sans separateur\n";
        let mut importes = 0;
        for ligne in fichier.lines() {
            let ligne = ligne.trim();
            if ligne.is_empty() || ligne.starts_with('#') {
                continue;
            }
            let champs: Vec<&str> = ligne.split(';').map(|c| c.trim()).collect();
            if let (Some(code), Some(lib)) = (champs.first(), champs.get(1)) {
                if !code.is_empty() && !lib.is_empty() {
                    inserer(&conn, code, lib, champs.get(2).copied(), None, "test", None).unwrap();
                    importes += 1;
                }
            }
        }
        assert_eq!(importes, 2, "la ligne malformée doit être ignorée, pas fatale");
        // Et le libellé importé doit être immédiatement cherchable.
        assert_eq!(chercher(&conn, "streptocoque"), vec!["J03.0"]);
    }

    fn entrees(paires: &[(&str, &str)]) -> Vec<CodeDiagnostic> {
        paires
            .iter()
            .map(|(c, l)| CodeDiagnostic {
                code: c.to_string(),
                libelle: l.to_string(),
                chapitre: None,
                code_cim10: None,
            })
            .collect()
    }

    /// **L'invariant central de la tâche C.2.**
    ///
    /// L'invite et l'énumération doivent décrire exactement le même ensemble.
    /// Un décalage ferait proposer au modèle un libellé qu'il ne peut pas
    /// choisir — ou l'autoriserait à choisir un code dont il ignore le sens.
    #[test]
    fn invite_et_enumeration_decrivent_le_meme_ensemble() {
        let c = entrees(&[
            ("J03.0", "Amygdalite streptococcique"),
            ("I10", "Hypertension essentielle"),
        ]);
        let r = composer(c, "angine à streptocoque");

        assert_eq!(r.allowed, vec!["J03.0", "I10"]);
        for e in &r.candidates {
            assert!(r.allowed.contains(&e.code), "{} absent de l'énumération", e.code);
            assert!(r.prompt.contains(&e.code), "{} absent de l'invite", e.code);
            assert!(
                r.prompt.contains(&e.libelle),
                "libellé de {} absent de l'invite",
                e.code
            );
        }
        assert!(r.prompt.contains("angine à streptocoque"));
    }

    /// Le banc 0.6 a établi que sans libellés la réponse est fausse. Ce test
    /// interdit qu'une « simplification » ultérieure les retire de l'invite.
    #[test]
    fn les_libelles_figurent_toujours_dans_l_invite() {
        let r = composer(entrees(&[("J03.0", "Amygdalite streptococcique")]), "angine");
        assert!(
            r.prompt.contains("Amygdalite streptococcique"),
            "invite sans libellé — le modèle choisirait au hasard : {}",
            r.prompt
        );
    }

    #[test]
    fn abreger_retire_les_qualificatifs_inutiles() {
        let c = entrees(&[
            ("J03.9", "Amygdalite aiguë, sans précision"),
            ("I10", "Hypertension essentielle (primitive)"),
        ]);
        assert_eq!(
            abreger_libelles(&c),
            vec!["Amygdalite aiguë", "Hypertension essentielle (primitive)"]
        );
    }

    /// **Le garde-fou qui rend l'abréviation acceptable.**
    ///
    /// Deux libellés dont les formes courtes se confondraient rendraient le
    /// choix du modèle arbitraire — et personne ne s'en apercevrait, puisque la
    /// réponse resterait dans la liste.
    #[test]
    fn abreger_ne_confond_jamais_deux_candidats() {
        let c = entrees(&[
            ("J03.0", "Amygdalite aiguë, à streptocoques"),
            ("J03.8", "Amygdalite aiguë, due à d'autres micro-organismes"),
            ("R50.9", "Fièvre, sans précision"),
        ]);
        let l = abreger_libelles(&c);
        // Les deux amygdalites reprennent leur forme complète, elles seules.
        assert_eq!(l[0], "Amygdalite aiguë, à streptocoques");
        assert_eq!(l[1], "Amygdalite aiguë, due à d'autres micro-organismes");
        // La troisième, sans homonyme, garde sa forme courte.
        assert_eq!(l[2], "Fièvre");
        assert_eq!(l.len(), 3);
        // Et l'ensemble reste discriminant.
        let mut tries = l.clone();
        tries.sort();
        tries.dedup();
        assert_eq!(tries.len(), 3, "deux candidats sont devenus indiscernables");
    }

    #[test]
    fn abreger_ne_produit_jamais_un_libelle_vide() {
        let c = entrees(&[("X00", ", sans précision")]);
        assert_eq!(abreger_libelles(&c), vec![", sans précision"]);
    }

    #[test]
    fn aucun_candidat_donne_une_demande_vide_et_non_une_enumeration_vide() {
        // Une énumération vide n'autoriserait aucune sortie : le moteur la
        // refuse. L'appelant doit voir une demande vide et s'abstenir.
        let r = composer(Vec::new(), "texte sans correspondance");
        assert!(r.allowed.is_empty());
        assert!(r.prompt.is_empty());
    }

    #[test]
    fn la_demande_ne_propose_que_des_codes_de_la_table() {
        let conn = make_test_db();
        semer(&conn);
        let candidats = {
            let fts = fts_query_from_text("streptocoque").unwrap();
            let mut stmt = conn
                .prepare(
                    "SELECT i.code, i.libelle, i.chapitre, i.code_cim10 FROM diagnostic_code i
                     JOIN diagnostic_code_fts ON diagnostic_code_fts.rowid = i.rowid
                     WHERE diagnostic_code_fts MATCH ?1 ORDER BY rank LIMIT 10",
                )
                .unwrap();
            stmt.query_map(rusqlite::params![fts], |r| {
                Ok(CodeDiagnostic {
                    code: r.get(0)?,
                    libelle: r.get(1)?,
                    chapitre: r.get(2)?,
                    code_cim10: r.get(3)?,
                })
            })
            .unwrap()
            .filter_map(|r| r.ok())
            .collect::<Vec<_>>()
        };
        let r = composer(candidats, "streptocoque");
        for code in &r.allowed {
            let existe: i64 = conn
                .query_row(
                    "SELECT COUNT(*) FROM diagnostic_code WHERE code = ?1",
                    rusqlite::params![code],
                    |row| row.get(0),
                )
                .unwrap();
            assert_eq!(existe, 1, "code {code} proposé mais absent de la table");
        }
    }

    /// **Le trait qui répare le pré-filtrage à l'échelle réelle.**
    ///
    /// Mesuré sur la CIM-10 FR 2025 : sans les termes alternatifs, « angine
    /// strepto » ramenait de l'angine de poitrine — de la cardiologie. Avec, il
    /// ramène la pharyngite à streptocoques. Le libellé affiché ne change pas.
    #[test]
    fn les_termes_alternatifs_sont_cherchables_sans_changer_l_affichage() {
        let conn = make_test_db();
        // Cas reel : le libelle officiel ne contient pas le mot « angine ».
        inserer(
            &conn,
            "J02.0",
            "Pharyngite à streptocoques",
            Some("Appareil respiratoire"),
            Some("Angine à streptocoques"),
            "CISP-2",
            Some("J02.0"),
        )
        .unwrap();

        // Le mot du medecin trouve le code...
        assert_eq!(chercher(&conn, "angine"), vec!["J02.0"]);
        // ...et le mot officiel aussi.
        assert_eq!(chercher(&conn, "pharyngite"), vec!["J02.0"]);

        // Mais l'affichage reste la denomination officielle : le medecin doit
        // voir ce qu'il valide, pas le terme par lequel il l'a trouve.
        let affiche: String = conn
            .query_row("SELECT libelle FROM diagnostic_code WHERE code = 'J02.0'", [], |r| r.get(0))
            .unwrap();
        assert_eq!(affiche, "Pharyngite à streptocoques");
    }

    #[test]
    fn sans_termes_alternatifs_le_comportement_est_inchange() {
        let conn = make_test_db();
        inserer(&conn, "I10", "Hypertension essentielle", None, None, "test", None).unwrap();
        assert_eq!(chercher(&conn, "hypertension"), vec!["I10"]);
        assert!(chercher(&conn, "angine").is_empty());
    }

    /// **Épreuve de bout en bout sur la nomenclature réellement livrée.**
    ///
    /// Les tests précédents emploient dix codes que j'ai écrits moi-même. Celui-ci
    /// charge les 1 433 rubriques de la CISP-2 officielle et vérifie que les
    /// recherches qui échouaient sur la CIM-10 et la CIM-11 aboutissent ici.
    #[test]
    fn la_cisp2_livree_repond_au_vocabulaire_du_medecin() {
        let csv = std::path::Path::new(env!("CARGO_MANIFEST_DIR"))
            .join("assets")
            .join("cisp2-2019-05.csv");
        let Ok(contenu) = std::fs::read_to_string(&csv) else {
            eprintln!("nomenclature livrée absente — test ignoré");
            return;
        };

        let conn = make_test_db();
        let mut n = 0;
        for ligne in contenu.lines() {
            let ligne = ligne.trim();
            if ligne.is_empty() || ligne.starts_with('#') {
                continue;
            }
            let ch: Vec<&str> = ligne.split(';').collect();
            if ch.len() < 2 || ch[0].is_empty() || ch[1].is_empty() {
                continue;
            }
            inserer(
                &conn,
                ch[0],
                ch[1],
                ch.get(2).filter(|c| !c.is_empty()).copied(),
                ch.get(3).filter(|c| !c.is_empty()).copied(),
                "CISP-2",
                ch.get(4).filter(|c| !c.is_empty()).copied(),
            )
            .unwrap();
            n += 1;
        }
        assert!(n > 1_000, "nomenclature incomplète : {n} rubriques");

        // Les cas qui renvoyaient de la cardiologie sur les classifications
        // hospitalières. Le code attendu doit figurer dans les premiers.
        for (requete, attendu) in [
            ("angine strepto", "R72"),
            ("angine", "R76"),
            ("hypertension", "K86"),
            ("gastro", "D73"),
            ("lumbago", "L03"),
            ("toux", "R05"),
        ] {
            let r = chercher(&conn, requete);
            assert!(
                r.iter().take(3).any(|c| c == attendu),
                "« {requete} » : {attendu} absent des trois premiers — obtenu {:?}",
                &r[..r.len().min(3)]
            );
        }

        // Aucun alignement CIM-10 ambigu ne doit être présenté comme certain.
        let ambigu: i64 = conn
            .query_row(
                "SELECT COUNT(*) FROM diagnostic_code WHERE code = 'R76' AND code_cim10 IS NOT NULL",
                [],
                |r| r.get(0),
            )
            .unwrap();
        assert_eq!(
            ambigu, 0,
            "R76 « angine aiguë » recouvre une quinzaine de codes CIM-10 : \
             en afficher un seul lui donnerait une autorité qu'il n'a pas"
        );
    }

    /// Le chemin que le démarrage emprunte réellement : `charger_fichier` sur la
    /// ressource livrée. Les autres tests passent par des insertions directes et
    /// ne l'auraient pas couvert.
    #[test]
    fn le_chargement_au_demarrage_installe_la_nomenclature() {
        let csv = std::path::Path::new(env!("CARGO_MANIFEST_DIR"))
            .join("assets")
            .join("cisp2-2019-05.csv");
        if !csv.exists() {
            eprintln!("ressource absente — test ignoré");
            return;
        }
        let mut conn = make_test_db();

        let n = charger_fichier(&mut conn, &csv, "ANS, LOv2", "CISP-2").expect("chargement");
        assert!(n > 1_000, "{n} rubriques seulement");

        // La provenance doit être tracée : sans elle, personne ne peut dire
        // quelle version d'une nomenclature a produit un codage archivé.
        let nom: String = conn
            .query_row(
                "SELECT value FROM nomenclature_meta WHERE key = 'nomenclature'",
                [],
                |r| r.get(0),
            )
            .unwrap();
        assert_eq!(nom, "CISP-2");

        // Rejouer le chargement remplace au lieu d'accumuler : deux
        // nomenclatures mélangées produiraient des propositions incohérentes.
        let n2 = charger_fichier(&mut conn, &csv, "ANS, LOv2", "CISP-2").expect("rechargement");
        let total: i64 = conn
            .query_row("SELECT COUNT(*) FROM diagnostic_code", [], |r| r.get(0))
            .unwrap();
        assert_eq!(total as usize, n2, "le rechargement a accumulé au lieu de remplacer");

        // Et la recherche fonctionne immédiatement après.
        assert!(chercher(&conn, "angine").contains(&"R76".to_string()));
    }

    #[test]
    fn la_table_est_livree_vide() {
        // Aucune nomenclature écrite en dur dans le schéma : l'import officiel
        // en est la seule source.
        let conn = make_test_db();
        let n: i64 = conn
            .query_row("SELECT COUNT(*) FROM diagnostic_code", [], |r| r.get(0))
            .unwrap();
        assert_eq!(n, 0);
    }
}
