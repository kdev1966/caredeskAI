//! Chargement d'un modèle GGUF quantifié.
//!
//! Le module distingue volontairement deux opérations :
//!
//! - [`inspect`] lit **seulement l'en-tête** du fichier. Aucun poids n'est chargé,
//!   la mémoire n'est pas engagée. C'est ce qui permet au superviseur de vérifier
//!   le budget disponible *avant* de décider d'un chargement — un poste de cabinet
//!   à 8 Go ne pardonne pas un dépassement découvert en cours de route.
//! - [`load`] engage réellement les poids en mémoire.

use candle_core::quantized::gguf_file;
use candle_core::Device;
use candle_transformers::models::quantized_qwen3::ModelWeights;
use std::fs::File;
use std::path::Path;

/// Architectures que ce moteur sait charger.
///
/// La liste est délibérément courte. `candle-transformers` en implémente
/// d'autres, mais chacune demande son propre chemin de chargement et son propre
/// gabarit de conversation : on n'en ouvre une que lorsqu'elle est testée.
const SUPPORTED_ARCHITECTURES: &[&str] = &["qwen3"];

#[derive(Debug)]
pub enum Error {
    Io(std::io::Error),
    Gguf(candle_core::Error),
    /// Le fichier est un GGUF valide, mais d'une architecture non prise en charge.
    UnsupportedArchitecture { found: String },
    /// Métadonnée absente de l'en-tête.
    MissingMetadata(&'static str),
}

impl std::fmt::Display for Error {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        match self {
            Error::Io(e) => write!(f, "lecture du fichier modèle : {e}"),
            Error::Gguf(e) => write!(f, "format GGUF : {e}"),
            Error::UnsupportedArchitecture { found } => write!(
                f,
                "architecture « {found} » non prise en charge (attendu : {})",
                SUPPORTED_ARCHITECTURES.join(", ")
            ),
            Error::MissingMetadata(k) => write!(f, "métadonnée « {k} » absente de l'en-tête GGUF"),
        }
    }
}

impl std::error::Error for Error {}

impl From<std::io::Error> for Error {
    fn from(e: std::io::Error) -> Self {
        Error::Io(e)
    }
}

impl From<candle_core::Error> for Error {
    fn from(e: candle_core::Error) -> Self {
        Error::Gguf(e)
    }
}

pub type Result<T> = std::result::Result<T, Error>;

/// Ce que l'en-tête GGUF dit du modèle, sans avoir chargé un seul poids.
#[derive(Debug, Clone, PartialEq)]
pub struct ModelInfo {
    pub architecture: String,
    /// Nombre de tenseurs annoncés dans l'en-tête.
    pub tensor_count: usize,
    /// Taille du fichier sur disque, en mébioctets.
    pub file_size_mb: u64,
    pub context_length: u32,
    pub block_count: u32,
    pub embedding_length: u32,
    /// Taille du vocabulaire, déduite de la liste de jetons de l'en-tête.
    /// Vaut 0 si l'en-tête ne la déclare pas.
    pub vocab_size: u64,
    /// Jeton de fin de séquence déclaré par le modèle. La boucle de génération
    /// s'arrête dessus ; sans lui elle irait jusqu'à la limite de jetons.
    pub eos_token_id: Option<u32>,
    /// Gabarit de conversation embarqué dans le GGUF. On ne l'interprète pas —
    /// cela demanderait un moteur de gabarits — mais on s'en sert pour vérifier
    /// que le formatage écrit à la main correspond à ce que le modèle attend.
    pub chat_template: Option<String>,
}

impl ModelInfo {
    /// Majorant de la mémoire résidente une fois le modèle chargé.
    ///
    /// Ce garde-fou doit **toujours majorer**. Une première version majorait la
    /// taille du fichier d'un quart ; confrontée au modèle réel, elle minorait de
    /// 25 % — 2 186 Mo annoncés contre 2 724 Mo mesurés. La cause est précise et
    /// mérite d'être écrite ici : `ModelWeights::from_gguf` **déquantifie la table
    /// d'embeddings en flottant simple**. Pour Qwen3, 151 936 jetons × 2 048
    /// dimensions × 4 octets font environ 1,2 Go qui n'existent pas dans le
    /// fichier et apparaissent en mémoire.
    ///
    /// **Deuxième correction, et la leçon est plus importante que la formule.**
    /// Calibrer sur un profil debug était un piège : en release le chargement est
    /// trois fois plus rapide (4,3 s contre 13,7 s) mais la mémoire résidente
    /// *monte*, à 3 638 Mo contre 2 724 Mo. Le binaire livré est un release —
    /// c'est donc lui, et lui seul, qui doit calibrer le garde-fou.
    ///
    /// La formule additionne trois termes :
    ///   - la taille du fichier, plancher incompressible ;
    ///   - la table d'embeddings déquantifiée en f32 ;
    ///   - une moitié de la taille du fichier pour les tampons transitoires du
    ///     chargement, que la mesure release fait apparaître.
    ///
    /// Sur le modèle de développement : 1 749 + 1 187 + 874 = 3 810 Mo annoncés
    /// pour 3 638 Mo mesurés. Majoration de 5 %, du bon côté.
    ///
    /// Reste une estimation calibrée sur **un** modèle et **une** machine. Le
    /// banc du jalon 0.6 doit la confronter aux autres candidats.
    pub fn estimated_rss_mb(&self) -> u64 {
        let embeddings_f32_mb = self.vocab_size * self.embedding_length as u64 * 4 / (1024 * 1024);
        // Vocabulaire inconnu : marge forfaitaire à la place du terme d'embeddings.
        let embeddings = embeddings_f32_mb.max(256);
        let transitoires = self.file_size_mb / 2;
        self.file_size_mb + embeddings + transitoires
    }
}

