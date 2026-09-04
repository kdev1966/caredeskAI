//! Banc de mesure du jalon 0.6.
//!
//! Produit les chiffres du point de décision 0.7. Deux principes :
//!
//! - **Rien n'est estimé.** Chaque ligne du rapport vient d'une mesure.
//! - **La mémoire se mesure de l'extérieur.** Un processus ne peut pas observer
//!   sa propre empreinte après sa sortie, et c'est justement la promesse à
//!   vérifier. Le banc est donc lancé par `scripts/bench-infer.sh`, qui
//!   l'enveloppe dans l'outil de mesure du système.

use crate::generate::{chat_prompt, Generator, Stats};
use std::path::Path;
use std::time::Instant;

/// Codes CIM-10 servant d'énumération de test. Volontairement proches de ce
/// qu'un cabinet généraliste tunisien rencontre — pas d'un jeu académique.
const CODES: &[&str] = &[
    "J03.0", "J03.9", "J01.9", "J00", "J30.1", "J45.9", "R50.9", "A09",
    "K29.7", "I10", "E11.9", "M54.5", "N39.0", "L20.9", "H66.9", "B34.9",
    "R05", "R51", "K21.0", "T78.4",
];

/// Libellés des mêmes codes. Le banc mesure l'écart entre une invite qui donne
/// au modèle le **sens** des options et une invite qui ne lui donne que leurs
/// étiquettes — écart qui s'est révélé décisif.
const LIBELLES: &str = "\
J03.0 angine à streptocoque\n\
J03.9 angine aiguë sans précision\n\
J01.9 sinusite aiguë\n\
J00 rhinopharyngite aiguë\n\
J30.1 rhinite allergique pollinique\n\
J45.9 asthme\n\
R50.9 fièvre sans précision\n\
A09 gastro-entérite\n\
K29.7 gastrite\n\
I10 hypertension essentielle\n\
E11.9 diabète de type 2\n\
M54.5 lombalgie\n\
N39.0 infection urinaire\n\
L20.9 dermatite atopique\n\
H66.9 otite moyenne\n\
B34.9 infection virale\n\
R05 toux\n\
R51 céphalée\n\
K21.0 reflux avec œsophagite\n\
T78.4 allergie sans précision";

/// Invite d'évaluation : une formulation de médecin, abrégée, telle qu'on la
/// trouve dans un champ `diagnosis`.
const CAS: &str = "Diagnostic : angine à streptocoque, test rapide positif.";

/// Le code attendu pour [`CAS`]. Sert à qualifier la réponse, pas à la contraindre.
const ATTENDU: &str = "J03.0";

/// Nombre de passages amorcés. Réglable par la variable d'environnement
/// `BENCH_REPETITIONS` pour distinguer un coût mémoire fixe d'un coût qui croît.
fn repetitions() -> usize {
    std::env::var("BENCH_REPETITIONS").ok().and_then(|v| v.parse().ok()).unwrap_or(3)
}

