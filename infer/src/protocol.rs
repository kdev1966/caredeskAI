//! Protocole entre l'application et le moteur — tâche B.1.
//!
//! Une requête par ligne sur `stdin`, un événement par ligne sur `stdout`.
//!
//! **Ligne-orienté, et jamais un socket.** Les tubes anonymes entre parent et
//! enfant ne touchent pas la pile réseau : aucun port ouvert, aucune connexion
//! possible depuis un autre processus. Pour un diagnostic ou un numéro CNAM, la
//! différence n'est pas théorique.

use serde::{Deserialize, Serialize};

/// Version du protocole. L'application refuse un moteur qu'elle ne reconnaît pas.
///
/// Les deux binaires étant livrés ensemble, une divergence signale une
/// installation abîmée — pas une incompatibilité à gérer.
pub const PROTOCOL_VERSION: u32 = 1;

#[derive(Debug, Deserialize)]
#[serde(tag = "op", rename_all = "snake_case")]
pub enum Requete {
    /// Vérifie que le moteur répond, sans rien charger.
    Ping { id: String },
    /// Charge un modèle. Refusé si l'empreinte estimée dépasse le budget.
    Load {
        id: String,
        model: String,
        tokenizer: String,
        /// Budget mémoire en mébioctets. **Sans budget, pas de garde-fou** :
        /// le moteur chargerait jusqu'à faire pagineer un poste à 8 Go.
        mem_budget_mb: Option<u64>,
    },
    /// Classe des candidats par vraisemblance. La forme dont le codage CIM-10
    /// a besoin : le médecin voit plusieurs propositions ordonnées.
    Rank {
        id: String,
        prompt: String,
        allowed: Vec<String>,
    },
    /// Génère une valeur unique, contrainte à l'énumération.
    Generate {
        id: String,
        prompt: String,
        allowed: Vec<String>,
        max_tokens: Option<usize>,
    },
    /// Libère le modèle sans arrêter le processus.
    Unload { id: String },
}

impl Requete {
    pub fn id(&self) -> &str {
        match self {
            Requete::Ping { id }
            | Requete::Load { id, .. }
            | Requete::Rank { id, .. }
            | Requete::Generate { id, .. }
            | Requete::Unload { id } => id,
        }
    }
}

#[derive(Debug, Serialize)]
pub struct Choix {
    pub value: String,
    pub score: f64,
}

#[derive(Debug, Serialize)]
#[serde(tag = "ev", rename_all = "snake_case")]
pub enum Evenement {
    /// Émis au démarrage, avant toute requête. `avx` et `f16c` disent si le
    /// binaire a été compilé avec les jeux d'instructions vectoriels : sans eux
    /// le débit est quatre fois moindre, et rien d'autre ne le signalerait.
    Hello {
        protocol: u32,
        engine: &'static str,
        version: &'static str,
        avx: bool,
        f16c: bool,
    },
    Pong {
        id: String,
    },
    Ready {
        id: String,
        loaded_ms: u64,
        architecture: String,
        rss_estimate_mb: u64,
    },
    Ranked {
        id: String,
        choices: Vec<Choix>,
        ms: u64,
    },
    Done {
        id: String,
        text: String,
        tokens: usize,
        ms: u64,
    },
    Unloaded {
        id: String,
    },
    Error {
        id: String,
        code: &'static str,
        detail: String,
    },
}

impl Evenement {
    /// Sérialise en une ligne. Une erreur de sérialisation ne doit pas faire
    /// taire le moteur : on rend un événement d'erreur minimal plutôt que rien.
    pub fn ligne(&self) -> String {
        serde_json::to_string(self).unwrap_or_else(|e| {
            format!(r#"{{"ev":"error","id":"","code":"serialisation","detail":"{e}"}}"#)
        })
    }
}

/// Analyse une ligne de requête.
pub fn lire_requete(ligne: &str) -> Result<Requete, String> {
    serde_json::from_str(ligne).map_err(|e| e.to_string())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn analyse_les_requetes_attendues() {
        let r = lire_requete(r#"{"op":"ping","id":"a1"}"#).unwrap();
        assert!(matches!(r, Requete::Ping { .. }));
        assert_eq!(r.id(), "a1");

        let r = lire_requete(
            r#"{"op":"rank","id":"c2","prompt":"...","allowed":["J03.0","I10"]}"#,
        )
        .unwrap();
        match r {
            Requete::Rank { allowed, .. } => assert_eq!(allowed.len(), 2),
            _ => panic!("mauvaise variante"),
        }
    }

    #[test]
    fn une_requete_inconnue_est_refusee_et_non_ignoree() {
        // Ignorer silencieusement laisserait l'application attendre une réponse
        // qui ne viendrait jamais.
        assert!(lire_requete(r#"{"op":"inconnue","id":"x"}"#).is_err());
        assert!(lire_requete("pas du json").is_err());
        assert!(lire_requete(r#"{"id":"sans op"}"#).is_err());
    }

    #[test]
    fn le_budget_memoire_est_facultatif_mais_transmis() {
        let r = lire_requete(
            r#"{"op":"load","id":"l1","model":"m.gguf","tokenizer":"t.json","mem_budget_mb":3800}"#,
        )
        .unwrap();
        match r {
            Requete::Load { mem_budget_mb, .. } => assert_eq!(mem_budget_mb, Some(3800)),
            _ => panic!(),
        }
        let r = lire_requete(
            r#"{"op":"load","id":"l2","model":"m.gguf","tokenizer":"t.json"}"#,
        )
        .unwrap();
        match r {
            Requete::Load { mem_budget_mb, .. } => assert_eq!(mem_budget_mb, None),
            _ => panic!(),
        }
    }

    #[test]
    fn les_evenements_tiennent_sur_une_ligne() {
        let e = Evenement::Ranked {
            id: "c2".into(),
            choices: vec![Choix { value: "J03.0".into(), score: -0.31 }],
            ms: 1200,
        };
        let l = e.ligne();
        assert!(!l.contains('\n'), "un événement doit tenir sur une ligne : {l}");
        assert!(l.contains(r#""ev":"ranked""#), "{l}");
        assert!(l.contains("J03.0"), "{l}");
    }

    #[test]
    fn la_poignee_de_main_annonce_les_noyaux_compiles() {
        let l = Evenement::Hello {
            protocol: PROTOCOL_VERSION,
            engine: "caredesk-infer",
            version: "0.1.0",
            avx: false,
            f16c: false,
        }
        .ligne();
        // Un binaire compile sans jeu d'instructions vectoriel doit etre
        // detectable par le superviseur, pas seulement lent.
        assert!(l.contains(r#""avx":false"#), "{l}");
    }
}
