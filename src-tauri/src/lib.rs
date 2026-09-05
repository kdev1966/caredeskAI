mod commands;
#[cfg(feature = "pro")]
mod infer_client;
mod db;
mod models;
#[cfg(feature = "pro")]
mod server;

use db::{DbState, init_db};
use models::auth::SessionStore;
use std::sync::Mutex;
use tauri::Manager;

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .setup(|app| {
            let app_dir = app
                .path()
                .app_data_dir()
                .expect("Failed to get app data dir");
            std::fs::create_dir_all(&app_dir).expect("Failed to create app data dir");
            let db_path = app_dir.join("caredesk.db");
            let conn = init_db(&db_path);
            app.manage(DbState {
                db: Mutex::new(conn),
            });

            // Copier medications.db depuis les ressources bundlées (Pro only)
            // Remplace aussi si le schéma est obsolète (colonne 'presentation' absente = ancienne version)
            #[cfg(feature = "pro")]
            {
                let med_dest = app_dir.join("medications.db");
                let schema_ok = med_dest.exists() && {
                    rusqlite::Connection::open(&med_dest)
                        .ok()
                        .map(|c| c.prepare("SELECT presentation FROM medication LIMIT 1").is_ok())
                        .unwrap_or(false)
                };
                if !schema_ok {
                    if let Ok(res_dir) = app.path().resource_dir() {
                        let med_src = res_dir.join("medications.db");
                        if med_src.exists() {
                            let _ = std::fs::copy(&med_src, &med_dest);
                        }
                    }
                }
            }
            // Nomenclature de diagnostic : chargee au premier demarrage depuis la
            // ressource livree avec l'application.
            //
            // La CISP-2 est sous Licence Ouverte v2, qui autorise la
            // redistribution avec attribution — c'est ce qui permet de la livrer
            // deja prete. La CIM-10 FR (CC BY-NC-ND) et la CIM-11 (CC BY-ND) ne
            // l'auraient pas permis, et le cabinet aurait du la telecharger
            // lui-meme.
            #[cfg(feature = "pro")]
            {
                let etat = app.state::<DbState>();
                let vide = etat
                    .db
                    .lock()
                    .ok()
                    .and_then(|db| {
                        db.query_row("SELECT COUNT(*) FROM diagnostic_code", [], |r| {
                            r.get::<_, i64>(0)
                        })
                        .ok()
                    })
                    .map(|n| n == 0)
                    .unwrap_or(false);

                // Uniquement si la table est vide : un cabinet qui a charge sa
                // propre nomenclature ne doit pas la voir remplacee a chaque
                // demarrage.
                if vide {
                    if let Ok(res_dir) = app.path().resource_dir() {
                        let source = res_dir.join("cisp2-2019-05.csv");
                        if source.exists() {
                            if let Ok(mut db) = etat.db.lock() {
                                match commands::nomenclature::charger_fichier(
                                    &mut db,
                                    &source,
                                    "ANS — Serveur Multi-Terminologies, Licence Ouverte v2",
                                    "CISP-2",
                                ) {
                                    Ok(n) => log::info!("nomenclature CISP-2 chargée : {n} rubriques"),
                                    Err(e) => log::warn!("chargement de la nomenclature : {e}"),
                                }
                            }
                        }
                    }
                }
            }

            // Le superviseur du moteur d'inference. Il n'engendre rien au
            // demarrage : le processus n'existe qu'a la premiere demande, et
            // s'eteint apres inactivite. Au repos, le cout est nul.
            #[cfg(feature = "pro")]
            {
                let binaire = app
                    .path()
                    .resource_dir()
                    .map(|d| d.join("caredesk-infer"))
                    .unwrap_or_else(|_| std::path::PathBuf::from("caredesk-infer"));
                app.manage(infer_client::Superviseur::new(binaire));

                // Faucheur d'inactivite. Sans lui, un moteur charge pour une
                // seule proposition resterait resident toute la journee — et
                // c'est precisement ce que l'architecture en sidecar promet
                // d'eviter : au repos, le cout memoire doit etre nul.
                let veilleur = app.handle().clone();
                std::thread::spawn(move || loop {
                    std::thread::sleep(std::time::Duration::from_secs(60));
                    let s = veilleur.state::<infer_client::Superviseur>();
                    if s.eteindre_si_inactif() {
                        log::info!("moteur d'inférence éteint pour inactivité");
                    }
                });
            }

            app.manage(SessionStore::new());

            #[cfg(feature = "pro")]
            app.manage(server::LanServerState::new());

            if cfg!(debug_assertions) {
                app.handle().plugin(
                    tauri_plugin_log::Builder::default()
                        .level(log::LevelFilter::Info)
                        .build(),
                )?;
            }

            // Auto-backup in background thread (runs if last backup > 24h)
            let bg_handle = app.handle().clone();
            std::thread::spawn(move || {
                std::thread::sleep(std::time::Duration::from_secs(3));
                commands::backup::run_auto_backup(bg_handle);
            });

            // Auto-start LAN server if mode = "server" (Pro only)
            #[cfg(feature = "pro")]
            {
                let net_config_path = app_dir.join("network_config.json");
                let db_for_server = app_dir.join("caredesk.db");
                let auto_handle = app.handle().clone();
                tauri::async_runtime::spawn(async move {
                    let content = match std::fs::read_to_string(&net_config_path) {
                        Ok(c) => c,
                        Err(_) => return, // No config file → standalone mode, skip
                    };
                    let config: commands::network::NetworkConfig =
                        match serde_json::from_str(&content) {
                            Ok(c) => c,
                            Err(_) => return,
                        };
                    if config.mode != "server" {
                        return;
                    }
                    let sessions = auto_handle.state::<SessionStore>().sessions.clone();
                    let app_data = server::LanAppData {
                        db_path: db_for_server,
                        sessions,
                    };
                    let addr = format!("0.0.0.0:{}", config.server_port);
                    match server::start_server(&addr, app_data).await {
                        Ok(srv_handle) => {
                            let lan_state = auto_handle.state::<server::LanServerState>();
                            { lan_state.handle.lock().unwrap().replace(srv_handle); }
                            {
                                let ip = local_ip_address::local_ip()
                                    .map(|ip| ip.to_string())
                                    .unwrap_or_else(|_| "127.0.0.1".to_string());
                                lan_state.address.lock().unwrap()
                                    .replace(format!("{}:{}", ip, config.server_port));
                            }
                        }
                        Err(e) => {
                            eprintln!("Auto-start LAN server failed: {}", e);
                        }
                    }
                });
            }

            Ok(())
        })
        .invoke_handler({
            #[cfg(feature = "pro")]
            {
                tauri::generate_handler![
                    // Auth
                    commands::auth::login,
                    commands::auth::logout,
                    commands::auth::verify_session,
                    commands::auth::change_password,
                    // User
                    commands::user::create_user,
                    commands::user::get_user,
                    commands::user::list_users,
                    commands::user::update_user,
                    // Patient
                    commands::patient::create_patient,
                    commands::patient::get_patient,
                    commands::patient::update_patient,
                    commands::patient::delete_patient,
                    commands::patient::restore_patient,
                    commands::patient::list_patients,
                    commands::patient::search_patients,
                    commands::patient::check_duplicate,
                    commands::patient::add_allergy,
                    commands::patient::update_allergy,
                    commands::patient::remove_allergy,
                    commands::patient::add_history,
                    commands::patient::update_history,
                    commands::patient::remove_history,
                    // Appointment
                    commands::appointment::create_appointment,
                    commands::appointment::update_appointment,
                    commands::appointment::cancel_appointment,
                    commands::appointment::update_appointment_status,
                    commands::appointment::get_appointment,
                    commands::appointment::list_appointments,
                    commands::appointment::get_daily_appointments,
                    commands::appointment::get_weekly_appointments,
                    commands::appointment::check_availability,
                    commands::appointment::list_appointment_reasons,
                    commands::appointment::save_appointment_reasons,
                    commands::appointment::get_doctor_schedule,
                    commands::appointment::save_doctor_schedule,
                    commands::appointment::list_doctor_absences,
                    commands::appointment::create_doctor_absence,
                    commands::appointment::delete_doctor_absence,
                    commands::appointment::create_recurring_appointments,
                    // Consultation (Pro)
                    commands::consultation::create_consultation,
                    commands::consultation::get_patient_consultations,
                    commands::consultation::list_doctor_consultations,
                    commands::consultation::search_consultations,
                    // IA (Pro)
                    commands::ai::get_ai_status,
                    commands::ai::rearm_ai,
                    commands::ai::stop_ai,
                    commands::ai::suggest_diagnostic_codes,
                    // Nomenclature de diagnostic (Pro)
                    commands::nomenclature::search_diagnostic_codes,
                    commands::nomenclature::get_nomenclature_status,
                    commands::nomenclature::import_nomenclature,
                    commands::nomenclature::build_coding_request,
                    // Document (Pro)
                    commands::document::create_document,
                    commands::document::list_patient_documents,
                    commands::document::list_doctor_documents,
                    commands::document::open_file,
                    // Payment
                    commands::payment::create_payment,
                    commands::payment::update_payment,
                    commands::payment::mark_cnam_paid,
                    commands::payment::refund_payment,
                    commands::payment::list_payments,
                    commands::payment::list_doctor_payments,
                    commands::payment::get_secretary_stats,
                    commands::payment::get_cnam_report,
                    commands::payment::get_monthly_report,
                    // Cabinet
                    commands::cabinet::get_cabinet_settings,
                    commands::cabinet::update_cabinet_settings,
                    commands::cabinet::get_db_size,
                    // Prescription (Pro)
                    commands::prescription::list_prescription_templates,
                    commands::prescription::save_prescription_template,
                    commands::prescription::delete_prescription_template,
                    commands::prescription::generate_prescription_pdf,
                    // Backup
                    commands::backup::create_backup,
                    commands::backup::list_backups,
                    commands::backup::restore_backup,
                    commands::backup::export_database,
                    commands::backup::import_database,
                    // Audit
                    commands::audit::get_audit_logs,
                    // Network (Pro)
                    commands::network::get_local_ip,
                    commands::network::get_network_config,
                    commands::network::save_network_config,
                    commands::network::get_lan_server_status,
                    commands::network::get_active_sessions_count,
                    commands::network::start_lan_server,
                    commands::network::stop_lan_server,
                    commands::network::test_server_connection,
                    commands::network::proxy_request,
                    // Medications (Pro)
                    commands::medication::search_medications,
                    commands::medication::get_medications_info,
                    commands::medication::get_medication_detail,
                    commands::medication::import_medications,
                ]
            }
            #[cfg(not(feature = "pro"))]
            {
                tauri::generate_handler![
                    // Auth
                    commands::auth::login,
                    commands::auth::logout,
                    commands::auth::verify_session,
                    commands::auth::change_password,
                    // User
                    commands::user::create_user,
                    commands::user::get_user,
                    commands::user::list_users,
                    commands::user::update_user,
                    // Patient
                    commands::patient::create_patient,
                    commands::patient::get_patient,
                    commands::patient::update_patient,
                    commands::patient::delete_patient,
                    commands::patient::restore_patient,
                    commands::patient::list_patients,
                    commands::patient::search_patients,
                    commands::patient::check_duplicate,
                    commands::patient::add_allergy,
                    commands::patient::update_allergy,
                    commands::patient::remove_allergy,
                    commands::patient::add_history,
                    commands::patient::update_history,
                    commands::patient::remove_history,
                    // Appointment
                    commands::appointment::create_appointment,
                    commands::appointment::update_appointment,
                    commands::appointment::cancel_appointment,
                    commands::appointment::update_appointment_status,
                    commands::appointment::get_appointment,
                    commands::appointment::list_appointments,
                    commands::appointment::get_daily_appointments,
                    commands::appointment::get_weekly_appointments,
                    commands::appointment::check_availability,
                    commands::appointment::list_appointment_reasons,
                    commands::appointment::save_appointment_reasons,
                    commands::appointment::get_doctor_schedule,
                    commands::appointment::save_doctor_schedule,
                    commands::appointment::list_doctor_absences,
                    commands::appointment::create_doctor_absence,
                    commands::appointment::delete_doctor_absence,
                    commands::appointment::create_recurring_appointments,
                    // Payment (shared only)
                    commands::payment::create_payment,
                    commands::payment::update_payment,
                    commands::payment::mark_cnam_paid,
                    commands::payment::refund_payment,
                    commands::payment::list_payments,
                    commands::payment::get_secretary_stats,
                    commands::payment::get_cnam_report,
                    commands::payment::get_monthly_report,
                    // Cabinet
                    commands::cabinet::get_cabinet_settings,
                    commands::cabinet::update_cabinet_settings,
                    commands::cabinet::get_db_size,
                    // Backup
                    commands::backup::create_backup,
                    commands::backup::list_backups,
                    commands::backup::restore_backup,
                    commands::backup::export_database,
                    commands::backup::import_database,
                    // Audit
                    commands::audit::get_audit_logs,
                    // Medications (info + search, Lite has no meds DB but commands compile)
                    commands::medication::search_medications,
                    commands::medication::get_medications_info,
                    commands::medication::get_medication_detail,
                ]
            }
        })
        .run(tauri::generate_context!())
        .expect("error while running tauri application");
}