pub fn executer(modele: &Path, tokenizer: &Path) -> i32 {
    println!("╭─ Banc de mesure — moteur d'inférence CareDesk");
    println!("│  modèle    {}", modele.display());
    println!(
        "│  noyaux    avx={} f16c={} neon={}",
        candle_core::utils::with_avx(),
        candle_core::utils::with_f16c(),
        candle_core::utils::with_neon()
    );
    if !candle_core::utils::with_avx() && !candle_core::utils::with_neon() {
        println!("│  ⚠ AUCUN NOYAU VECTORIEL — binaire compilé sans drapeau de");
        println!("│    jeu d'instructions. Les chiffres seront 4 à 8 fois trop bas.");
    }
    println!("╰─");

    // ── 1. Chargement à froid ────────────────────────────────────────────
    let debut = Instant::now();
    let mut moteur = match Generator::load(modele, tokenizer) {
        Ok(g) => g,
        Err(e) => {
            eprintln!("échec du chargement : {e}");
            return 1;
        }
    };
    let chargement = debut.elapsed();
    let info = moteur.info.clone();

    // ── 2. Mise en chauffe ───────────────────────────────────────────────
    // La toute première génération paie des coûts ponctuels — allocation des
    // tampons, premières pages touchées. La mesurer fausserait le débit.
    let _ = moteur.generate(&chat_prompt(None, "Bonjour."), 4, None);

    // ── 3. Génération libre ──────────────────────────────────────────────
    let invite = chat_prompt(
        Some("Tu es l'assistant d'un cabinet médical. Réponds brièvement, en français."),
        "Résume en trois phrases la conduite à tenir devant une angine à streptocoque.",
    );
    let libre: Option<Stats> = match moteur.generate(&invite, 64, None) {
        Ok((_, s)) => Some(s),
        Err(e) => {
            eprintln!("génération libre : {e}");
            None
        }
    };

    // ── 4. Sélection contrainte, répétée ─────────────────────────────────
    let invite_code = chat_prompt(
        Some("Tu es l'assistant d'un cabinet médical. Réponds par un seul code CIM-10."),
        CAS,
    );
    let mut latences = Vec::new();
    let mut jetons = Vec::new();
    let mut derniere = String::new();
    for _ in 0..3 {
        let t = Instant::now();
        match moteur.generate_constrained(&invite_code, CODES, 24) {
            Ok((texte, s)) => {
                latences.push(t.elapsed().as_secs_f64());
                jetons.push(s.generated_tokens);
                derniere = texte.trim().to_string();
            }
            Err(e) => {
                eprintln!("génération contrainte : {e}");
                return 1;
            }
        }
    }
    let latence_moyenne = latences.iter().sum::<f64>() / latences.len() as f64;
    let dans_la_liste = CODES.contains(&derniere.as_str());

    // ── 5. La même sélection, mais en donnant au modèle le sens des codes ──
    // La grammaire contraint la forme de la sortie ; elle ne dit pas au modèle
    // ce que « J03.0 » signifie. Sans les libellés, il choisit au hasard.
    let invite_libellee = chat_prompt(
        Some("Tu es l'assistant d'un cabinet médical. Réponds par un seul code CIM-10."),
        &format!("Codes disponibles :\n{LIBELLES}\n\n{CAS}\nQuel code ?"),
    );
    let t = Instant::now();
    let avec_libelles = match moteur.generate_constrained(&invite_libellee, CODES, 24) {
        Ok((texte, _)) => texte.trim().to_string(),
        Err(e) => {
            eprintln!("génération contrainte (libellés) : {e}");
            return 1;
        }
    };
    let latence_libellee = t.elapsed().as_secs_f64();

    // ── 6. La même chose, mais avec le catalogue amorcé ──────────────────
    // Le catalogue ne change pas d'un patient a l'autre : il est traite une
    // fois, puis chaque proposition ne paie que le texte du diagnostic.
    let prefixe = format!(
        "<|im_start|>system\nTu es l'assistant d'un cabinet médical. Réponds par un seul code CIM-10.<|im_end|>\n\
         <|im_start|>user\nCodes disponibles :\n{LIBELLES}\n\n"
    );
    let suffixe = format!(
        "{CAS}\nQuel code ?<|im_end|>\n<|im_start|>assistant\n<think>\n\n</think>\n\n"
    );

    let t = Instant::now();
    let jetons_prefixe = match moteur.amorcer(&prefixe) {
        Ok(n) => n,
        Err(e) => {
            eprintln!("amorçage : {e}");
            return 1;
        }
    };
    let cout_amorcage = t.elapsed().as_secs_f64();

    let mut latences_amorcees = Vec::new();
    let mut reponse_amorcee = String::new();
    let reps = repetitions();
    for _ in 0..reps {
        let t = Instant::now();
        match moteur.generate_constrained_amorce(&suffixe, CODES, 24) {
            Ok((texte, _)) => {
                latences_amorcees.push(t.elapsed().as_secs_f64());
                reponse_amorcee = texte.trim().to_string();
            }
            Err(e) => {
                eprintln!("génération amorcée : {e}");
                return 1;
            }
        }
    }
    let latence_amorcee =
        latences_amorcees.iter().sum::<f64>() / latences_amorcees.len() as f64;

    // ── Rapport ──────────────────────────────────────────────────────────
    println!();
    println!("MODÈLE");
    println!("  architecture        {}", info.architecture);
    println!("  taille fichier      {} Mo", info.file_size_mb);
    println!("  couches             {}", info.block_count);
    println!("  vocabulaire         {} jetons", info.vocab_size);
    println!();
    println!("CHARGEMENT");
    println!("  à froid             {:.2} s", chargement.as_secs_f64());
    println!(
        "  mémoire estimée     {} Mo  (garde-fou — la mesure réelle vient du script)",
        info.estimated_rss_mb()
    );
    println!();
    if let Some(s) = &libre {
        println!("GÉNÉRATION LIBRE");
        println!("  jetons d'invite     {}", s.prompt_tokens);
        println!(
            "  traitement invite   {:.2} s   ({:.1} jetons/s)",
            s.prefill.as_secs_f64(),
            s.prompt_tokens as f64 / s.prefill.as_secs_f64().max(1e-9)
        );
        println!("  jetons produits     {}", s.generated_tokens);
        println!("  DÉBIT               {:.2} jetons/s", s.tokens_per_second());
        println!();
    }
    println!("SÉLECTION CONTRAINTE  ({} valeurs autorisées)", CODES.len());
    println!("  réponse             {derniere}");
    println!(
        "  dans la liste       {}",
        if dans_la_liste { "oui" } else { "NON — ANOMALIE" }
    );
    println!("  jetons produits     {:?}", jetons);
    println!("  latence moyenne     {:.2} s  (sur {} passages)", latence_moyenne, latences.len());
    println!("  code attendu        {ATTENDU}");
    println!(
        "  JUSTE               {}",
        if derniere == ATTENDU { "oui" } else { "NON" }
    );
    println!();
    println!("SÉLECTION CONTRAINTE, LIBELLÉS FOURNIS DANS L'INVITE");
    println!("  réponse             {avec_libelles}");
    println!(
        "  JUSTE               {}",
        if avec_libelles == ATTENDU { "oui" } else { "NON" }
    );
    println!("  latence             {:.2} s", latence_libellee);
    println!(
        "  → l'écart entre ces deux blocs est la mesure la plus importante du"
    );
    println!(
        "    banc : la grammaire contraint la FORME, les libellés donnent le SENS."
    );
    println!();
    println!("SÉLECTION CONTRAINTE, LIBELLÉS + CATALOGUE AMORCÉ");
    println!("  jetons de préfixe   {jetons_prefixe}  (payés une seule fois)");
    println!("  coût d'amorçage     {cout_amorcage:.2} s");
    println!("  réponse             {reponse_amorcee}");
    println!(
        "  JUSTE               {}",
        if reponse_amorcee == ATTENDU { "oui" } else { "NON" }
    );
    println!(
        "  latence moyenne     {:.2} s  (sur {} passages)",
        latence_amorcee,
        latences_amorcees.len()
    );
    println!(
        "  → gain              ×{:.1} par rapport à l'invite complète",
        latence_libellee / latence_amorcee.max(1e-9)
    );
    println!();

    // Ligne exploitable par un script, en plus du rapport lisible.
    println!(
        r#"{{"charge_s":{:.3},"debit_libre":{:.3},"latence_contrainte_s":{:.3},"juste_sans_libelles":{},"juste_avec_libelles":{},"latence_amorcee_s":{:.3},"avx":{},"fichier_mo":{}}}"#,
        chargement.as_secs_f64(),
        libre.as_ref().map(|s| s.tokens_per_second()).unwrap_or(0.0),
        latence_moyenne,
        derniere == ATTENDU,
        avec_libelles == ATTENDU,
        latence_amorcee,
        candle_core::utils::with_avx(),
        info.file_size_mb
    );

    if dans_la_liste {
        0
    } else {
        2
    }
}
