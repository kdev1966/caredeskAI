//! Boucle de génération : invite → jetons → texte.
//!
//! Le gabarit de conversation est écrit à la main plutôt qu'interprété — cela
//! demanderait un moteur de gabarits Jinja. En contrepartie, [`verifier_gabarit`]
//! confronte notre formatage à celui que le GGUF déclare, pour que l'écart se
//! voie au test plutôt qu'en production.

use crate::model::{self, ModelInfo};
use candle_core::{Device, Tensor};
use candle_transformers::generation::LogitsProcessor;
use candle_transformers::models::quantized_qwen3::ModelWeights;
use std::path::Path;
use std::time::{Duration, Instant};
use tokenizers::Tokenizer;

#[derive(Debug)]
pub enum Error {
    Model(model::Error),
    Candle(candle_core::Error),
    Tokenizer(String),
}

impl std::fmt::Display for Error {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        match self {
            Error::Model(e) => write!(f, "{e}"),
            Error::Candle(e) => write!(f, "calcul : {e}"),
            Error::Tokenizer(e) => write!(f, "tokenisation : {e}"),
        }
    }
}
impl std::error::Error for Error {}
impl From<model::Error> for Error {
    fn from(e: model::Error) -> Self {
        Error::Model(e)
    }
}
impl From<candle_core::Error> for Error {
    fn from(e: candle_core::Error) -> Self {
        Error::Candle(e)
    }
}

pub type Result<T> = std::result::Result<T, Error>;

/// Marqueurs ChatML du gabarit Qwen3.
const IM_START: &str = "<|im_start|>";
const IM_END: &str = "<|im_end|>";
/// Le gabarit embarqué **pré-ferme le bloc de raisonnement** : son bloc de
/// génération émet `<|im_start|>assistant\n<think>\n\n</think>\n\n`. Omettre ce
/// suffixe laisserait le modèle produire des jetons de raisonnement — coûteux, et
/// sans aucune erreur pour le signaler. Pour une sélection dans une liste fermée,
/// ces jetons sont du temps perdu.
const OUVERTURE_ASSISTANT: &str = "<|im_start|>assistant\n<think>\n\n</think>\n\n";

/// Formate une conversation à un tour selon le gabarit Qwen3.
pub fn chat_prompt(systeme: Option<&str>, utilisateur: &str) -> String {
    let mut p = String::new();
    if let Some(s) = systeme {
        p.push_str(&format!("{IM_START}system\n{s}{IM_END}\n"));
    }
    p.push_str(&format!("{IM_START}user\n{utilisateur}{IM_END}\n"));
    p.push_str(OUVERTURE_ASSISTANT);
    p
}

/// Vérifie que le gabarit déclaré par le modèle emploie bien les marqueurs que
/// [`chat_prompt`] écrit. Une divergence signifierait que le formatage est faux —
/// défaut qui dégrade la qualité sans jamais lever d'erreur.
pub fn verifier_gabarit(info: &ModelInfo) -> std::result::Result<(), String> {
    let Some(gabarit) = &info.chat_template else {
        return Err("le modèle ne déclare aucun gabarit de conversation".into());
    };
    for marqueur in [IM_START, IM_END, "<think>", "</think>"] {
        if !gabarit.contains(marqueur) {
            return Err(format!("le gabarit du modèle n'emploie pas « {marqueur} »"));
        }
    }
    Ok(())
}

#[derive(Debug, Clone)]
pub struct Stats {
    pub prompt_tokens: usize,
    pub generated_tokens: usize,
    /// Traitement de l'invite : une seule passe sur toute la séquence.
    pub prefill: Duration,
    /// Génération jeton par jeton.
    pub decode: Duration,
}

impl Stats {
    /// Le chiffre du point de décision 0.7 : jetons produits par seconde,
    /// hors traitement de l'invite.
    pub fn tokens_per_second(&self) -> f64 {
        let s = self.decode.as_secs_f64();
        if s <= 0.0 || self.generated_tokens == 0 {
            return 0.0;
        }
        self.generated_tokens as f64 / s
    }
}

pub struct Generator {
    model: ModelWeights,
    tokenizer: Tokenizer,
    device: Device,
    /// Jetons qui terminent une réponse. On y met celui que le GGUF déclare et
    /// `<|im_end|>` résolu par le tokenizer : selon les conversions, les deux ne
    /// coïncident pas toujours, et rater l'arrêt coûte une génération entière.
    eos_ids: Vec<u32>,
    pub info: ModelInfo,
}

