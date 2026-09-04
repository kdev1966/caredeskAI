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

mod bench;
mod protocol;
mod constrain;
mod eval;
mod generate;
mod model;

use std::io::{self, BufRead, Write};

fn main() {
    // Mode diagnostic : lit l'en-tête d'un GGUF et sort. Ne charge aucun poids.
    //   caredesk-infer --inspect models/Luth-1.7B-Instruct-Q8_0.gguf
    //
    // Le protocole complet arrive au jalon B.1 ; en attendant, cette entrée
    // permet de valider le chargement sans préjuger de la forme des requêtes.
    let args: Vec<String> = std::env::args().collect();
    if args.len() == 3 && args[1] == "--inspect" {
        std::process::exit(inspect_and_report(&args[2]));
    }
    // Mode chargement : engage réellement les poids et chronomètre l'opération.
    // Première brique du banc de mesure du jalon 0.6 — le temps de chargement à
    // froid décide la fenêtre d'inactivité du superviseur.
    //   caredesk-infer --load models/Luth-1.7B-Instruct-Q8_0.gguf
    if args.len() == 3 && args[1] == "--keys" {
        match model::metadata_keys(std::path::Path::new(&args[2])) {
            Ok(keys) => {
                for k in keys {
                    println!("{k}");
                }
                std::process::exit(0);
            }
            Err(e) => {
                eprintln!("échec : {e}");
                std::process::exit(1);
            }
        }
    }
    // Mode conversation : une invite, une reponse, et les chiffres qui comptent.
    //   caredesk-infer --chat <modele.gguf> <tokenizer.json> "<question>"
    if args.len() == 5 && args[1] == "--chat" {
        std::process::exit(chat_and_report(&args[2], &args[3], &args[4]));
    }
    // Mode selection contrainte : le modele ne peut repondre QUE par l'une des
    // valeurs fournies. C'est la forme du codage CIM-10.
    //   caredesk-infer --pick <modele> <tokenizer> "<question>" "val1|val2|val3"
    // Classement de tous les candidats par vraisemblance.
    //   caredesk-infer --rank <modele> <tokenizer> "<question>" "v1|v2|v3"
    if args.len() == 6 && args[1] == "--rank" {
        std::process::exit(rank_and_report(&args[2], &args[3], &args[4], &args[5]));
    }
    if args.len() == 6 && args[1] == "--pick" {
        std::process::exit(pick_and_report(&args[2], &args[3], &args[4], &args[5]));
    }
    // Banc de mesure du jalon 0.6. Lance de preference via scripts/bench-infer.sh,
    // qui l'enveloppe dans l'outil de mesure memoire du systeme.
    // Banc d'evaluation du codage — tache C.3.
    //   caredesk-infer --eval <cas.tsv> <modele.gguf> <tokenizer.json>
    if args.len() == 5 && args[1] == "--eval" {
        std::process::exit(eval::executer(
            std::path::Path::new(&args[2]),
            std::path::Path::new(&args[3]),
            std::path::Path::new(&args[4]),
        ));
    }
    if args.len() == 4 && args[1] == "--bench" {
        std::process::exit(bench::executer(
            std::path::Path::new(&args[2]),
            std::path::Path::new(&args[3]),
        ));
    }
    if args.len() == 3 && args[1] == "--template" {
        match model::inspect(std::path::Path::new(&args[2])) {
            Ok(info) => match info.chat_template {
                Some(t) => {
                    println!("{t}");
                    std::process::exit(0);
                }
                None => {
                    eprintln!("aucun gabarit de conversation dans ce GGUF");
                    std::process::exit(1);
                }
            },
            Err(e) => {
                eprintln!("échec : {e}");
                std::process::exit(1);
            }
        }
    }
    if args.len() == 3 && args[1] == "--load" {
        std::process::exit(load_and_report(&args[2]));
    }

    servir();
}

