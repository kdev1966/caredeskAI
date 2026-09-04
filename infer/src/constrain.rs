//! Décodage contraint : le modèle ne peut produire que ce que la grammaire autorise.
//!
//! C'est la pièce qui rend l'IA acceptable dans un logiciel de santé. Un
//! médicament absent de la base n'est pas rejeté *après* génération — il n'est
//! jamais générable, parce qu'aucun jeton menant à lui n'est autorisé au tirage.
//! La garantie est structurelle, pas probabiliste.
//!
//! ## Pourquoi `LogitsProcessor::sample_f` n'est pas utilisé
//!
//! La documentation de candle présente `sample_f` comme le point d'accroche pour
//! modifier les probabilités avant tirage, et c'est ce que la revue d'architecture
//! avait retenu. En lisant le code, la réalité est plus étroite : la fermeture
//! n'est appelée que sur les chemins qui calculent effectivement les
//! probabilités. **`Sampling::ArgMax` — le mode déterministe — la contourne
//! entièrement.** Un masque passé par ce biais serait silencieusement ignoré.
//!
//! Le moteur applique donc le masque **directement sur les logits**, en mettant à
//! moins l'infini tout ce que la grammaire interdit. Cela fonctionne quel que
//! soit le mode de tirage, y compris déterministe — qui est celui que nous
//! voulons dans un cabinet.

use candle_core::{Device, Tensor};
use llguidance::api::TopLevelGrammar;
use llguidance::{Matcher, ParserFactory};
use toktrie_hf_tokenizers::ByteTokenizer;

#[derive(Debug)]
pub enum Error {
    Grammaire(String),
    Tokenizer(String),
}

impl std::fmt::Display for Error {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        match self {
            Error::Grammaire(e) => write!(f, "grammaire : {e}"),
            Error::Tokenizer(e) => write!(f, "environnement de jetons : {e}"),
        }
    }
}
impl std::error::Error for Error {}

pub type Result<T> = std::result::Result<T, Error>;

/// Fabrique de parseurs, construite une seule fois par modèle.
///
/// Elle porte l'arbre de jetons, dont la construction est coûteuse. Compiler une
/// grammaire à chaque requête serait acceptable ; reconstruire cet arbre ne le
/// serait pas.
pub struct Contraintes {
    factory: ParserFactory,
}

impl Contraintes {
    /// Construit l'environnement à partir du `tokenizer.json` du modèle.
    ///
    /// `vocab_size` doit être **celui du modèle**, pas celui du tokenizer : les
    /// deux diffèrent souvent — le modèle réserve des jetons que le tokenizer ne
    /// déclare pas. Le masque doit avoir exactement la longueur du vecteur de
    /// logits, sinon les indices se décalent et la contrainte porte à côté.
    pub fn new(tokenizer_path: &std::path::Path, vocab_size: usize, eos: Option<u32>) -> Result<Self> {
        let mut bt = ByteTokenizer::from_file(tokenizer_path)
            .map_err(|e| Error::Tokenizer(e.to_string()))?;
        if let Some(eos) = eos {
            bt.set_eos_token(eos);
        }
        let tok_env = bt
            .into_tok_env(Some(vocab_size))
            .map_err(|e| Error::Tokenizer(e.to_string()))?;
        let factory =
            ParserFactory::new_simple(&tok_env).map_err(|e| Error::Grammaire(e.to_string()))?;
        Ok(Self { factory })
    }

    /// Ouvre une session contrainte par une **énumération fermée**.
    ///
    /// C'est la forme dont CareDesk a besoin : un code CIM-10, un nom de
    /// médicament de la base curée, une valeur d'un champ à contrainte `CHECK`.
    /// Les alternatives sont échappées : un nom de médicament peut contenir des
    /// caractères qui auraient un sens en expression régulière.
    pub fn enumeration(&self, valeurs: &[&str]) -> Result<Session> {
        if valeurs.is_empty() {
            return Err(Error::Grammaire(
                "une énumération vide n'autoriserait aucune sortie".into(),
            ));
        }
        let alternatives: Vec<String> = valeurs.iter().map(|v| regex_echappe(v)).collect();
        self.regex(&alternatives.join("|"))
    }

    /// Ouvre une session contrainte par une expression régulière.
    pub fn regex(&self, motif: &str) -> Result<Session> {
        let grammaire = TopLevelGrammar::from_regex(motif);
        let parseur = self.factory.create_parser(grammaire);
        Ok(Session {
            matcher: Matcher::new(parseur),
        })
    }
}

/// Une génération contrainte en cours.
pub struct Session {
    matcher: Matcher,
}

impl Session {
    /// Applique la contrainte aux logits : tout ce que la grammaire interdit
    /// passe à moins l'infini, donc ne peut plus être tiré, quel que soit le
    /// mode d'échantillonnage.
    pub fn masquer(&mut self, logits: &Tensor, device: &Device) -> Result<Tensor> {
        let masque = self
            .matcher
            .compute_mask()
            .map_err(|e| Error::Grammaire(e.to_string()))?;

        let mut valeurs: Vec<f32> = logits
            .to_vec1()
            .map_err(|e| Error::Grammaire(format!("lecture des logits : {e}")))?;

        for (id, v) in valeurs.iter_mut().enumerate() {
            if !masque.is_allowed(id as u32) {
                *v = f32::NEG_INFINITY;
            }
        }

        let n = valeurs.len();
        Tensor::from_vec(valeurs, n, device)
            .map_err(|e| Error::Grammaire(format!("reconstruction des logits : {e}")))
    }

    /// Enregistre le jeton retenu. La grammaire avance d'un cran.
    pub fn consommer(&mut self, jeton: u32) -> Result<()> {
        self.matcher
            .consume_token(jeton)
            .map_err(|e| Error::Grammaire(e.to_string()))
    }

    /// Vrai quand la grammaire est satisfaite : il n'y a plus rien à produire.
    pub fn termine(&self) -> bool {
        self.matcher.is_stopped()
    }
}

/// Échappe les caractères qui auraient un sens en expression régulière.
///
/// Indispensable : les noms de médicaments de la base contiennent des points,
/// des parenthèses et des signes plus. « Augmentin (1g) » sans échappement
/// deviendrait une expression régulière au comportement imprévisible.
fn regex_echappe(s: &str) -> String {
    let mut out = String::with_capacity(s.len() + 8);
    for c in s.chars() {
        if "\\^$.|?*+()[]{}".contains(c) {
            out.push('\\');
        }
        out.push(c);
    }
    out
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn echappement_des_caracteres_speciaux() {
        assert_eq!(regex_echappe("Augmentin (1g)"), r"Augmentin \(1g\)");
        assert_eq!(regex_echappe("J03.0"), r"J03\.0");
        assert_eq!(regex_echappe("B+"), r"B\+");
        assert_eq!(regex_echappe("angine"), "angine");
    }

    #[test]
    fn une_enumeration_vide_est_refusee() {
        // Sans ce garde-fou, une table vide produirait une grammaire
        // n'autorisant rien, et la génération partirait en erreur obscure.
        let path = std::path::Path::new(env!("CARGO_MANIFEST_DIR"))
            .parent()
            .unwrap()
            .join("models")
            .join("Luth-1.7B-Instruct-tokenizer.json");
        if !path.exists() {
            eprintln!("tokenizer de développement absent — test ignoré");
            return;
        }
        let c = Contraintes::new(&path, 151_936, Some(151_645)).expect("environnement");
        assert!(c.enumeration(&[]).is_err());
    }
}