fn read_metadata(content: &gguf_file::Content, path: &Path) -> Result<ModelInfo> {
    let get = |key: &'static str| -> Result<&gguf_file::Value> {
        content
            .metadata
            .get(key)
            .ok_or(Error::MissingMetadata(key))
    };

    let architecture = get("general.architecture")?
        .to_string()
        .map_err(Error::Gguf)?
        .to_owned();

    if !SUPPORTED_ARCHITECTURES.contains(&architecture.as_str()) {
        return Err(Error::UnsupportedArchitecture { found: architecture });
    }

    // Les clés de métadonnées sont préfixées par le nom de l'architecture.
    let context_length = get("qwen3.context_length")?.to_u32().map_err(Error::Gguf)?;
    let block_count = get("qwen3.block_count")?.to_u32().map_err(Error::Gguf)?;
    let embedding_length = get("qwen3.embedding_length")?
        .to_u32()
        .map_err(Error::Gguf)?;

    // Pas de clé `vocab_size` dans un GGUF Qwen3 : la taille du vocabulaire se
    // déduit de la longueur de la liste de jetons. Absente, on rend 0 et
    // l'estimation mémoire retombe sur sa marge forfaitaire.
    let vocab_size = content
        .metadata
        .get("tokenizer.ggml.tokens")
        .and_then(|v| v.to_vec().ok())
        .map(|v| v.len() as u64)
        .unwrap_or(0);

    let eos_token_id = content
        .metadata
        .get("tokenizer.ggml.eos_token_id")
        .and_then(|v| v.to_u32().ok());

    let chat_template = content
        .metadata
        .get("tokenizer.chat_template")
        .and_then(|v| v.to_string().ok())
        .map(|s| s.to_owned());

    let file_size_mb = std::fs::metadata(path)?.len() / (1024 * 1024);

    Ok(ModelInfo {
        architecture,
        tensor_count: content.tensor_infos.len(),
        file_size_mb,
        context_length,
        block_count,
        embedding_length,
        vocab_size,
        eos_token_id,
        chat_template,
    })
}

/// Liste toutes les clés de métadonnées de l'en-tête, pour diagnostic.
/// Utile face à un GGUF inconnu : on voit ce qu'il déclare avant d'écrire du code.
pub fn metadata_keys(path: &Path) -> Result<Vec<String>> {
    let mut file = File::open(path)?;
    let content = gguf_file::Content::read(&mut file)?;
    let mut keys: Vec<String> = content.metadata.keys().cloned().collect();
    keys.sort();
    Ok(keys)
}

/// Lit l'en-tête du fichier sans charger les poids.
///
/// Opération peu coûteuse : seul l'en-tête est parcouru, pas les gigaoctets qui
/// suivent. Le superviseur s'en sert pour refuser proprement un modèle trop gros
/// pour le poste, plutôt que de le découvrir en épuisant la mémoire.
pub fn inspect(path: &Path) -> Result<ModelInfo> {
    let mut file = File::open(path)?;
    let content = gguf_file::Content::read(&mut file)?;
    read_metadata(&content, path)
}

/// Charge le modèle en mémoire.
///
/// L'architecture est vérifiée avant toute allocation : un GGUF d'une famille
/// non prise en charge est refusé, il ne plante pas en cours de chargement.
pub fn load(path: &Path, device: &Device) -> Result<(ModelWeights, ModelInfo)> {
    let mut file = File::open(path)?;
    let content = gguf_file::Content::read(&mut file)?;
    let info = read_metadata(&content, path)?;
    let weights = ModelWeights::from_gguf(content, &mut file, device)?;
    Ok((weights, info))
}

#[cfg(test)]
mod tests {
    use super::*;