/// Boucle de service : une requête par ligne, un événement par ligne.
///
/// Sort sur EOF de stdin — si CareDesk meurt brutalement, le tube se ferme et le
/// moteur ne survit pas en orphelin sur le poste.
fn servir() {
    use protocol::{lire_requete, Choix, Evenement, Requete, PROTOCOL_VERSION};

    let stdin = io::stdin();
    let mut stdout = io::stdout();

    let emettre = |e: protocol::Evenement, out: &mut io::Stdout| {
        let _ = writeln!(out, "{}", e.ligne());
        let _ = out.flush();
    };

    emettre(
        Evenement::Hello {
            protocol: PROTOCOL_VERSION,
            engine: "caredesk-infer",
            version: env!("CARGO_PKG_VERSION"),
            avx: candle_core::utils::with_avx(),
            f16c: candle_core::utils::with_f16c(),
        },
        &mut stdout,
    );

    let mut moteur: Option<generate::Generator> = None;

    for ligne in stdin.lock().lines() {
        let ligne = match ligne {
            Ok(l) => l,
            Err(_) => break, // tube rompu
        };
        if ligne.trim().is_empty() {
            continue;
        }

        let requete = match lire_requete(&ligne) {
            Ok(r) => r,
            Err(detail) => {
                // Une requête illisible est refusée, jamais ignorée : sans
                // réponse, l'application attendrait indéfiniment.
                emettre(
                    Evenement::Error { id: String::new(), code: "requete_illisible", detail },
                    &mut stdout,
                );
                continue;
            }
        };
        let id = requete.id().to_string();

        let evenement = match requete {
            Requete::Ping { id } => Evenement::Pong { id },

            Requete::Load { id, model, tokenizer, mem_budget_mb } => {
                let chemin = std::path::PathBuf::from(&model);
                // Le budget est verifie AVANT le chargement : refuser proprement
                // vaut mieux que faire pagineer un poste de cabinet.
                match model::inspect(&chemin) {
                    Err(e) => Evenement::Error { id, code: "modele_illisible", detail: e.to_string() },
                    Ok(info) => {
                        let estime = info.estimated_rss_mb();
                        match mem_budget_mb {
                            Some(budget) if estime > budget => Evenement::Error {
                                id,
                                code: "budget_memoire_depasse",
                                detail: format!(
                                    "le modèle demande environ {estime} Mo, le budget est de {budget} Mo"
                                ),
                            },
                            _ => {
                                let debut = std::time::Instant::now();
                                match generate::Generator::load(
                                    &chemin,
                                    std::path::Path::new(&tokenizer),
                                ) {
                                    Ok(g) => {
                                        let architecture = g.info.architecture.clone();
                                        moteur = Some(g);
                                        Evenement::Ready {
                                            id,
                                            loaded_ms: debut.elapsed().as_millis() as u64,
                                            architecture,
                                            rss_estimate_mb: estime,
                                        }
                                    }
                                    Err(e) => Evenement::Error {
                                        id,
                                        code: "chargement_impossible",
                                        detail: e.to_string(),
                                    },
                                }
                            }
                        }
                    }
                }
            }

            Requete::Rank { id, prompt, allowed } => match moteur.as_mut() {
                None => Evenement::Error { id, code: "aucun_modele", detail: "charger un modèle d'abord".into() },
                Some(g) => {
                    let refs: Vec<&str> = allowed.iter().map(String::as_str).collect();
                    let debut = std::time::Instant::now();
                    match g.classer_candidats(&prompt, &refs) {
                        Ok(classement) => Evenement::Ranked {
                            id,
                            choices: classement
                                .into_iter()
                                .map(|(value, score)| Choix { value, score })
                                .collect(),
                            ms: debut.elapsed().as_millis() as u64,
                        },
                        Err(e) => Evenement::Error { id, code: "classement_impossible", detail: e.to_string() },
                    }
                }
            },

            Requete::Generate { id, prompt, allowed, max_tokens } => match moteur.as_mut() {
                None => Evenement::Error { id, code: "aucun_modele", detail: "charger un modèle d'abord".into() },
                Some(g) => {
                    let refs: Vec<&str> = allowed.iter().map(String::as_str).collect();
                    let debut = std::time::Instant::now();
                    match g.generate_constrained(&prompt, &refs, max_tokens.unwrap_or(24)) {
                        Ok((texte, stats)) => Evenement::Done {
                            id,
                            text: texte.trim().to_string(),
                            tokens: stats.generated_tokens,
                            ms: debut.elapsed().as_millis() as u64,
                        },
                        Err(e) => Evenement::Error { id, code: "generation_impossible", detail: e.to_string() },
                    }
                }
            },

            Requete::Unload { id } => {
                moteur = None;
                Evenement::Unloaded { id }
            }
        };

        let _ = id;
        emettre(evenement, &mut stdout);
    }
    // EOF : le parent a fermé le tube ou s'est arrêté. On sort proprement.
}

