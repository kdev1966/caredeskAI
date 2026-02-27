mod commands;
mod db;
mod models;
mod server;

use db::{DbState, init_db};
use models::auth::SessionStore;
use server::LanServerState;
use std::sync::Mutex;
use tauri::Manager;

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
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
            app.manage(SessionStore::new());
            app.manage(LanServerState::new());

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

            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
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
            // Consultation
            commands::consultation::create_consultation,
            commands::consultation::get_patient_consultations,
            commands::consultation::list_doctor_consultations,
            // Document
            commands::document::create_document,
            commands::document::list_patient_documents,
            commands::document::list_doctor_documents,
            commands::document::open_file,
            // Payment
            commands::payment::create_payment,
            commands::payment::update_payment,
            commands::payment::list_payments,
            commands::payment::list_doctor_payments,
            commands::payment::get_secretary_stats,
            // Cabinet
            commands::cabinet::get_cabinet_settings,
            commands::cabinet::update_cabinet_settings,
            // Prescription templates & PDF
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
            // Network (MultiPoste LAN)
            commands::network::get_local_ip,
            commands::network::get_network_config,
            commands::network::save_network_config,
            commands::network::get_lan_server_status,
            commands::network::get_active_sessions_count,
            commands::network::start_lan_server,
            commands::network::stop_lan_server,
            commands::network::test_server_connection,
        ])
        .run(tauri::generate_context!())
        .expect("error while running tauri application");
}
