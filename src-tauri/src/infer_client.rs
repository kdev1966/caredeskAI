//! Superviseur du moteur d'inférence — tâche B.2.
//!
//! Le moteur vit dans un **processus séparé**. Ce module l'engendre, dialogue
//! avec lui, le surveille et l'éteint. C'est la pièce dont dépend toute la
//! promesse de fiabilité du sidecar, et la révision d'architecture demandait de
//! l'écrire **avant** la première fonction visible — pas après.
//!
//! Quatre garde-fous, chacun répondant à une défaillance précise :
//!
//! | Défaillance | Réponse |
//! |---|---|
//! | le moteur plante | le processus enfant meurt seul, CareDesk continue |
//! | CareDesk meurt brutalement | le tube se ferme, le moteur sort sur EOF |
//! | le moteur plante en boucle | disjoncteur : après 3 sorties, on cesse |
//! | le moteur reste chargé pour rien | extinction après inactivité |

use serde::Serialize;
use std::io::{BufRead, BufReader, Write};
use std::process::{Child, ChildStdin, ChildStdout, Command, Stdio};
use std::sync::Mutex;
use std::time::{Duration, Instant};

/// Version de protocole que cette application sait parler.
const PROTOCOLE_ATTENDU: u32 = 1;

/// Sorties anormales rapprochées au-delà desquelles on cesse de redémarrer.
///
/// Sans disjoncteur, un moteur qui plante au chargement serait relancé
/// indéfiniment : le poste ralentirait sans que personne comprenne pourquoi.
const ECHECS_AVANT_DISJONCTION: u32 = 3;

/// Durée d'inactivité au-delà de laquelle le moteur est éteint.
///
/// Réglée sur le rythme d'un cabinet : une consultation dure quinze à trente
/// minutes, et les fonctions IA se déclenchent au début et à la fin. Trop court,
/// on repaie le chargement à chaque patient ; trop long, la mémoire reste prise
/// toute la journée.
const INACTIVITE_PAR_DEFAUT: Duration = Duration::from_secs(10 * 60);

#[derive(Debug, Clone, Serialize, PartialEq)]
#[serde(rename_all = "snake_case", tag = "etat")]
pub enum EtatMoteur {
    /// Aucun processus. Coût mémoire réel : zéro.
    Arrete,
    Pret {
        /// Faux si le binaire a été compilé sans jeu d'instructions vectoriel :
        /// le débit serait divisé par quatre, et rien d'autre ne le dirait.
        avx: bool,
        modele: Option<String>,
    },
    /// Le disjoncteur a sauté. L'état est affiché dans les paramètres plutôt que
    /// silencieusement réessayé.
    Disjoncte { echecs: u32, derniere_erreur: String },
}

struct Processus {
    enfant: Child,
    entree: ChildStdin,
    sortie: BufReader<ChildStdout>,
    avx: bool,
    modele: Option<String>,
    derniere_activite: Instant,
}

pub struct Superviseur {
    binaire: std::path::PathBuf,
    inactivite: Duration,
    interne: Mutex<Interne>,
}

#[derive(Default)]
struct Interne {
    processus: Option<Processus>,
    echecs: u32,
    derniere_erreur: String,
}