    /// Chemin du modèle de développement, s'il est présent sur la machine.
    /// Les tests qui en dépendent sont ignorés en son absence : la suite doit
    /// rester exécutable en intégration continue, sans 1,8 Go de poids.
    fn dev_model() -> Option<std::path::PathBuf> {
        let p = std::path::Path::new(env!("CARGO_MANIFEST_DIR"))
            .parent()?
            .join("models")
            .join("Luth-1.7B-Instruct-Q8_0.gguf");
        p.exists().then_some(p)
    }

    #[test]
    fn architecture_inconnue_refusee_proprement() {
        // Un message lisible plutôt qu'une panique : c'est ce que le superviseur
        // remontera à l'utilisateur dans les paramètres.
        let e = Error::UnsupportedArchitecture {
            found: "llama".to_string(),
        };
        let msg = e.to_string();
        assert!(msg.contains("llama"), "{msg}");
        assert!(msg.contains("qwen3"), "{msg}");
    }

    #[test]
    fn estimation_memoire_majore_la_taille_fichier() {
        let info = ModelInfo {
            architecture: "qwen3".into(),
            tensor_count: 300,
            file_size_mb: 1800,
            context_length: 32768,
            block_count: 28,
            embedding_length: 2048,
            vocab_size: 151_936,
            eos_token_id: Some(151_645),
            chat_template: None,
        };
        // Le garde-fou doit toujours majorer, jamais minorer.
        assert!(info.estimated_rss_mb() > info.file_size_mb);
    }

    #[test]
    fn petit_modele_majore_d_au_moins_256_mo() {
        let info = ModelInfo {
            architecture: "qwen3".into(),
            tensor_count: 10,
            file_size_mb: 100,
            context_length: 4096,
            block_count: 4,
            embedding_length: 512,
            vocab_size: 0, // en-tête muet sur le vocabulaire
            eos_token_id: None,
            chat_template: None,
        };
        // 100 (fichier) + 256 (forfait, vocabulaire inconnu) + 50 (transitoires)
        assert_eq!(info.estimated_rss_mb(), 406);
    }

    /// Charge réellement les poids. Coûteux — c'est le seul test qui engage
    /// les 1,8 Go — et c'est précisément le critère de fin du jalon 0.3.
    #[test]
    fn chargement_reel_du_modele_de_developpement() {
        let Some(path) = dev_model() else {
            eprintln!("modèle de développement absent — test ignoré");
            return;
        };
        let device = Device::Cpu;

        // L'inspection doit précéder le chargement et annoncer la même chose.
        let vu = inspect(&path).expect("inspection");
        let (_weights, charge) = load(&path, &device).expect("chargement des poids");
        assert_eq!(vu, charge, "l'en-tête et le chargement doivent concorder");

        // Un modèle 1,7 Md quantifié en Q8_0 : l'ordre de grandeur doit tenir.
        assert!(
            charge.file_size_mb > 1000 && charge.file_size_mb < 3000,
            "taille inattendue : {} Mo",
            charge.file_size_mb
        );
        assert!(charge.context_length >= 4096, "contexte trop court");
    }

    /// Mémoire résidente réellement observée au chargement du modèle de
    /// développement, sur Intel i7-4870HQ, le 2026-09-04 :
    ///
    /// | profil  | chargement à froid | RSS maximale |
    /// |---------|--------------------|--------------|
    /// | debug   | 13,73 s            | 2 724 Mo     |
    /// | release |  4,26 s            | 3 638 Mo     |
    ///
    /// C'est la valeur **release** qui fait foi : c'est le binaire livré. Deux
    /// versions successives du garde-fou ont minoré la réalité — 2 186 puis
    /// 2 936 Mo — avant que la mesure ne les corrige. Sur un poste à 8 Go,
    /// ce genre d'erreur se paie en pagination, pas en avertissement.
    const RSS_MESURE_MO: u64 = 3_638;

    #[test]
    fn le_garde_fou_majore_la_mesure_reelle() {
        let Some(path) = dev_model() else {
            eprintln!("modèle de développement absent — test ignoré");
            return;
        };
        let info = inspect(&path).expect("inspection");
        let estime = info.estimated_rss_mb();
        assert!(
            estime >= RSS_MESURE_MO,
            "le garde-fou minore : {estime} Mo estimés pour {RSS_MESURE_MO} Mo mesurés"
        );
        // Majorer, oui — mais pas au point de refuser un modèle qui tiendrait.
        assert!(
            estime < RSS_MESURE_MO * 2,
            "garde-fou trop pessimiste : {estime} Mo"
        );
    }

    #[test]
    fn inspection_du_modele_de_developpement() {
        let Some(path) = dev_model() else {
            eprintln!("modèle de développement absent — test ignoré");
            return;
        };
        let info = inspect(&path).expect("inspection du GGUF");
        assert_eq!(info.architecture, "qwen3");
        assert!(info.block_count > 0);
        assert!(info.tensor_count > 0);
        eprintln!("{info:?}");
    }
}
