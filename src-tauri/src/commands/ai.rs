//! Commandes IA exposées à l'interface.
//!
//! **Ce module porte la connaissance métier ; le moteur n'en a aucune.** Il
//! construit les invites depuis SQLite et interprète les sorties ; le sidecar
//! reçoit un contexte et une grammaire, et rend des jetons.

use crate::commands::nomenclature;
use crate::db::DbState;
use crate::infer_client::{EtatMoteur, Superviseur};
use serde::Serialize;
use tauri::State;

/// Une proposition de code, telle que l'interface doit l'afficher.
#[derive(Debug, Serialize)]
pub struct PropositionCode {
    pub code: String,
    pub libelle: String,
    /// Code CIM-10 correspondant, quand la nomenclature l'aligne.
    pub code_cim10: Option<String>,
    /// Log-vraisemblance moyennée par jeton. Négative, plus proche de zéro
    /// signifiant plus vraisemblable.
    pub score: f64,
}

#[tauri::command]
pub fn get_ai_status(superviseur: State<Superviseur>) -> EtatMoteur {
    superviseur.etat()
}

/// Referme le disjoncteur après intervention de l'utilisateur.
#[tauri::command]
pub fn rearm_ai(superviseur: State<Superviseur>) -> EtatMoteur {
    superviseur.rearmer();
    superviseur.etat()
}

/// Éteint le moteur sans attendre la fenêtre d'inactivité.
#[tauri::command]
pub fn stop_ai(superviseur: State<Superviseur>) -> EtatMoteur {
    superviseur.arreter_maintenant();
    superviseur.etat()
}

/// Propose des codes de nomenclature pour un diagnostic, **classés par vraisemblance**.
///
/// L'évaluation du 2026-09-04 a établi que le bon code figure dans les trois
/// premiers pour la totalité des cas que le pré-filtrage rend solubles, alors
/// que le premier choix seul n'en couvre que 82 %. L'interface doit donc
/// afficher **plusieurs propositions**, pas un code unique : les cas ambigus
/// cessent d'être des échecs, le médecin tranche d'un coup d'œil.
///
/// Rien n'est enregistré. La sortie est une proposition, la validation
/// appartient au médecin.
#[tauri::command]
pub fn suggest_diagnostic_codes(
    state: State<DbState>,
    superviseur: State<Superviseur>,
    diagnosis: String,
    limit: Option<i64>,
) -> Result<Vec<PropositionCode>, String> {
    let demande = nomenclature::build_coding_request(state, diagnosis, limit)?;
    if demande.allowed.is_empty() {
        // Aucun candidat : le moteur n'est même pas sollicité. Une énumération
        // vide n'autoriserait aucune sortie.
        return Ok(Vec::new());
    }

    let reponse = superviseur.demander(&serde_json::json!({
        "op": "rank",
        "id": "suggest_diagnostic_codes",
        "prompt": demande.prompt,
        "allowed": demande.allowed,
    }))?;

    if reponse["ev"] == "error" {
        return Err(format!(
            "{} : {}",
            reponse["code"].as_str().unwrap_or("erreur"),
            reponse["detail"].as_str().unwrap_or("")
        ));
    }

    let choix = reponse["choices"]
        .as_array()
        .ok_or("réponse sans classement")?;

    // On rattache chaque code à son libellé : l'interface doit montrer au
    // médecin ce qu'il valide, pas un code nu.
    Ok(choix
        .iter()
        .filter_map(|c| {
            let code = c["value"].as_str()?.to_string();
            let libelle = demande
                .candidates
                .iter()
                .find(|e| e.code == code)
                .map(|e| e.libelle.clone())
                .unwrap_or_default();
            let code_cim10 = demande
                .candidates
                .iter()
                .find(|e| e.code == code)
                .and_then(|e| e.code_cim10.clone());
            Some(PropositionCode {
                code,
                libelle,
                code_cim10,
                score: c["score"].as_f64().unwrap_or(f64::NEG_INFINITY),
            })
        })
        .collect())
}