/// Localise le binaire du moteur.
///
/// `bundle.externalBin` place le sidecar **à côté de l'exécutable principal**,
/// pas dans le répertoire de ressources — c'est une erreur que j'ai faite en
/// écrivant le superviseur, et elle est silencieuse : le processus ne démarre
/// simplement jamais, et le disjoncteur finit par s'ouvrir sans dire pourquoi.
///
/// En développement, le binaire n'est pas empaqueté : on retombe sur la sortie
/// de `cargo build --release`, pour que la fonction soit utilisable sans avoir
/// à empaqueter à chaque essai.
pub fn chemin_du_moteur() -> std::path::PathBuf {
    let nom = if cfg!(windows) {
        "caredesk-infer.exe"
    } else {
        "caredesk-infer"
    };

    if let Ok(exe) = std::env::current_exe() {
        let mut dossier = exe.parent();
        // On remonte quelques niveaux : l'exécutable empaqueté a le sidecar pour
        // voisin, mais en développement il vit dans target/debug — et un binaire
        // de test dans target/debug/deps, un niveau plus bas encore. Chercher à
        // profondeur fixe échouait précisément là.
        for _ in 0..3 {
            let Some(d) = dossier else { break };
            if d.join(nom).exists() {
                return d.join(nom);
            }
            let dev = d.join("release").join(nom);
            if dev.exists() {
                return dev;
            }
            dossier = d.parent();
        }
    }
    // Dernier recours : on laisse le système chercher dans le PATH. L'échec
    // sera explicite dans l'état du superviseur.
    std::path::PathBuf::from(nom)
}

impl Superviseur {
    pub fn new(binaire: std::path::PathBuf) -> Self {
        Self {
            binaire,
            inactivite: INACTIVITE_PAR_DEFAUT,
            interne: Mutex::new(Interne::default()),
        }
    }

    #[cfg(test)]
    pub fn avec_inactivite(binaire: std::path::PathBuf, inactivite: Duration) -> Self {
        Self { binaire, inactivite, interne: Mutex::new(Interne::default()) }
    }

    pub fn etat(&self) -> EtatMoteur {
        let i = self.interne.lock().expect("verrou empoisonné");
        Self::etat_de(&i)
    }

    fn etat_de(i: &Interne) -> EtatMoteur {
        if i.echecs >= ECHECS_AVANT_DISJONCTION {
            return EtatMoteur::Disjoncte {
                echecs: i.echecs,
                derniere_erreur: i.derniere_erreur.clone(),
            };
        }
        match &i.processus {
            Some(p) => EtatMoteur::Pret { avx: p.avx, modele: p.modele.clone() },
            None => EtatMoteur::Arrete,
        }
    }

    /// Éteint le moteur s'il est resté inactif au-delà de la fenêtre.
    ///
    /// À appeler périodiquement. Rend `true` si une extinction a eu lieu.
    pub fn eteindre_si_inactif(&self) -> bool {
        let mut i = self.interne.lock().expect("verrou empoisonné");
        let inactif = matches!(&i.processus, Some(p) if p.derniere_activite.elapsed() > self.inactivite);
        if inactif {
            Self::arreter(&mut i);
            return true;
        }
        false
    }

    /// Arrête le moteur immédiatement. La mémoire revient **entièrement** au
    /// système — c'est la garantie qu'un déchargement en processus unique ne
    /// peut pas offrir.
    pub fn arreter_maintenant(&self) {
        let mut i = self.interne.lock().expect("verrou empoisonné");
        Self::arreter(&mut i);
    }

    fn arreter(i: &mut Interne) {
        if let Some(mut p) = i.processus.take() {
            // Fermer stdin d'abord : le moteur sort de lui-même sur EOF. Le tuer
            // n'est qu'un filet, pour le cas où il ne le ferait pas.
            drop(p.entree);
            let _ = p.enfant.kill();
            let _ = p.enfant.wait();
        }
    }

    /// Remet le disjoncteur à zéro, après intervention de l'utilisateur.
    pub fn rearmer(&self) {
        let mut i = self.interne.lock().expect("verrou empoisonné");
        i.echecs = 0;
        i.derniere_erreur.clear();
    }

