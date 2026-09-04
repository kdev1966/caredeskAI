//! Boucle de génération : invite → jetons → texte.
//!
//! Le gabarit de conversation est écrit à la main plutôt qu'interprété — cela
//! demanderait un moteur de gabarits Jinja. En contrepartie, [`verifier_gabarit`]
//! confronte notre formatage à celui que le GGUF déclare, pour que l'écart se
//! voie au test plutôt qu'en production.

use crate::constrain::{self, Contraintes};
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
    Contrainte(constrain::Error),
}

impl std::fmt::Display for Error {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        match self {
            Error::Model(e) => write!(f, "{e}"),
            Error::Candle(e) => write!(f, "calcul : {e}"),
            Error::Tokenizer(e) => write!(f, "tokenisation : {e}"),
            Error::Contrainte(e) => write!(f, "{e}"),
        }
    }
}
impl std::error::Error for Error {}
impl From<model::Error> for Error {
    fn from(e: model::Error) -> Self {
        Error::Model(e)
    }
}
impl From<constrain::Error> for Error {
    fn from(e: constrain::Error) -> Self {
        Error::Contrainte(e)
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
    pub(crate) model: ModelWeights,
    tokenizer: Tokenizer,
    device: Device,
    /// Jetons qui terminent une réponse. On y met celui que le GGUF déclare et
    /// `<|im_end|>` résolu par le tokenizer : selon les conversions, les deux ne
    /// coïncident pas toujours, et rater l'arrêt coûte une génération entière.
    eos_ids: Vec<u32>,
    /// Fabrique de parseurs, construite une fois : l'arbre de jetons est coûteux
    /// à bâtir, la grammaire ne l'est pas.
    contraintes: Contraintes,
    /// Modèle dont le cache KV contient déjà un préfixe traité.
    amorce: Option<Amorce>,
    pub info: ModelInfo,
}

/// Un préfixe fixe déjà digéré par le modèle.
///
/// **Fonctionne sans toucher à candle, mais pas gratuitement — corrigé par la
/// mesure.** J'avais écrit ici que le clonage ne dupliquait que des compteurs de
/// références, en me fondant sur la lecture des types : les poids sont des
/// `QMatMul::QTensor(Arc<QTensor>)`, le cache KV est fait de `Tensor`, eux-mêmes
/// des `Arc`. **C'était faux.** Mesuré le 2026-09-04 :
///
/// - clonage à froid, cache vide : **823 ms**
/// - clonage après une passe d'invite : **676 ms**
///
/// À la vitesse d'une copie mémoire ordinaire, cela correspond à environ 2 à
/// 3 Go réellement dupliqués — ce qui explique aussi le surcoût mémoire fixe
/// relevé plus bas. Quelque chose dans `ModelWeights` n'est donc pas partagé.
///
/// Le mécanisme reste correct — le clone diverge de l'original sans le corrompre,
/// chaque `forward` reconstruisant ses tenseurs de cache — mais **chaque clone
/// coûte 0,7 s et quelques gigaoctets**. Il faut en faire le moins possible, et
/// surtout pas un par candidat.
///
/// *Leçon de méthode : lire des types ne remplace pas une mesure.*
///
/// C'est la réponse au constat du banc 0.6 : le catalogue de codes est un
/// préfixe fixe de ~350 jetons, il ne doit être payé qu'une fois.
///
/// ## Mesuré le 2026-09-04 — le gain est réel, le coût mémoire aussi
///
/// | | sans amorçage | avec amorçage |
/// |---|---|---|
/// | latence par proposition | 14,65 s | **2,60 s** |
/// | RSS maximale | 3 638 Mo | **6 199 Mo** |
///
/// Le surcoût mémoire est **fixe** : 6 208 Mo pour un passage, 6 199 Mo pour
/// cinq. Ce n'est donc pas une fuite, mais 6,2 Go sur un poste à 8 Go n'est pas
/// livrable.
///
/// **À investiguer avant la tâche C.5**, deux hypothèses non départagées :
/// un pic transitoire pendant le traitement du préfixe en une seule passe — que
/// découperait un traitement par blocs — ou un coût retenu par la coexistence du
/// modèle original et de son clone amorcé. La mesure ne tranche pas, et il ne
/// faut pas conclure sans elle.
///
/// **Atténuation déjà prévue :** le pré-filtrage FTS5 (tâche C.0) ramène le
/// catalogue de ~14 000 codes à une vingtaine, donc le préfixe de 243 jetons à
/// quelques dizaines. Un préfixe court rend peut-être l'amorçage inutile.
struct Amorce {
    modele: ModelWeights,
    jetons: usize,
}

impl Generator {
    pub fn load(modele: &Path, tokenizer_path: &Path) -> Result<Self> {
        let device = Device::Cpu;
        let (model, info) = model::load(modele, &device)?;
        let tokenizer =
            Tokenizer::from_file(tokenizer_path).map_err(|e| Error::Tokenizer(e.to_string()))?;

        let mut eos_ids = Vec::new();
        if let Some(id) = info.eos_token_id {
            eos_ids.push(id);
        }
        if let Some(id) = tokenizer.token_to_id(IM_END) {
            if !eos_ids.contains(&id) {
                eos_ids.push(id);
            }
        }

        let contraintes = Contraintes::new(
            tokenizer_path,
            info.vocab_size as usize,
            info.eos_token_id,
        )?;

        Ok(Self {
            model,
            tokenizer,
            device,
            eos_ids,
            contraintes,
            amorce: None,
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

    /// Traite un préfixe fixe une seule fois et conserve l'état obtenu.
    ///
    /// Le préfixe doit se terminer sur une frontière naturelle — fin de ligne,
    /// fin de bloc — car il sera tokenisé séparément du suffixe. Couper au milieu
    /// d'un mot ferait diverger la tokenisation de celle d'une invite entière.
    pub fn amorcer(&mut self, prefixe: &str) -> Result<usize> {
        self.model.clear_kv_cache();

        let encodage = self
            .tokenizer
            .encode(prefixe, true)
            .map_err(|e| Error::Tokenizer(e.to_string()))?;
        let ids: Vec<u32> = encodage.get_ids().to_vec();

        let entree = Tensor::new(ids.as_slice(), &self.device)?.unsqueeze(0)?;
        let _ = self.model.forward(&entree, 0)?;

        self.amorce = Some(Amorce {
            modele: self.model.clone(),
            jetons: ids.len(),
        });
        Ok(ids.len())
    }

    /// Sélection contrainte repartant du préfixe amorcé.
    ///
    /// Seul le suffixe est traité : le catalogue ne repasse pas par le modèle.
    pub fn generate_constrained_amorce(
        &mut self,
        suffixe: &str,
        valeurs: &[&str],
        max_tokens: usize,
    ) -> Result<(String, Stats)> {
        let Some(amorce) = &self.amorce else {
            return Err(Error::Tokenizer(
                "aucun préfixe amorcé — appeler amorcer() d'abord".into(),
            ));
        };
        // Clonage bon marché : compteurs de références, pas les poids.
        let mut modele = amorce.modele.clone();
        let decalage = amorce.jetons;

        let mut session = self.contraintes.enumeration(valeurs)?;

        // Pas de jetons spéciaux : le début de séquence est déjà dans le préfixe.
        let encodage = self
            .tokenizer
            .encode(suffixe, false)
            .map_err(|e| Error::Tokenizer(e.to_string()))?;
        let mut ids: Vec<u32> = encodage.get_ids().to_vec();
        let prompt_tokens = ids.len();

        let mut processeur = LogitsProcessor::new(42, None, None);
        let mut produits: Vec<u32> = Vec::new();

        let debut_prefill = Instant::now();
        let entree = Tensor::new(ids.as_slice(), &self.device)?.unsqueeze(0)?;
        let mut logits = modele.forward(&entree, decalage)?.squeeze(0)?;
        let prefill = debut_prefill.elapsed();

        let debut_decode = Instant::now();
        for _ in 0..max_tokens {
            let contraints = session.masquer(&logits, &self.device)?;
            let jeton = processeur.sample(&contraints)?;
            if self.eos_ids.contains(&jeton) {
                break;
            }
            produits.push(jeton);
            ids.push(jeton);
            session.consommer(jeton)?;
            if session.termine() {
                break;
            }
            let entree = Tensor::new(&[jeton], &self.device)?.unsqueeze(0)?;
            logits = modele
                .forward(&entree, decalage + ids.len() - 1)?
                .squeeze(0)?;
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

    /// Classe **tous** les candidats par vraisemblance, au lieu d'en désigner un.
    ///
    /// L'évaluation du 2026-09-04 a montré que sur trois erreurs de codage, une
    /// seule était indiscutable : les deux autres portaient sur des cas
    /// réellement ambigus, où un médecin hésiterait aussi. Imposer une réponse
    /// unique transforme ces hésitations légitimes en échecs.
    ///
    /// **Le coût n'est pas nul, contrairement à ce que j'ai d'abord écrit.** Le
    /// traitement de l'invite — la partie chère — est bien fait une seule fois,
    /// mais chaque candidat exige un clone du modèle, et un clone coûte **0,7 s**
    /// (mesuré, voir [`Amorce`]). Cinq candidats ajoutent donc environ 3,5 s.
    ///
    /// Piste pour s'en affranchir, non implémentée : la plupart des codes
    /// diffèrent dès leur **premier jeton** — « J03.0 » et « I10 » n'ont rien en
    /// commun. Leur classement se lirait directement dans les logits de la passe
    /// d'invite, sans aucun clone. Seuls les candidats partageant un préfixe
    /// demanderaient une évaluation en profondeur.
    ///
    /// Le score est une log-vraisemblance **moyennée par jeton**. Sans cette
    /// normalisation, « J00 » l'emporterait sur « J03.0 » par le seul fait
    /// d'être plus court.
    pub fn classer_candidats(
        &mut self,
        prompt: &str,
        valeurs: &[&str],
    ) -> Result<Vec<(String, f64)>> {
        if valeurs.is_empty() {
            return Ok(Vec::new());
        }
        self.model.clear_kv_cache();

        let encodage = self
            .tokenizer
            .encode(prompt, true)
            .map_err(|e| Error::Tokenizer(e.to_string()))?;
        let ids: Vec<u32> = encodage.get_ids().to_vec();

        // La passe coûteuse, payée une fois pour tous les candidats.
        let entree = Tensor::new(ids.as_slice(), &self.device)?.unsqueeze(0)?;
        let logits_initiaux = self.model.forward(&entree, 0)?.squeeze(0)?;

        // Le clone d'état n'est payé que si au moins un candidat fait plusieurs
        // jetons. Sur une énumération de codes courts, il ne l'est jamais.
        let besoin_de_brancher = valeurs.iter().any(|v| {
            self.tokenizer
                .encode(*v, false)
                .map(|e| e.get_ids().len() > 1)
                .unwrap_or(true)
        });
        // Aucun candidat multi-jetons : on évite les 0,7 s et les gigaoctets.
        let etat = besoin_de_brancher.then(|| self.model.clone());

        let mut scores = Vec::with_capacity(valeurs.len());
        for valeur in valeurs {
            let jetons = self
                .tokenizer
                .encode(*valeur, false)
                .map_err(|e| Error::Tokenizer(e.to_string()))?;
            let jetons: Vec<u32> = jetons.get_ids().to_vec();
            if jetons.is_empty() {
                continue;
            }

            // Un candidat d'un seul jeton se lit directement dans les logits de
            // la passe d'invite : aucun clone, donc 0,7 s économisée. Beaucoup de
            // codes CIM-10 courts — « I10 », « R05 », « J00 » — sont dans ce cas.
            if jetons.len() == 1 {
                let score = log_vraisemblance(&logits_initiaux, jetons[0])?;
                scores.push((valeur.to_string(), score));
                continue;
            }

            // Au-delà, il faut brancher : chaque candidat poursuit sa propre
            // suite de jetons. Le clone est ici incompressible — et coûteux.
            let Some(base) = &etat else {
                // Impossible : `besoin_de_brancher` est vrai dès qu'un candidat
                // fait plus d'un jeton, et nous en tenons un.
                return Err(Error::Tokenizer(
                    "état de branchement absent alors qu'un candidat l'exige".into(),
                ));
            };
            let mut modele = base.clone();
            let mut logits = logits_initiaux.clone();
            let mut cumul = 0f64;

            for (i, jeton) in jetons.iter().enumerate() {
                cumul += log_vraisemblance(&logits, *jeton)?;
                // Inutile de propager après le dernier jeton.
                if i + 1 < jetons.len() {
                    let entree = Tensor::new(&[*jeton], &self.device)?.unsqueeze(0)?;
                    logits = modele
                        .forward(&entree, ids.len() + i)?
                        .squeeze(0)?;
                }
            }
            scores.push((valeur.to_string(), cumul / jetons.len() as f64));
        }

        // Du plus vraisemblable au moins vraisemblable.
        scores.sort_by(|a, b| b.1.partial_cmp(&a.1).unwrap_or(std::cmp::Ordering::Equal));
        Ok(scores)
    }

    /// Génère en n'autorisant **que** les valeurs d'une énumération fermée.
    ///
    /// C'est la forme dont le codage CIM-10 a besoin : le modèle ne choisit pas
    /// ses mots, il choisit une entrée dans une liste que nous contrôlons. Une
    /// valeur hors liste n'est pas filtrée après coup — elle est inatteignable.
    pub fn generate_constrained(
        &mut self,
        prompt: &str,
        valeurs: &[&str],
        max_tokens: usize,
    ) -> Result<(String, Stats)> {
        self.model.clear_kv_cache();
        let mut session = self.contraintes.enumeration(valeurs)?;

        let encodage = self
            .tokenizer
            .encode(prompt, true)
            .map_err(|e| Error::Tokenizer(e.to_string()))?;
        let mut ids: Vec<u32> = encodage.get_ids().to_vec();
        let prompt_tokens = ids.len();

        // Décodage déterministe : la contrainte fait le travail, le hasard n'a
        // rien à apporter et nuirait à la reproductibilité.
        let mut processeur = LogitsProcessor::new(42, None, None);
        let mut produits: Vec<u32> = Vec::new();

        let debut_prefill = Instant::now();
        let entree = Tensor::new(ids.as_slice(), &self.device)?.unsqueeze(0)?;
        let mut logits = self.model.forward(&entree, 0)?.squeeze(0)?;
        let prefill = debut_prefill.elapsed();

        let debut_decode = Instant::now();
        for _ in 0..max_tokens {
            // Le masque est appliqué aux logits, pas via sample_f — voir la
            // note du module `constrain`.
            let contraints = session.masquer(&logits, &self.device)?;
            let jeton = processeur.sample(&contraints)?;

            if self.eos_ids.contains(&jeton) {
                break;
            }
            produits.push(jeton);
            ids.push(jeton);
            session.consommer(jeton)?;
            if session.termine() {
                break;
            }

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

/// Log-vraisemblance d'un jeton, calculée de façon numériquement stable.
///
/// Le retrait du maximum avant l'exponentielle évite le débordement : sans lui,
/// un logit un peu grand donne `inf`, et le score devient `NaN` — silencieusement.
fn log_vraisemblance(logits: &Tensor, jeton: u32) -> Result<f64> {
    let v: Vec<f32> = logits.to_vec1()?;
    let max = v.iter().copied().fold(f32::NEG_INFINITY, f32::max);
    let somme_exp: f64 = v.iter().map(|x| ((x - max) as f64).exp()).sum();
    let logit = v[jeton as usize] as f64;
    Ok(logit - max as f64 - somme_exp.ln())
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

    fn modeles_de_dev() -> Option<(std::path::PathBuf, std::path::PathBuf)> {
        let base = std::path::Path::new(env!("CARGO_MANIFEST_DIR")).parent()?;
        let m = base.join("models").join("Luth-1.7B-Instruct-Q8_0.gguf");
        let t = base.join("models").join("Luth-1.7B-Instruct-tokenizer.json");
        (m.exists() && t.exists()).then_some((m, t))
    }

    /// **La propriété qui justifie toute l'architecture.**
    ///
    /// On pose une question dont la bonne réponse n'est dans aucune des valeurs
    /// autorisées. Le modèle *voudrait* répondre autre chose ; il ne le peut pas.
    /// La sortie reste dans la liste, non parce qu'on l'a filtrée après coup,
    /// mais parce qu'aucun autre jeton n'était atteignable au tirage.
    ///
    /// Le corollaire est tout aussi important et doit rester visible : la
    /// contrainte garantit la **forme**, jamais la **justesse**. C'est pourquoi
    /// toute sortie reste une proposition validée par le médecin.
    #[test]
    fn la_contrainte_tient_meme_quand_la_bonne_reponse_est_absente() {
        let Some((m, t)) = modeles_de_dev() else {
            eprintln!("modèle de développement absent — test ignoré");
            return;
        };
        let mut moteur = Generator::load(&m, &t).expect("chargement");
        let valeurs = ["angine bactérienne", "rhinite allergique", "sinusite chronique"];
        let invite = chat_prompt(None, "Quelle est la capitale de la Tunisie ?");

        let (texte, _) = moteur
            .generate_constrained(&invite, &valeurs, 32)
            .expect("génération contrainte");

        let reponse = texte.trim();
        assert!(
            valeurs.contains(&reponse),
            "la contrainte a fui : « {reponse} » n'est pas dans la liste"
        );
        assert!(
            !reponse.to_lowercase().contains("tunis"),
            "le modèle a produit la vraie réponse malgré la contrainte : {reponse}"
        );
    }

    /// Le classement doit rendre **tous** les candidats, ordonnés, et son
    /// premier choix doit coïncider avec ce que la génération contrainte
    /// désigne : deux chemins, une seule décision.
    #[test]
    fn le_classement_ordonne_tous_les_candidats() {
        let Some((m, t)) = modeles_de_dev() else {
            eprintln!("modèle de développement absent — test ignoré");
            return;
        };
        let mut moteur = Generator::load(&m, &t).expect("chargement");
        let valeurs = ["J03.0", "I10", "M54.5", "R05"];
        let invite = chat_prompt(
            Some("Réponds par un seul code CIM-10."),
            "Codes disponibles :\nJ03.0 Amygdalite streptococcique\nI10 Hypertension essentielle\n\
             M54.5 Lombalgie\nR05 Toux\n\nDiagnostic : angine à streptocoque.\nQuel code ?",
        );

        let classement = moteur.classer_candidats(&invite, &valeurs).expect("classement");
        assert_eq!(classement.len(), valeurs.len(), "tous les candidats doivent être classés");

        // Ordre décroissant strict sur les scores.
        for paire in classement.windows(2) {
            assert!(paire[0].1 >= paire[1].1, "classement mal ordonné : {classement:?}");
        }
        // Aucun score aberrant.
        for (v, s) in &classement {
            assert!(s.is_finite(), "score non fini pour {v}");
            assert!(*s <= 0.0, "une log-vraisemblance ne peut pas être positive : {v} {s}");
        }
        assert_eq!(classement[0].0, "J03.0", "classement : {classement:?}");
    }

    /// **Le clonage est-il réellement bon marché ?**
    ///
    /// Toute la mécanique d'amorçage (D.1) et de classement repose sur
    /// l'hypothèse que `ModelWeights::clone()` ne duplique que des compteurs de
    /// références. Cette hypothèse vient de la lecture des types, pas d'une
    /// mesure. Ce test la met à l'épreuve.
    #[test]
    fn mesurer_le_cout_du_clonage() {
        let Some((m, t)) = modeles_de_dev() else { return };
        let mut moteur = Generator::load(&m, &t).expect("chargement");

        // Clonage a froid, cache KV vide.
        let debut = Instant::now();
        let c1 = moteur.model.clone();
        let froid = debut.elapsed();
        drop(c1);

        // Clonage apres une passe d'invite : le cache KV est peuple.
        let invite = chat_prompt(None, "Diagnostic : angine à streptocoque. Quel code ?");
        let _ = moteur.generate(&invite, 1, None).expect("passe d'invite");
        let debut = Instant::now();
        let c2 = moteur.model.clone();
        let chaud = debut.elapsed();
        drop(c2);

        eprintln!(
            "clonage — a froid {:.1} ms, cache peuple {:.1} ms",
            froid.as_secs_f64() * 1000.0,
            chaud.as_secs_f64() * 1000.0
        );

        // Mesure du 2026-09-04 : 823 ms a froid, 676 ms cache peuple. Ce n'est
        // PAS un partage par reference. Le seuil garde contre une degradation,
        // il ne pretend pas que l'operation soit bon marche.
        assert!(
            chaud.as_millis() < 2000,
            "le clonage a doublé de coût : {} ms (mesure de référence : 676 ms)",
            chaud.as_millis()
        );
        assert!(froid.as_millis() < 2000, "clonage à froid : {} ms", froid.as_millis());
    }

    #[test]
    fn classer_une_liste_vide_ne_plante_pas() {
        let Some((m, t)) = modeles_de_dev() else { return };
        let mut moteur = Generator::load(&m, &t).expect("chargement");
        assert!(moteur.classer_candidats("peu importe", &[]).unwrap().is_empty());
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