/// Lit l'en-tête d'un modèle et rend un compte rendu lisible.
/// Rend 0 en cas de succès, 1 sinon — pour être utilisable depuis un script.
fn inspect_and_report(path: &str) -> i32 {
    match model::inspect(std::path::Path::new(path)) {
        Ok(info) => {
            println!("architecture      {}", info.architecture);
            println!("tenseurs          {}", info.tensor_count);
            println!("taille fichier    {} Mo", info.file_size_mb);
            println!("couches           {}", info.block_count);
            println!("dim. embedding    {}", info.embedding_length);
            println!("vocabulaire       {} jetons", info.vocab_size);
            println!("jeton de fin      {}", info.eos_token_id.map(|i| i.to_string()).unwrap_or_else(|| "non declare".into()));
            println!("gabarit embarque  {}", if info.chat_template.is_some() { "oui" } else { "non" });
            println!("contexte natif    {} jetons", info.context_length);
            println!("mémoire estimée   {} Mo (garde-fou, pas une mesure)", info.estimated_rss_mb());
            0
        }
        Err(e) => {
            eprintln!("échec : {e}");
            1
        }
    }
}

/// Charge les poids en mémoire et rend compte du temps écoulé.
///
/// Pour la mémoire résidente, mesurer depuis l'extérieur — le moteur n'embarque
/// pas de dépendance pour s'ausculter lui-même :
///   /usr/bin/time -l caredesk-infer --load <modele>
fn load_and_report(path: &str) -> i32 {
    let path = std::path::Path::new(path);
    let device = candle_core::Device::Cpu;

    let debut = std::time::Instant::now();
    match model::load(path, &device) {
        Ok((_weights, info)) => {
            let ecoule = debut.elapsed();
            println!("architecture      {}", info.architecture);
            println!("tenseurs          {}", info.tensor_count);
            println!("taille fichier    {} Mo", info.file_size_mb);
            println!(
                "chargement froid  {:.2} s",
                ecoule.as_secs_f64()
            );
            println!(
                "debit lecture     {:.0} Mo/s",
                info.file_size_mb as f64 / ecoule.as_secs_f64()
            );
            0
        }
        Err(e) => {
            eprintln!("échec : {e}");
            1
        }
    }
}