    /// Engendre le moteur et lit sa poignée de main.
    fn demarrer(&self, i: &mut Interne) -> Result<(), String> {
        if i.echecs >= ECHECS_AVANT_DISJONCTION {
            return Err(format!(
                "disjoncteur ouvert après {} échecs — dernière erreur : {}",
                i.echecs, i.derniere_erreur
            ));
        }

        let mut enfant = Command::new(&self.binaire)
            .stdin(Stdio::piped())
            .stdout(Stdio::piped())
            .stderr(Stdio::null())
            .spawn()
            .map_err(|e| format!("démarrage de {:?} : {e}", self.binaire))?;

        let entree = enfant.stdin.take().ok_or("stdin indisponible")?;
        let mut sortie = BufReader::new(enfant.stdout.take().ok_or("stdout indisponible")?);

        let mut ligne = String::new();
        sortie
            .read_line(&mut ligne)
            .map_err(|e| format!("poignée de main illisible : {e}"))?;
        let hello: serde_json::Value = serde_json::from_str(ligne.trim())
            .map_err(|e| format!("poignée de main illisible : {e}"))?;

        let protocole = hello.get("protocol").and_then(|v| v.as_u64()).unwrap_or(0) as u32;
        if protocole != PROTOCOLE_ATTENDU {
            let _ = enfant.kill();
            return Err(format!(
                "version de protocole {protocole}, attendue {PROTOCOLE_ATTENDU} — \
                 les deux binaires sont livrés ensemble, une divergence signale \
                 une installation abîmée"
            ));
        }

        i.processus = Some(Processus {
            enfant,
            entree,
            sortie,
            avx: hello.get("avx").and_then(|v| v.as_bool()).unwrap_or(false),
            modele: None,
            derniere_activite: Instant::now(),
        });
        Ok(())
    }

    /// Envoie une requête et rend l'événement correspondant.
    ///
    /// Démarre le moteur si besoin. Une défaillance incrémente le compteur du
    /// disjoncteur : trois de suite et l'on cesse d'essayer.
    pub fn demander(&self, requete: &serde_json::Value) -> Result<serde_json::Value, String> {
        let mut i = self.interne.lock().expect("verrou empoisonné");
        if i.processus.is_none() {
            if let Err(e) = self.demarrer(&mut i) {
                i.echecs += 1;
                i.derniere_erreur = e.clone();
                return Err(e);
            }
        }

        let resultat = (|| -> Result<serde_json::Value, String> {
            let p = i.processus.as_mut().ok_or("moteur absent")?;
            writeln!(p.entree, "{requete}").map_err(|e| format!("écriture : {e}"))?;
            p.entree.flush().map_err(|e| format!("écriture : {e}"))?;

            let mut ligne = String::new();
            let n = p.sortie.read_line(&mut ligne).map_err(|e| format!("lecture : {e}"))?;
            if n == 0 {
                // Zéro octet : le moteur est mort en cours de requête.
                return Err("le moteur s'est arrêté pendant la requête".into());
            }
            p.derniere_activite = Instant::now();
            serde_json::from_str(ligne.trim()).map_err(|e| format!("réponse illisible : {e}"))
        })();

        match resultat {
            Ok(v) => {
                i.echecs = 0;
                Ok(v)
            }
            Err(e) => {
                // Le processus est suspect : on le supprime plutôt que de
                // continuer à dialoguer avec un tube dans un état inconnu.
                Self::arreter(&mut i);
                i.echecs += 1;
                i.derniere_erreur = e.clone();
                Err(e)
            }
        }
    }
}

