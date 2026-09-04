//! CareDesk — moteur d'inférence en sidecar.
//!
//! Squelette du jalon 0.2 : le protocole et le chargement de modèle ne sont pas
//! encore implémentés. Ce binaire vérifie déjà les deux invariants qui
//! structurent tout le reste :
//!
//! 1. Le dialogue passe par stdin/stdout — jamais par un socket, même local.
//!    Les données de santé ne doivent pas toucher la pile réseau.
//! 2. Le processus sort de lui-même quand stdin atteint la fin de fichier.
//!    Si CareDesk meurt brutalement, le tube se ferme et le moteur ne survit
//!    pas en orphelin sur le poste.

use std::io::{self, BufRead, Write};

/// Version du protocole. L'application refuse un moteur qu'elle ne reconnaît pas.
const PROTOCOL_VERSION: u32 = 1;

fn main() {
    let stdin = io::stdin();
    let mut stdout = io::stdout();

    // Poignée de main : l'application lit cette ligne avant toute requête.
    let _ = writeln!(
        stdout,
        r#"{{"ev":"hello","protocol":{},"engine":"caredesk-infer","version":"{}"}}"#,
        PROTOCOL_VERSION,
        env!("CARGO_PKG_VERSION")
    );
    let _ = stdout.flush();

    // Boucle principale. `lines()` se termine sur EOF : c'est le chien de garde.
    for line in stdin.lock().lines() {
        let line = match line {
            Ok(l) => l,
            Err(_) => break, // tube rompu — on sort
        };
        if line.trim().is_empty() {
            continue;
        }
        // Le traitement des requêtes arrive au jalon 0.3.
        let _ = writeln!(
            stdout,
            r#"{{"ev":"error","code":"not_implemented","detail":"jalon 0.2 — squelette"}}"#
        );
        let _ = stdout.flush();
    }
    // EOF atteint : le parent a fermé le tube ou s'est arrêté. On sort proprement.
}

#[cfg(test)]
mod tests {
    use super::PROTOCOL_VERSION;

    #[test]
    fn protocol_version_est_fixee() {
        // Garde-fou : toute évolution du protocole doit être délibérée,
        // et accompagnée de la mise à jour du superviseur côté application.
        assert_eq!(PROTOCOL_VERSION, 1);
    }
}