/// Une invite, une réponse, et les mesures du jalon 0.6.
fn chat_and_report(modele: &str, tokenizer: &str, question: &str) -> i32 {
    let debut_chargement = std::time::Instant::now();
    let mut moteur = match generate::Generator::load(
        std::path::Path::new(modele),
        std::path::Path::new(tokenizer),
    ) {
        Ok(g) => g,
        Err(e) => {
            eprintln!("échec du chargement : {e}");
            return 1;
        }
    };
    let chargement = debut_chargement.elapsed();

    // Le formatage de l'invite doit correspondre au gabarit du modèle.
    if let Err(e) = generate::verifier_gabarit(&moteur.info) {
        eprintln!("avertissement — gabarit : {e}");
    }

    let invite = generate::chat_prompt(
        Some("Tu es l'assistant d'un cabinet médical en Tunisie. Réponds en français, brièvement."),
        question,
    );

    match moteur.generate(&invite, 128, None) {
        Ok((texte, stats)) => {
            println!("── réponse ──────────────────────────────");
            println!("{}", texte.trim());
                    println!("── mesures ──────────────────────────────");
            // Les noyaux quantifies de candle sont gates derriere target_feature.
            // Compile sans drapeau, le binaire retombe sur un chemin scalaire.
            println!(
                "noyaux            avx={} f16c={} neon={}",
                candle_core::utils::with_avx(),
                candle_core::utils::with_f16c(),
                candle_core::utils::with_neon()
            );
            println!("chargement        {:.2} s", chargement.as_secs_f64());
            println!("jetons d'invite   {}", stats.prompt_tokens);
            println!(
                "traitement invite {:.2} s  ({:.1} jetons/s)",
                stats.prefill.as_secs_f64(),
                stats.prompt_tokens as f64 / stats.prefill.as_secs_f64().max(1e-9)
            );
            println!("jetons produits   {}", stats.generated_tokens);
            println!("génération        {:.2} s", stats.decode.as_secs_f64());
            println!("DÉBIT             {:.2} jetons/s", stats.tokens_per_second());
            0
        }
        Err(e) => {
            eprintln!("échec de la génération : {e}");
            1
        }
    }
}

/// Selection contrainte a une enumeration fermee.
fn pick_and_report(modele: &str, tokenizer: &str, question: &str, valeurs: &str) -> i32 {
    let choix: Vec<&str> = valeurs.split('|').map(|s| s.trim()).collect();

    let mut moteur = match generate::Generator::load(
        std::path::Path::new(modele),
        std::path::Path::new(tokenizer),
    ) {
        Ok(g) => g,
        Err(e) => {
            eprintln!("échec du chargement : {e}");
            return 1;
        }
    };

    let invite = generate::chat_prompt(
        Some("Tu es l'assistant d'un cabinet médical. Réponds par une seule valeur, sans phrase."),
        question,
    );

    match moteur.generate_constrained(&invite, &choix, 32) {
        Ok((texte, stats)) => {
            let reponse = texte.trim();
            println!("── sélection ────────────────────────────");
            println!("valeurs autorisées {}", choix.join(", "));
            println!("réponse            {reponse}");
            // La garantie du décodage contraint : la sortie EST dans la liste.
            let dans_la_liste = choix.contains(&reponse);
            println!(
                "dans la liste      {}",
                if dans_la_liste { "oui" } else { "NON — anomalie" }
            );
            println!("── mesures ──────────────────────────────");
            println!("jetons produits   {}", stats.generated_tokens);
            println!("génération        {:.2} s", stats.decode.as_secs_f64());
            println!("DÉBIT             {:.2} jetons/s", stats.tokens_per_second());
            if dans_la_liste { 0 } else { 2 }
        }
        Err(e) => {
            eprintln!("échec : {e}");
            1
        }
    }
}

fn rank_and_report(modele: &str, tokenizer: &str, question: &str, valeurs: &str) -> i32 {
    let choix: Vec<&str> = valeurs.split('|').map(|s| s.trim()).collect();
    let mut moteur = match generate::Generator::load(
        std::path::Path::new(modele),
        std::path::Path::new(tokenizer),
    ) {
        Ok(g) => g,
        Err(e) => {
            eprintln!("échec du chargement : {e}");
            return 1;
        }
    };
    let invite = generate::chat_prompt(
        Some("Tu es l'assistant d'un cabinet médical. Réponds par une seule valeur."),
        question,
    );
    match moteur.classer_candidats(&invite, &choix) {
        Ok(classement) => {
            println!("── classement ───────────────────────────");
            for (i, (valeur, score)) in classement.iter().enumerate() {
                println!("  {}.  {:<10} {:>8.3}", i + 1, valeur, score);
            }
            0
        }
        Err(e) => {
            eprintln!("échec : {e}");
            1
        }
    }
}