impl Generator {
    pub fn load(modele: &Path, tokenizer: &Path) -> Result<Self> {
        let device = Device::Cpu;
        let (model, info) = model::load(modele, &device)?;
        let tokenizer =
            Tokenizer::from_file(tokenizer).map_err(|e| Error::Tokenizer(e.to_string()))?;

        let mut eos_ids = Vec::new();
        if let Some(id) = info.eos_token_id {
            eos_ids.push(id);
        }
        if let Some(id) = tokenizer.token_to_id(IM_END) {
            if !eos_ids.contains(&id) {
                eos_ids.push(id);
            }
        }

        Ok(Self {
            model,
            tokenizer,
            device,
            eos_ids,
            info,
        })
    }

    /// Génère au plus `max_tokens` jetons à partir de l'invite.
    ///
    /// `temperature` à `None` donne un décodage déterministe (argmax). C'est le
    /// défaut voulu : dans un logiciel médical, deux exécutions sur la même
    /// entrée doivent donner la même proposition.
    pub fn generate(
        &mut self,
        prompt: &str,
        max_tokens: usize,
        temperature: Option<f64>,
    ) -> Result<(String, Stats)> {
        // Chaque génération repart d'un cache vide : sans cela, la requête
        // suivante hériterait du contexte de la précédente. La réutilisation
        // délibérée de préfixe est un autre sujet — tâche D.1.
        self.model.clear_kv_cache();

        let encodage = self
            .tokenizer
            .encode(prompt, true)
            .map_err(|e| Error::Tokenizer(e.to_string()))?;
        let mut ids: Vec<u32> = encodage.get_ids().to_vec();
        let prompt_tokens = ids.len();

        let mut processeur = LogitsProcessor::new(42, temperature, None);
        let mut produits: Vec<u32> = Vec::new();

        // Passe d'invite : toute la séquence d'un coup.
        let debut_prefill = Instant::now();
        let entree = Tensor::new(ids.as_slice(), &self.device)?.unsqueeze(0)?;
        let mut logits = self.model.forward(&entree, 0)?.squeeze(0)?;
        let prefill = debut_prefill.elapsed();

        // Décodage : un jeton à la fois.
        let debut_decode = Instant::now();
        for _ in 0..max_tokens {
            let jeton = processeur.sample(&logits)?;
            if self.eos_ids.contains(&jeton) {
                break;
            }
            produits.push(jeton);
            ids.push(jeton);

            let entree = Tensor::new(&[jeton], &self.device)?.unsqueeze(0)?;
            logits = self.model.forward(&entree, ids.len() - 1)?.squeeze(0)?;
        }
        let decode = debut_decode.elapsed();

        let texte = self
            .tokenizer
            .decode(&produits, true)
            .map_err(|e| Error::Tokenizer(e.to_string()))?;

        Ok((
            texte,
            Stats {
                prompt_tokens,
                generated_tokens: produits.len(),
                prefill,
                decode,
            },
        ))
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn l_invite_pre_ferme_le_bloc_de_raisonnement() {
        let p = chat_prompt(Some("Tu es un assistant médical."), "Bonjour");
        // Le suffixe qui évite les jetons de raisonnement.
        assert!(
            p.ends_with("<|im_start|>assistant\n<think>\n\n</think>\n\n"),
            "invite produite : {p:?}"
        );
        assert!(p.contains("<|im_start|>system\nTu es un assistant médical.<|im_end|>"));
        assert!(p.contains("<|im_start|>user\nBonjour<|im_end|>"));
    }

    #[test]
    fn invite_sans_consigne_systeme() {
        let p = chat_prompt(None, "Bonjour");
        assert!(!p.contains("system"));
        assert!(p.starts_with("<|im_start|>user\n"));
    }

    #[test]
    fn debit_nul_si_rien_n_a_ete_produit() {
        let s = Stats {
            prompt_tokens: 10,
            generated_tokens: 0,
            prefill: Duration::from_millis(100),
            decode: Duration::from_millis(0),
        };
        assert_eq!(s.tokens_per_second(), 0.0);
    }

    #[test]
    fn debit_calcule_sur_le_decodage_seul() {
        let s = Stats {
            prompt_tokens: 10,
            generated_tokens: 20,
            prefill: Duration::from_secs(5), // ne doit pas peser sur le débit
            decode: Duration::from_secs(2),
        };
        assert!((s.tokens_per_second() - 10.0).abs() < 1e-9);
    }

    #[test]
    fn le_gabarit_du_modele_confirme_notre_formatage() {
        let path = std::path::Path::new(env!("CARGO_MANIFEST_DIR"))
            .parent()
            .unwrap()
            .join("models")
            .join("Luth-1.7B-Instruct-Q8_0.gguf");
        if !path.exists() {
            eprintln!("modèle de développement absent — test ignoré");
            return;
        }
        let info = model::inspect(&path).expect("inspection");
        verifier_gabarit(&info).expect("le gabarit du modèle doit valider notre formatage");
    }
}