impl Drop for Superviseur {
    fn drop(&mut self) {
        if let Ok(mut i) = self.interne.lock() {
            Self::arreter(&mut i);
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn binaire_moteur() -> Option<std::path::PathBuf> {
        // Le moteur vit dans un autre paquet de l'espace de travail ; il n'est
        // pas forcement compile quand cette suite tourne.
        let p = std::path::Path::new(env!("CARGO_MANIFEST_DIR"))
            .parent()?
            .join("target/release/caredesk-infer");
        p.exists().then_some(p)
    }

    /// La résolution doit rendre un chemin **exploitable**, pas un nom nu.
    ///
    /// Ce test attrape la classe d'erreur que je viens de corriger : chercher le
    /// sidecar au mauvais endroit ne lève rien, le processus ne démarre jamais,
    /// et le disjoncteur s'ouvre sans expliquer pourquoi.
    #[test]
    fn le_chemin_du_moteur_est_resolu() {
        let p = chemin_du_moteur();
        let nom = p.file_name().unwrap().to_string_lossy();
        assert!(nom.starts_with("caredesk-infer"), "nom inattendu : {nom}");
        if binaire_moteur().is_some() {
            // Le moteur est compilé : la résolution doit le trouver, pas
            // retomber sur le nom nu.
            assert!(p.is_absolute(), "chemin non résolu alors que le binaire existe : {p:?}");
            assert!(p.exists(), "chemin résolu vers un fichier inexistant : {p:?}");
        }
    }

    #[test]
    fn un_binaire_absent_ne_fait_pas_paniquer_mais_disjoncte() {
        let s = Superviseur::new("/chemin/qui/n/existe/pas".into());
        assert_eq!(s.etat(), EtatMoteur::Arrete);

        for _ in 0..ECHECS_AVANT_DISJONCTION {
            assert!(s.demander(&serde_json::json!({"op":"ping","id":"x"})).is_err());
        }
        // Au troisieme echec, on cesse d'essayer et l'etat le dit.
        match s.etat() {
            EtatMoteur::Disjoncte { echecs, derniere_erreur } => {
                assert_eq!(echecs, ECHECS_AVANT_DISJONCTION);
                assert!(!derniere_erreur.is_empty());
            }
            autre => panic!("attendu disjoncté, obtenu {autre:?}"),
        }
        // Et la tentative suivante est refusee sans meme engendrer un processus.
        let e = s.demander(&serde_json::json!({"op":"ping","id":"y"})).unwrap_err();
        assert!(e.contains("disjoncteur"), "{e}");
    }

    #[test]
    fn le_rearmement_referme_le_disjoncteur() {
        let s = Superviseur::new("/chemin/absent".into());
        for _ in 0..ECHECS_AVANT_DISJONCTION {
            let _ = s.demander(&serde_json::json!({"op":"ping","id":"x"}));
        }
        assert!(matches!(s.etat(), EtatMoteur::Disjoncte { .. }));
        s.rearmer();
        assert_eq!(s.etat(), EtatMoteur::Arrete);
    }

    #[test]
    fn dialogue_reel_avec_le_moteur() {
        let Some(bin) = binaire_moteur() else {
            eprintln!("moteur non compilé — test ignoré");
            return;
        };
        let s = Superviseur::new(bin);

        let r = s.demander(&serde_json::json!({"op":"ping","id":"p1"})).expect("ping");
        assert_eq!(r["ev"], "pong");
        assert_eq!(r["id"], "p1");

        // Le moteur est engendre au premier besoin, pas au demarrage.
        match s.etat() {
            EtatMoteur::Pret { .. } => {}
            autre => panic!("attendu prêt, obtenu {autre:?}"),
        }

        // Une requete sans modele charge doit etre refusee proprement, sans
        // tuer le processus : l'etat reste utilisable.
        let r = s
            .demander(&serde_json::json!({"op":"rank","id":"r1","prompt":"x","allowed":["a"]}))
            .expect("réponse attendue");
        assert_eq!(r["ev"], "error");
        assert_eq!(r["code"], "aucun_modele");
        assert!(matches!(s.etat(), EtatMoteur::Pret { .. }));

        s.arreter_maintenant();
        assert_eq!(s.etat(), EtatMoteur::Arrete);
    }

    #[test]
    fn l_extinction_par_inactivite_rend_la_memoire() {
        let Some(bin) = binaire_moteur() else { return };
        let s = Superviseur::avec_inactivite(bin, Duration::from_millis(50));
        let _ = s.demander(&serde_json::json!({"op":"ping","id":"p"})).expect("ping");
        assert!(matches!(s.etat(), EtatMoteur::Pret { .. }));

        std::thread::sleep(Duration::from_millis(120));
        assert!(s.eteindre_si_inactif(), "l'extinction aurait dû avoir lieu");
        assert_eq!(s.etat(), EtatMoteur::Arrete);
        // Et une extinction sur un moteur deja arrete ne fait rien.
        assert!(!s.eteindre_si_inactif());
    }
}
