//! Banc d'évaluation du codage CIM-10 — tâche C.3.
//!
//! Mesure ce qu'aucun palmarès public ne mesure : la part de diagnostics
//! **réellement écrits dans un cabinet** que le moteur code correctement.
//!
//! Le fichier d'entrée est produit par l'application, qui seule connaît la table
//! CIM-10 et sait construire la liste de candidats. Le moteur se contente de
//! choisir et de compter — il reste ignorant du métier médical.
//!
//! ## Format, une ligne par cas, séparateur tabulation
//!
//! ```text
//! diagnostic <TAB> code_attendu <TAB> code=libellé|code=libellé|…
//! ```
//!
//! Les lignes vides et celles commençant par `#` sont ignorées.

use crate::generate::{chat_prompt, Generator};
use std::path::Path;
use std::time::Instant;

const CONSIGNE: &str =
    "Tu es l'assistant d'un cabinet médical. Réponds par un seul code CIM-10.";

struct Cas {
    diagnostic: String,
    attendu: String,
    candidats: Vec<(String, String)>,
}

fn lire(chemin: &Path) -> Result<Vec<Cas>, String> {
    let contenu =
        std::fs::read_to_string(chemin).map_err(|e| format!("lecture de {chemin:?} : {e}"))?;
    let mut cas = Vec::new();
    for (n, ligne) in contenu.lines().enumerate() {
        let ligne = ligne.trim();
        if ligne.is_empty() || ligne.starts_with('#') {
            continue;
        }
        let champs: Vec<&str> = ligne.split('\t').collect();
        if champs.len() < 3 {
            return Err(format!(
                "ligne {} : trois colonnes attendues, séparées par des tabulations",
                n + 1
            ));
        }
        let candidats: Vec<(String, String)> = champs[2]
            .split('|')
            .filter_map(|c| c.split_once('='))
            .map(|(code, lib)| (code.trim().to_string(), lib.trim().to_string()))
            .collect();
        if candidats.is_empty() {
            return Err(format!("ligne {} : aucun candidat exploitable", n + 1));
        }
        cas.push(Cas {
            diagnostic: champs[0].trim().to_string(),
            attendu: champs[1].trim().to_string(),
            candidats,
        });
    }
    if cas.is_empty() {
        return Err("aucun cas dans le fichier".into());
    }
    Ok(cas)
}

pub fn executer(fichier: &Path, modele: &Path, tokenizer: &Path) -> i32 {
    let cas = match lire(fichier) {
        Ok(c) => c,
        Err(e) => {
            eprintln!("échec : {e}");
            return 1;
        }
    };

    let mut moteur = match Generator::load(modele, tokenizer) {
        Ok(g) => g,
        Err(e) => {
            eprintln!("échec du chargement : {e}");
            return 1;
        }
    };

    println!("Évaluation du codage CIM-10 — {} cas", cas.len());
    println!(
        "  modèle {}  |  noyaux avx={}",
        modele.file_name().unwrap_or_default().to_string_lossy(),
        candle_core::utils::with_avx()
    );
    println!();

    let mut justes = 0usize;
    // Le bon code figurait-il dans les trois premiers ? L'evaluation a montre
    // que certaines erreurs portent sur des cas reellement ambigus : si le bon
    // code arrive deuxieme, une interface qui propose trois choix les resout.
    let mut dans_les_trois = 0usize;
    let mut rangs = Vec::new();
    // Un candidat absent de sa propre liste rendrait le cas insoluble : c'est un
    // défaut du pré-filtrage, pas du modèle, et il doit se distinguer.
    let mut insolubles = 0usize;
    let mut latences = Vec::with_capacity(cas.len());

    for (i, c) in cas.iter().enumerate() {
        let attendu_present = c.candidats.iter().any(|(code, _)| code == &c.attendu);
        if !attendu_present {
            insolubles += 1;
        }

        let mut liste = String::from("Codes disponibles :\n");
        for (code, libelle) in &c.candidats {
            liste.push_str(&format!("{code} {libelle}\n"));
        }
        let invite = chat_prompt(
            Some(CONSIGNE),
            &format!(
                "{liste}\nDiagnostic du médecin : {}\nQuel code ?",
                c.diagnostic
            ),
        );
        let autorises: Vec<&str> = c.candidats.iter().map(|(code, _)| code.as_str()).collect();

        let debut = Instant::now();
        let classement = match moteur.classer_candidats(&invite, &autorises) {
            Ok(c) => c,
            Err(e) => {
                eprintln!("cas {} : {e}", i + 1);
                return 1;
            }
        };
        latences.push(debut.elapsed().as_secs_f64());

        let obtenu = classement.first().map(|(v, _)| v.clone()).unwrap_or_default();
        let rang = classement.iter().position(|(v, _)| v == &c.attendu);

        let juste = obtenu == c.attendu;
        if juste {
            justes += 1;
        }
        if matches!(rang, Some(r) if r < 3) {
            dans_les_trois += 1;
        }
        if let Some(r) = rang {
            rangs.push(r + 1);
        }

        let position = match rang {
            Some(0) => "        ".to_string(),
            Some(r) => format!("rang {:<3}", r + 1),
            None => "absent  ".to_string(),
        };
        println!(
            "  {:>3}  {}  attendu {:<8} obtenu {:<8} {position} {}  « {} »",
            i + 1,
            if juste { "✓" } else { "✗" },
            c.attendu,
            obtenu,
            if attendu_present { "        " } else { "INSOLUBLE" },
            c.diagnostic
        );
    }

    latences.sort_by(|a, b| a.partial_cmp(b).unwrap());
    let moyenne = latences.iter().sum::<f64>() / latences.len() as f64;
    let mediane = latences[latences.len() / 2];
    let pire = *latences.last().unwrap();

    println!();
    println!("JUSTESSE     {justes} / {} ({:.0} %)", cas.len(), 100.0 * justes as f64 / cas.len() as f64);
    if insolubles > 0 {
        println!(
            "  dont {insolubles} cas INSOLUBLES — le code attendu ne figurait pas dans les"
        );
        println!("  candidats. C'est le pré-filtrage qui est en cause, pas le modèle.");
        let solubles = cas.len() - insolubles;
        if solubles > 0 {
            println!(
                "  justesse sur les cas solubles : {justes} / {solubles} ({:.0} %)",
                100.0 * justes as f64 / solubles as f64
            );
        }
    }
    println!(
        "DANS LE TOP 3 {dans_les_trois} / {} ({:.0} %)",
        cas.len(),
        100.0 * dans_les_trois as f64 / cas.len() as f64
    );
    if dans_les_trois > justes {
        println!(
            "  {} cas de plus seraient résolus par une interface proposant trois",
            dans_les_trois - justes
        );
        println!("  candidats classés au lieu d'un code unique.");
    }
    println!("LATENCE      médiane {mediane:.2} s  |  moyenne {moyenne:.2} s  |  pire {pire:.2} s");
    println!();
    println!("La latence de la PIRE proposition compte autant que la médiane :");
    println!("c'est elle que le médecin retiendra.");

    if justes == cas.len() { 0 } else { 2 }
}
